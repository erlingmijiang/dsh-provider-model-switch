/**
 * dsh-model-switch 补丁工具（standalone Node，可在 DSH 关闭时运行）。
 *
 * 输入：<安装目录>/resources/app.asar（原始或已打过补丁）
 * 输出：同目录 app.asar.new（不会被自动替换，替换由 1-应用补丁.bat 完成）
 *
 * 两处改动（都只是最小插入，锚点失配就安全中止，任何一步失败都不写 app.asar.new）：
 *  1. 内置主机插件 dsh-api-settings-controller/lib/index.js
 *     模型目录构建时跳过「已在 state.json 里关闭」的供应商，使所有选模型入口一并消失。
 *  2. 内置页面插件 dsh-client-ui-settings-models/lib/client.js
 *     在供应商标题行右侧、编辑/删除按钮旁插入 DshModelSwitchToggle 滑块开关。
 *
 * 用法：node patch-asar.cjs [--install-dir "D:\\DeepSeek Harness"] [--force]
 */
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const os = require('node:os')
const { spawnSync } = require('node:child_process')

const MARKER = '__dshModelSwitchV1'
const HOST_ENTRY = 'dsh/node_modules/@deepseek-ai/dsh-api-settings-controller/lib/index.js'
const CLIENT_ENTRY = 'dsh/node_modules/@deepseek-ai/dsh-client-ui-settings-models/lib/client.js'

// ── 补丁片段：主机侧（模型目录过滤） ────────────────────────────────────────
const HOST_IMPORTS = [
  'import { readFileSync as dshModelSwitchReadFileSync } from "node:fs";',
  'import { homedir as dshModelSwitchHomedir } from "node:os";',
  'import { join as dshModelSwitchJoin } from "node:path";',
].join('\n') + '\n'

const HOST_HELPER = [
  `// ${MARKER} —— dsh-model-switch 补丁：模型目录过滤（由 1-应用补丁.bat 写入，请勿手改）`,
  '/** dsh-model-switch 补丁：读取「在模型选择器中隐藏」的供应商路由 id；文件缺失或损坏时视为全部启用。 */',
  'function dshModelSwitchHiddenProviders() {',
  '\ttry {',
  '\t\tconst home = process.env.DSH_HOME && process.env.DSH_HOME.trim() !== "" ? process.env.DSH_HOME : dshModelSwitchJoin(dshModelSwitchHomedir(), ".dsh");',
  '\t\tconst parsed = JSON.parse(dshModelSwitchReadFileSync(dshModelSwitchJoin(home, "dsh-model-switch", "state.json"), "utf8"));',
  '\t\tconst list = Array.isArray(parsed && parsed.disabled) ? parsed.disabled : [];',
  '\t\treturn new Set(list.filter((id) => typeof id === "string" && id.length > 0 && id !== "deepseek-account"));',
  '\t} catch {',
  '\t\treturn new Set();',
  '\t}',
  '}',
  '',
].join('\n')

