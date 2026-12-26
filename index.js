/**
 * dsh-model-switch — 供应商级模型开关（Host 半侧）。
 *
 * 目的：某些供应商的套餐暂时用光了，但配置和 API Key 不能删（删了以后还要重新填）。
 * 这个插件只做三件事：
 *  1. 在 `<DSH_HOME>/dsh-model-switch/state.json` 里保存「要在模型选择器中隐藏」的供应商路由 id；
 *  2. 提供一条同源 JSON 路由 `/__dsh-model-switch/api`，供应商行的滑块开关通过它读写状态；
 *  3. 状态变化后广播 `llm/adapters-updated`，各页面（输入框选择器、/model 弹层、子智能体模型设置）
 *     会立即重新拉取模型目录，不必刷新页面。
 *
 * 过滤发生在模型目录构建那一侧（内置 dsh-api-settings-controller 的一行补丁读取同一个 state.json），
 * 所以这里不碰任何供应商配置、模型清单或 API Key；把 state.json 删掉就等于全部打开。
 *
 * 约定：`deepseek-account`（登录后自动出现的 DeepSeek 账号）不允许关闭——这不是套餐问题，
 * 关掉等于把自己的登录身份藏起来。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const name = 'dsh-provider-model-switch'

/**
 * 广播 `llm/adapters-updated`，让各页面重新拉取模型目录。
 * 与内置 dsh-llm 的写法一致：逐个执行 dispatch 返回的监听器，单个失败不影响开关本身。
 * @param {import('@deepseek-ai/cordis').Context} ctx - 插件作用域。
 */
function announceAdaptersUpdated(ctx) {
  try {
    const listeners = ctx.events.dispatch('emit', ['llm/adapters-updated'])
    for (const listener of listeners) {
      try {
        Promise.resolve(listener()).catch(() => { /* 单个监听器失败不冒泡 */ })
      } catch { /* 同上 */ }
    }
  } catch { /* 广播失败也不影响开关：下次打开选择器会重新拉取 */ }
}

/** 开关数据面路由（与内置页面的补丁片段里写死的常量一致）。 */
const API_ROUTE = '/__dsh-model-switch/api'
/** 不允许关闭的供应商路由 id。 */
const ACCOUNT_PROVIDER = 'deepseek-account'
/** 状态文件版本号，方便以后迁移。 */
const STATE_VERSION = 1

/**
 * DSH 主目录：优先 `DSH_HOME`，否则 `~/.dsh`（与 Harness 自身的解析口径一致）。
 * @returns {string} 状态目录的绝对路径。
 */
function stateDirectory() {
  const configured = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : ''
  const home = configured !== '' ? configured : path.join(os.homedir(), '.dsh')
  return path.join(home, 'dsh-model-switch')
}

/**
 * @returns {string} state.json 的绝对路径。
 */
function stateFile() {
  return path.join(stateDirectory(), 'state.json')
}

/**
 * 读出关闭清单。文件缺失、损坏、字段类型不对都按「全部打开」处理——
 * 开关坏掉不应该让用户丢掉整个模型列表。
 * @returns {{ disabled: string[] }} 规范化后的状态。
 */
function readState() {
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
  } catch {
    return { disabled: [] }
  }
  const raw = Array.isArray(parsed?.disabled) ? parsed.disabled : []
  const disabled = [...new Set(raw.filter((id) => typeof id === 'string' && id !== '' && id !== ACCOUNT_PROVIDER))]
  return { disabled }
}

/**
 * 原子写入状态文件（先写 .tmp 再 rename），避免读到写了一半的 JSON。
 * @param {string[]} disabled - 规范化的关闭清单。
 */
function writeState(disabled) {
  const directory = stateDirectory()
  fs.mkdirSync(directory, { recursive: true })
  const body = `${JSON.stringify({ version: STATE_VERSION, disabled }, null, 2)}\n`
  const temporary = `${stateFile()}.tmp`
  fs.writeFileSync(temporary, body, 'utf8')
  fs.renameSync(temporary, stateFile())
}

/**
 * 读取请求体并解析 JSON；超过上限直接拒绝，避免把日志塞进状态文件。
 * @param {import('node:http').IncomingMessage} req - 请求对象。
 * @returns {Promise<unknown>} 解析结果。
 */
async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 64 * 1024) throw new Error('请求体过大')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  return text === '' ? {} : JSON.parse(text)
}

/**
 * 插件入口。
 * @param {import('@deepseek-ai/cordis').Context} ctx - 插件作用域的 Context。
 */
export function apply(ctx) {
  ctx.inject(['webServer'], (scope) => {
    scope.effect(
      () => scope.webServer.register({ kind: 'exact', path: API_ROUTE, handler: createApiHandler(scope) }),
      'dsh-model-switch: state api',
    )
  })

  /**
   * 构造同源 JSON 路由处理器。
   * @param {import('@deepseek-ai/cordis').Context} scope - 带 webServer 的作用域。
   * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>} 处理器。
   */
  function createApiHandler(scope) {
    return async function handle(req, res) {
      const send = (status, value) => {
        const text = JSON.stringify(value)
        res.statusCode = status
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.setHeader('content-length', String(Buffer.byteLength(text)))
        res.end(text)
      }
      try {
        // 同源校验：挡住别的网页对本机路由的跨站调用（本机进程属同一信任域）。
        const origin = req.headers?.origin
        if (typeof origin === 'string' && origin !== '') {
          let expected = ''
          try {
            expected = scope.webServer.getOrigin()
          } catch { /* 取不到就跳过校验 */ }
          if (expected !== '' && !origin.startsWith(expected)) {
            send(403, { error: '跨源请求被拒绝' })
            return
          }
        }
        if (req.method !== 'POST') {
          send(405, { error: '仅支持 POST' })
          return
        }
        const contentType = String(req.headers?.['content-type'] ?? '')
        if (!/^application\/json\b/i.test(contentType)) {
          send(415, { error: '请求体必须是 application/json' })
          return
        }
        const body = await readJsonBody(req)
        const action = typeof body?.action === 'string' ? body.action : ''

        if (action === 'state') {
          send(200, { ...readState(), statePath: stateFile() })
          return
        }

        if (action === 'set') {
          const provider = typeof body?.provider === 'string' ? body.provider.trim() : ''
          const disabled = body?.disabled === true
          if (provider === '') {
            send(400, { error: '缺少 provider' })
            return
          }
          if (provider === ACCOUNT_PROVIDER) {
            send(403, { error: 'DeepSeek 账号供应商不允许关闭' })
            return
          }
          const { disabled: current } = readState()
          const next = disabled
            ? [...new Set([...current, provider])]
            : current.filter((id) => id !== provider)
          writeState(next)
          // 通知所有页面重新拉取模型目录（内置选择器监听的就是这个事件）。
          announceAdaptersUpdated(ctx)
          send(200, { disabled: next, statePath: stateFile() })
          return
        }

        send(400, { error: `未知 action: ${action === '' ? '(空)' : action}` })
      } catch (error) {
        send(500, { error: error instanceof Error ? error.message : String(error) })
      }
    }
  }
}
