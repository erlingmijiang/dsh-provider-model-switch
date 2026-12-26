'use strict'
/**
 * 哈希核对：替换 app.asar 之后、或者一键恢复之后，确认文件内容确实等于预期。
 *
 * 用法：
 *   node verify-asar.cjs <asar 路径> --expect=<sha256>
 *   node verify-asar.cjs <asar 路径> --expect-backup      （对照 patch/backup.json 的 origin 哈希）
 *   node verify-asar.cjs <asar 路径> --expect-patched     （对照 patch/patch-report.json 的 patched 哈希）
 *   node verify-asar.cjs <asar 路径>                      （只打印哈希）
 */
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

function main() {
  const argv = process.argv.slice(2)
  const file = argv[0]
  if (file === undefined) throw new Error('缺少 asar 路径')
  if (!fs.existsSync(file)) throw new Error(`文件不存在：${file}`)
  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  console.log(`[核对] ${file}`)
  console.log(`[核对] SHA256 ${hash}`)
  console.log(`[核对] 大小 ${fs.statSync(file).size} 字节`)

  let expected
  if (argv.some((item) => item === '--expect-backup')) {
    const backup = readJson(path.join(__dirname, 'backup.json'))
    expected = backup?.sha256
    if (expected === undefined) throw new Error('patch/backup.json 里没有 sha256，无法对照')
  } else if (argv.some((item) => item === '--expect-patched')) {
    const report = readJson(path.join(__dirname, 'patch-report.json'))
    expected = report?.patched?.sha256
    if (expected === undefined) throw new Error('patch/patch-report.json 里没有 patched.sha256，无法对照')
  } else {
    const inline = argv.find((item) => item.startsWith('--expect='))
    if (inline !== undefined) expected = inline.slice('--expect='.length)
  }

  if (expected === undefined) return 0
  if (expected !== hash) throw new Error(`哈希不一致：期望 ${expected}，实际 ${hash}`)
  console.log('[核对] 与预期一致。')
  return 0
}

try {
  process.exitCode = main()
} catch (error) {
  console.error(`[核对] 失败：${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