// ── 补丁片段：页面侧（供应商行开关） ────────────────────────────────────────
const CLIENT_SNIPPET = `/* ===== dsh-model-switch 补丁：供应商级模型开关（由 1-应用补丁.bat 写入，请勿手改） ===== */
/* ${MARKER} */
const DSH_MODEL_SWITCH_API = '/__dsh-model-switch/api';
function dshModelSwitchRequest(action, payload) {
  return fetch(DSH_MODEL_SWITCH_API, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(Object.assign({ action: action }, payload || {})),
  }).then((response) => {
    if (!response.ok) throw new Error('model-switch http ' + response.status);
    return response.json();
  });
}
function DshModelSwitchToggle(props) {
  const provider = props.provider;
  const [state, setState] = react.useState({ status: 'loading', hidden: false });
  react.useEffect(() => {
    let alive = true;
    dshModelSwitchRequest('state').then((value) => {
      if (!alive) return;
      const list = Array.isArray(value && value.disabled) ? value.disabled : [];
      setState({ status: 'ready', hidden: list.indexOf(provider) !== -1 });
    }, () => {
      if (alive) setState({ status: 'error', hidden: false });
    });
    return () => { alive = false; };
  }, [provider]);
  // 登录后自动出现的 DeepSeek 账号供应商不给开关：关掉等于把登录身份藏起来。
  if (provider === 'deepseek-account') return null;
  const toggle = () => {
    if (state.status !== 'ready') return;
    const next = !state.hidden;
    setState({ status: 'saving', hidden: next });
    dshModelSwitchRequest('set', { provider: provider, disabled: next }).then((value) => {
      const list = Array.isArray(value && value.disabled) ? value.disabled : [];
      setState({ status: 'ready', hidden: list.indexOf(provider) !== -1 });
    }, () => { setState({ status: 'error', hidden: !next }); });
  };
  const on = !state.hidden;
  const label = props.label || provider;
  return (0, react_jsx_runtime.jsxs)('span', {
    style: { display: 'inline-flex', alignItems: 'center', gap: '6px', marginRight: '6px' },
    title: on
      ? '关闭后，此供应商的模型不再出现在模型选择器中（配置与 API Key 都保留）'
      : '已关闭：此供应商的模型不会出现在模型选择器中，点一下恢复',
    children: [
      (0, react_jsx_runtime.jsx)('span', {
        style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap' },
        children: on ? '显示中' : '已关闭',
      }),
      (0, react_jsx_runtime.jsx)('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': on,
        'aria-label': '在模型选择器中显示 ' + label,
        disabled: state.status !== 'ready',
        onClick: toggle,
        style: {
          position: 'relative',
          width: '32px',
          height: '18px',
          flex: '0 0 auto',
          padding: 0,
          border: 'none',
          borderRadius: '999px',
          cursor: state.status === 'ready' ? 'pointer' : 'default',
          background: on ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l2)',
          opacity: state.status === 'error' ? 0.5 : 1,
          transition: 'background .15s ease',
        },
        children: (0, react_jsx_runtime.jsx)('span', {
          style: {
            position: 'absolute',
            top: '2px',
            left: on ? '16px' : '2px',
            width: '14px',
            height: '14px',
            borderRadius: '50%',
            background: '#ffffff',
            boxShadow: '0 1px 2px rgba(0,0,0,.25)',
            transition: 'left .15s ease',
          },
        }),
      }),
    ],
  });
}
/* ===== dsh-model-switch 补丁片段结束 ===== */
`

/**
 * 读取并解析 ASAR 头。
 * @param {Buffer} buffer - 整个 app.asar。
 * @returns {{ header: any, jsonSize: number, dataStart: number }}
 */
function parseAsar(buffer) {
  const u32 = (offset) => buffer.readUInt32LE(offset)
  const jsonSize = u32(12)
  // 布局：[0]=4、[4]=4+payload、[8]=payload、[12]=json 长度；数据区 = 8 + 4 + payload。
  const payload = u32(8)
  const dataStart = 8 + 4 + payload
  const header = JSON.parse(buffer.subarray(16, 16 + jsonSize).toString('utf8'))
  return { header, jsonSize, dataStart }
}

/**
 * 按 4 字节对齐写出 ASAR 头（与 @electron/asar 的 pickle 口径一致）。
 * @param {any} header - 头对象。
 * @returns {{ prefix: Buffer, dataStart: number }}
 */
function buildAsarHeader(header) {
  const json = Buffer.from(JSON.stringify(header), 'utf8')
  const padding = (4 - (json.length % 4)) % 4
  const payload = 4 + json.length + padding // 字符串 pickle：长度前缀 + 正文 + 补零
  const prefix = Buffer.alloc(16)
  prefix.writeUInt32LE(4, 0)
  prefix.writeUInt32LE(4 + payload, 4)
  prefix.writeUInt32LE(payload, 8)
  prefix.writeUInt32LE(json.length, 12)
  return { prefix: Buffer.concat([prefix, json, Buffer.alloc(padding)]), dataStart: 8 + 4 + payload }
}

/**
 * 收集所有文件条目（含 unpacked 标记）。
 * @param {any} header - 头对象。
 * @returns {Array<{ path: string, node: any }>}
 */
function collectEntries(header) {
  const out = []
  const walk = (node, prefixPath) => {
    if (node.files) {
      for (const [name, child] of Object.entries(node.files)) walk(child, prefixPath === '' ? name : `${prefixPath}/${name}`)
      return
    }
    out.push({ path: prefixPath, node })
  }
  walk(header, '')
  return out
}

