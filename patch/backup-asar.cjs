'use strict'
/**
 * 备份决策：保证 app.asar.orig 始终是「当前这个原版」的副本。
 *
 * - 没有备份 → 备份当前 app.asar；
 * - 有备份，且当前 app.asar 与备份一致 → 什么都不做；
 * - 有备份，当前 app.asar 已是打过补丁的版本 → 保留备份（它才是原版）；
 * - 有备份，当前 app.asar 既不是备份内容也没有补丁标记（说明 DSH 升级换了新 asar）
 *   → 用新版本覆盖备份，并把旧的备份另存为 app.asar.orig.prev。
 *
 * 用法：node backup-asar.cjs [--install-dir "D:\\DeepSeek Harness"]
 */
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const MARKER = '__dshModelSwitchV1'

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

/**
 * @returns {string} app.asar 的 SHA256。
 */
function hashAsar(asar) {
  return sha256(asar)
}

function main() {
  const argv = process.argv.slice(2)
  const index = argv.indexOf('--install-dir')
  const installDir = index !== -1 && argv[index + 1] !== undefined ? argv[index + 1] : 'D:\\DeepSeek Harness'
  const asar = path.join(installDir, 'resources', 'app.asar')
  const orig = `${asar}.orig`
  const previous = `${orig}.prev`
  const reportDir = __dirname
  const backupReport = path.join(reportDir, 'backup.json')

  if (!fs.existsSync(asar)) throw new Error(`找不到 app.asar：${asar}`)

  const currentHash = hashAsar(asar)
  const currentHasMarker = fs.readFileSync(asar).includes(MARKER)

  if (!fs.existsSync(orig)) {
    fs.copyFileSync(asar, orig)
    const backup = { asar, orig, sha256: currentHash, size: fs.statSync(orig).size, createdAt: new Date().toISOString(), source: 'first-backup' }
    fs.writeFileSync(backupReport, `${JSON.stringify(backup, null, 2)}\n`, 'utf8')
    console.log(`[备份] 已创建原版备份：${orig}`)
    console.log(`[备份] SHA256 ${currentHash}`)
    return 0
  }

  const origHash = sha256(orig)
  if (currentHash === origHash) {
    fs.writeFileSync(backupReport, `${JSON.stringify({ asar, orig, sha256: origHash, size: fs.statSync(orig).size, createdAt: new Date().toISOString(), source: 'unchanged' }, null, 2)}\n`, 'utf8')
    console.log('[备份] 当前 app.asar 与备份一致，无需新建。')
    return 0
  }

  if (currentHasMarker) {
    console.log('[备份] 当前 app.asar 是已打补丁的版本，保留原版备份不动。')
    return 0
  }

  // DSH 升级过：当前 asar 是新的原版，备份要换成它，旧备份留作历史。
  if (fs.existsSync(previous)) fs.rmSync(previous, { force: true })
  fs.copyFileSync(orig, previous)
  fs.copyFileSync(asar, orig)
  const backup = { asar, orig, sha256: currentHash, size: fs.statSync(orig).size, createdAt: new Date().toISOString(), source: 'rebackup-after-upgrade', previous }
  fs.writeFileSync(backupReport, `${JSON.stringify(backup, null, 2)}\n`, 'utf8')
  console.log('[备份] 检测到 DSH 已升级：已用新版本覆盖备份，旧备份保留为 app.asar.orig.prev')
  console.log(`[备份] 新备份 SHA256 ${currentHash}`)
  return 0
}

try {
  process.exitCode = main()
} catch (error) {
  console.error(`备份失败：${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
