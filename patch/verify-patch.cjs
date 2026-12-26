'use strict'
/** 独立复核：对比 app.asar 与 app.asar.new，确认只有两个文件变化，并打印补丁区域。 */
const fs = require('node:fs')
const path = require('node:path')

const installDir = 'D:\\DeepSeek Harness'
const beforePath = path.join(installDir, 'resources', 'app.asar')
const afterPath = path.join(installDir, 'resources', 'app.asar.new')

function parse(buffer) {
  const jsonSize = buffer.readUInt32LE(12)
  const payload = buffer.readUInt32LE(8)
  const header = JSON.parse(buffer.subarray(16, 16 + jsonSize).toString('utf8'))
  return { header, dataStart: 12 + payload }
}
function collect(header) {
  const out = []
  const walk = (node, p) => {
    if (node.files) { for (const [name, child] of Object.entries(node.files)) walk(child, p === '' ? name : p + '/' + name); return }
    out.push({ path: p, node })
  }
  walk(header, '')
  return out
}
function content(buffer, parsed, entry) {
  const start = parsed.dataStart + Number(entry.node.offset)
  return buffer.subarray(start, start + Number(entry.node.size))
}

const before = fs.readFileSync(beforePath)
const after = fs.readFileSync(afterPath)
const pb = parse(before)
const pa = parse(after)
const eb = new Map(collect(pb.header).map(e => [e.path, e]))
const ea = new Map(collect(pa.header).map(e => [e.path, e]))
console.log('entries before/after:', eb.size, ea.size)
const missing = [...eb.keys()].filter(k => !ea.has(k))
const added = [...ea.keys()].filter(k => !eb.has(k))
console.log('missing:', missing.length, 'added:', added.length)
const changed = []
for (const [key, entryB] of eb) {
  const entryA = ea.get(key)
  if (!entryA) continue
  if (Number(entryB.node.size) !== Number(entryA.node.size) || entryB.node.unpacked !== entryA.node.unpacked) { changed.push([key, 'size']); continue }
  if (entryB.node.unpacked === true) continue
  if (!content(before, pb, entryB).equals(content(after, pa, entryA))) changed.push([key, 'bytes'])
}
console.log('changed files:', changed.length)
for (const [p, why] of changed) console.log('  CHANGED', why, p)

const hostPath = 'dsh/node_modules/@deepseek-ai/dsh-api-settings-controller/lib/index.js'
const clientPath = 'dsh/node_modules/@deepseek-ai/dsh-client-ui-settings-models/lib/client.js'
const hostText = content(after, pa, ea.get(hostPath)).toString('utf8')
const clientText = content(after, pa, ea.get(clientPath)).toString('utf8')

console.log('\n--- host patch (imports) ---')
console.log(hostText.split('\n').slice(0, 8).join('\n'))
const hostIdx = hostText.indexOf('dshModelSwitchHiddenProviders')
console.log('\n--- host patch (helper + filter) ---')
console.log(hostText.slice(hostIdx - 260, hostIdx + 1100))

const rowIdx = clientText.indexOf('DshModelSwitchToggle,{provider:')
console.log('\n--- client patch (row head insertion) ---')
console.log(clientText.slice(rowIdx - 260, rowIdx + 260))
const defIdx = clientText.indexOf('function DshModelSwitchToggle')
console.log('\n--- client patch (component head) ---')
console.log(clientText.slice(defIdx - 200, defIdx + 420))