/**
 * 计算文件完整性块（与打包器的 SHA256/4MiB 分块一致）。
 * @param {Buffer} content - 文件内容。
 * @returns {{ algorithm: string, hash: string, blockSize: number, blocks: string[] }}
 */
function integrityOf(content) {
  const blockSize = 4 * 1024 * 1024
  const blocks = []
  for (let offset = 0; offset < content.length; offset += blockSize) {
    blocks.push(crypto.createHash('sha256').update(content.subarray(offset, Math.min(offset + blockSize, content.length))).digest('hex'))
  }
  if (blocks.length === 0) blocks.push(crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex'))
  return { algorithm: 'SHA256', hash: crypto.createHash('sha256').update(content).digest('hex'), blockSize, blocks }
}

/**
 * 把打补丁后的文件内容重新组装成新的 app.asar。
 * @param {Buffer} original - 原始 asar。
 * @param {{ header: any, dataStart: number }} parsed - 解析结果。
 * @param {Map<string, Buffer>} replacements - 相对路径 → 新内容。
 * @returns {{ buffer: Buffer, dataStart: number, order: Array<{ path: string, offset: number, size: number }> }}
 */
function rebuild(original, parsed, replacements) {
  const { header, dataStart } = parsed
  const entries = collectEntries(header)
  const packed = entries
    .filter((entry) => entry.node.unpacked !== true)
    .sort((a, b) => Number(a.node.offset) - Number(b.node.offset))
  const order = []
  const chunks = []
  let cursor = 0
  for (const entry of packed) {
    const replacement = replacements.get(entry.path)
    let content
    if (replacement !== undefined) {
      content = replacement
    } else {
      const start = dataStart + Number(entry.node.offset)
      content = original.subarray(start, start + Number(entry.node.size))
    }
    entry.node.offset = String(cursor)
    entry.node.size = content.length
    entry.node.integrity = integrityOf(content)
    order.push({ path: entry.path, offset: cursor, size: content.length })
    chunks.push(content)
    cursor += content.length
  }
  const { prefix, dataStart: newDataStart } = buildAsarHeader(header)
  return { buffer: Buffer.concat([prefix, ...chunks]), dataStart: newDataStart, order }
}

/**
 * 校验新归档：结构、条目数、连续性、被改文件读回一致。
 * @param {Buffer} buffer - 新 asar。
 * @param {Map<string, Buffer>} replacements - 期望内容。
 * @returns {{ entries: number, dataEnd: number }}
 */
function verifyArchive(buffer, replacements) {
  const parsed = parseAsar(buffer)
  const entries = collectEntries(parsed.header)
  const packed = entries
    .filter((entry) => entry.node.unpacked !== true)
    .sort((a, b) => Number(a.node.offset) - Number(b.node.offset))
  let cursor = 0
  for (const entry of packed) {
    if (Number(entry.node.offset) !== cursor) throw new Error(`条目偏移不连续：${entry.path}`)
    const start = parsed.dataStart + cursor
    if (start + Number(entry.node.size) > buffer.length) throw new Error(`条目越界：${entry.path}`)
    cursor += Number(entry.node.size)
  }
  if (cursor !== buffer.length - parsed.dataStart) throw new Error('数据区长度与条目总长不一致')
  for (const [entryPath, expected] of replacements) {
    const entry = entries.find((candidate) => candidate.path === entryPath)
    if (entry === undefined) throw new Error(`缺少条目：${entryPath}`)
    const start = parsed.dataStart + Number(entry.node.offset)
    const actual = buffer.subarray(start, start + Number(entry.node.size))
    if (!actual.equals(expected)) throw new Error(`读回内容不一致：${entryPath}`)
  }
  return { entries: entries.length, dataEnd: buffer.length }
}

/**
 * 用 node --check 做语法体检（页面 bundle 按 CJS 解析，主机模块按 ESM 解析）。
 * @param {{ label: string, fileName: string, content: Buffer }[]} files - 待检查文件。
 * @returns {string[]} 检查通过的文件名。
 */
function syntaxCheck(files) {
  const done = []
  for (const file of files) {
    const target = path.join(os.tmpdir(), `dsh-model-switch-check-${process.pid}-${file.fileName}`)
    fs.writeFileSync(target, file.content)
    const result = spawnSync(process.execPath, ['--check', target], { encoding: 'utf8' })
    fs.rmSync(target, { force: true })
    if (result.status !== 0) {
      throw new Error(`${file.label} 语法检查失败：\n${result.stderr || result.stdout}`)
    }
    done.push(file.label)
  }
  return done
}

/**
 * 主流程。
 * @returns {number} 进程退出码。
 */
function main() {
  const argv = process.argv.slice(2)
  const force = argv.includes('--force')
  const installDirArg = argv.indexOf('--install-dir')
  const installDir = installDirArg !== -1 && argv[installDirArg + 1] !== undefined
    ? argv[installDirArg + 1]
    : 'D:\\DeepSeek Harness'
  const asarPath = path.join(installDir, 'resources', 'app.asar')
  const targetPath = path.join(installDir, 'resources', 'app.asar.new')
  const reportPath = path.join(__dirname, 'patch-report.json')

  console.log('[1/7] 读取 app.asar ...')
  const original = fs.readFileSync(asarPath)
  const originalHash = crypto.createHash('sha256').update(original).digest('hex')
  const parsed = parseAsar(original)
  const entries = collectEntries(parsed.header)
  console.log(`      安装目录：${installDir}`)
  console.log(`      归档大小：${original.length} 字节，条目 ${entries.length} 个，SHA256 ${originalHash}`)

  console.log('[2/6] 自检：无改动重打包必须与原件逐字节一致 ...')
  const selfTest = rebuild(original, parsed, new Map())
  if (!selfTest.buffer.equals(original)) {
    throw new Error(`自检失败：重打包结果与原归档不一致（原件 ${original.length} 字节，重打包 ${selfTest.buffer.length} 字节），已安全中止。`)
  }
  console.log('      自检通过：解析与重打包口径一致。')

  console.log('[3/7] 定位两个内置文件 ...')
  const hostEntry = entries.find((entry) => entry.path === HOST_ENTRY)
  const clientEntry = entries.find((entry) => entry.path === CLIENT_ENTRY)
  if (hostEntry === undefined || clientEntry === undefined) {
    throw new Error('没有找到目标内置文件，这个版本的 DSH 可能改了打包结构，已安全中止（未写入任何文件）')
  }
  const readEntry = (entry) => {
    const start = parsed.dataStart + Number(entry.node.offset)
    return original.subarray(start, start + Number(entry.node.size))
  }
  let hostText = readEntry(hostEntry).toString('utf8')
  let clientText = readEntry(clientEntry).toString('utf8')
  console.log(`      ${HOST_ENTRY}：${hostEntry.node.size} 字节`)
  console.log(`      ${CLIENT_ENTRY}：${clientEntry.node.size} 字节`)
  // 先记下原始大小：rebuild 会就地改写条目元数据。
  const hostSizeBefore = Number(hostEntry.node.size)
  const clientSizeBefore = Number(clientEntry.node.size)

  if (hostText.includes(MARKER) || clientText.includes(MARKER)) {
    if (!force) {
      console.log('      检测到补丁标记：这两个文件已经打过补丁了，无需重复应用。')
      return 0
    }
    console.log('      检测到补丁标记，但指定了 --force，继续替换（幂等处理）。')
  }

  console.log('[4/7] 打补丁（锚点失配即中止） ...')
  const hostAnchorImport = 'import { openNativeTextFile } from "@deepseek-ai/dsh-native-command";\n'
  const hostAnchorProviders = 'const providers = ctx.llm.listProviders();'
  const hostAnchorBuilder = 'async function buildModelCatalog(ctx) {'
  const clientAnchorDefine = 'const LEGAL_API_KEY='
  const clientAnchorRow = "children:[row.entry.provider===`deepseek-account`||open?null:"

  const countOf = (text, needle) => text.split(needle).length - 1
  const requireExactlyOnce = (text, needle, label) => {
    const count = countOf(text, needle)
    if (count !== 1) throw new Error(`锚点不唯一或已消失（${label}，命中 ${count} 次），已安全中止`)
  }

  if (!hostText.includes(MARKER)) {
    requireExactlyOnce(hostText, hostAnchorImport, '主机 import 区')
    requireExactlyOnce(hostText, hostAnchorProviders, '主机 listProviders 调用')
    requireExactlyOnce(hostText, hostAnchorBuilder, '主机 buildModelCatalog 定义')
    hostText = hostText.replace(hostAnchorImport, hostAnchorImport + HOST_IMPORTS)
    hostText = hostText.replace(
      hostAnchorProviders,
      'const dshModelSwitchHidden = dshModelSwitchHiddenProviders();\n\tconst providers = ctx.llm.listProviders().filter((provider) => !dshModelSwitchHidden.has(provider.id));',
    )
    hostText = hostText.replace(hostAnchorBuilder, `${HOST_HELPER}${hostAnchorBuilder}`)
    if (!hostText.includes(MARKER)) throw new Error('主机补丁未写入标记，已安全中止')
  }

  if (!clientText.includes(MARKER)) {
    requireExactlyOnce(clientText, clientAnchorDefine, '页面 require 之后的首个常量')
    requireExactlyOnce(clientText, clientAnchorRow, '供应商行 rowActions 子元素列表')
    clientText = clientText.replace(clientAnchorDefine, `${CLIENT_SNIPPET}${clientAnchorDefine}`)
    clientText = clientText.replace(
      clientAnchorRow,
      "children:[(0,react_jsx_runtime.jsx)(DshModelSwitchToggle,{provider:row.entry.provider,label:row.entry.displayName}),row.entry.provider===`deepseek-account`||open?null:",
    )
    if (!clientText.includes(MARKER)) throw new Error('页面补丁未写入标记，已安全中止')
  }

  const hostBuffer = Buffer.from(hostText, 'utf8')
  const clientBuffer = Buffer.from(clientText, 'utf8')
  console.log(`      主机模块：${hostSizeBefore} → ${hostBuffer.length} 字节`)
  console.log(`      页面 bundle：${clientSizeBefore} → ${clientBuffer.length} 字节`)

  console.log('[5/7] 重新组装归档 ...')
  const replacements = new Map([[HOST_ENTRY, hostBuffer], [CLIENT_ENTRY, clientBuffer]])
  const rebuilt = rebuild(original, parsed, replacements)
  console.log(`      新归档：${rebuilt.buffer.length} 字节（原 ${original.length}）`)

  console.log('[6/7] 校验 ...')
  const verified = verifyArchive(rebuilt.buffer, replacements)
  const syntax = syntaxCheck([
    { label: '主机模块 (ESM)', fileName: 'host.mjs', content: hostBuffer },
    { label: '页面 bundle (浏览器脚本)', fileName: 'client.js', content: Buffer.concat([Buffer.from('var window = {};\n'), clientBuffer]) },
  ])
  console.log(`      结构：${verified.entries} 个条目、内容连续、被改文件读回一致`)
  console.log(`      语法：${syntax.join('、')} 均通过 node --check`)
  if (!hostBuffer.toString('utf8').includes(MARKER) || !clientBuffer.toString('utf8').includes(MARKER)) {
    throw new Error('补丁标记缺失，已安全中止')
  }

  console.log('[7/7] 写出 app.asar.new 与报告 ...')
  fs.writeFileSync(targetPath, rebuilt.buffer)
  const newHash = crypto.createHash('sha256').update(rebuilt.buffer).digest('hex')
  const report = {
    generatedAt: new Date().toISOString(),
    installDir,
    asarPath,
    targetPath,
    original: { size: original.length, sha256: originalHash, entries: entries.length },
    patched: { size: rebuilt.buffer.length, sha256: newHash, entries: verified.entries },
    changedFiles: [
      { path: HOST_ENTRY, before: hostSizeBefore, after: hostBuffer.length },
      { path: CLIENT_ENTRY, before: clientSizeBefore, after: clientBuffer.length },
    ],
    marker: MARKER,
    syntaxChecks: syntax,
  }
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  console.log(`      已写出：${targetPath}`)
  console.log(`      报告：${reportPath}`)
  console.log('')
  console.log('完成。下一步由 1-应用补丁.bat 负责备份、替换与重启 DSH。')
  return 0
}

try {
  process.exitCode = main()
} catch (error) {
  console.error('')
  console.error(`补丁失败：${error instanceof Error ? error.message : String(error)}`)
  console.error('未修改 app.asar，也未写出 app.asar.new；可以直接重试或把这段错误发给我。')
  process.exitCode = 1
}
