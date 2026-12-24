import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { engine, formats } from '../engine.js'
import {
  imported,
  markersFromJSON,
  validate,
  routeTo,
  checkDraft,
  switchIndex,
  unusedCase,
} from '../model.js'
import { positionBankNodes, size, outputY } from '../graph.js'
import { compileBank, readBank } from '../bank.js'
import { importArchive } from '../cri.js'
import {
  adxBytes,
  atmBytes,
  dspBytes,
  rawStereoDsp,
  readAtm,
  readWave,
  waveBytes,
  convert,
} from '../formats.js'

const wasm = new WebAssembly.Module(readFileSync(new URL('../codec.wasm', import.meta.url)))
const codec = () => engine(wasm)
const audio = {
  rate: 32000,
  frames: 2111,
  channels: 2,
  pcm: Int16Array.from({ length: 4222 }, (_, i) => Math.sin(i * 0.05) * 18000),
}
const loop = { start: 37, end: 1551 }

function player(bytes, channels) {
  const c = codec()
  c.open(bytes, 0)
  const ptr = c.reserve(4096 * channels * 2)
  return {
    wasm: c.wasm,
    render(n) {
      assert.ok(n <= 4096)
      const made = c.wasm.render(ptr, n)
      const d = new DataView(c.wasm.memory.buffer, ptr)
      return Int16Array.from({ length: made * channels }, (_, i) => d.getInt16(i * 2))
    },
  }
}

test('Switch preview and branch choices agree at SDK precision, including unreachable Default', () => {
  const cases = [{ value: 1.00000001 }, { value: 0 }, { value: -1 }, { value: 0.1 }]
  assert.equal(switchIndex(cases, 1), 0)
  assert.equal(switchIndex(cases, Math.fround(0.1)), 3)
  assert.equal(switchIndex(cases, 0.9), -1)
  assert.equal(unusedCase(cases, 'number'), 2)
  assert.equal(unusedCase([{ value: 1 }], 'number'), 0)
  assert.equal(unusedCase([{ value: true }], 'bool'), false)
  assert.equal(unusedCase([{ value: false }], 'bool'), true)
  assert.equal(unusedCase([{ value: true }, { value: false }], 'bool'), undefined)
})

test('Auto-positioned banks leave room for every live input and Switch output', () => {
  const nodes = [
    { type: 'loop', iterations: { variable: 'passes' }, exitIf: 'leaving' },
    { type: 'if', rhs: 'other' },
    { type: 'switch', cases: Array.from({ length: 8 }, (_, value) => ({ value })) },
    { type: 'play' },
    { type: 'endPass' },
    { type: 'end' },
  ]
  positionBankNodes(nodes)
  for (const n of nodes.slice(0, 5)) assert.ok(n.y + size(n)[1] < nodes[5].y)
  assert.ok(outputY(nodes[2], 8) < size(nodes[2])[1])
  assert.ok(outputY(nodes[0], 0) > outputY({ type: 'loop', iterations: 3 }, 0))
  assert.ok(outputY(nodes[1], 0) > outputY({ type: 'if' }, 0))
})

test('GameCube fixture readers, live If and Switch, count changes and SDK round trips', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'echo-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  execFileSync('python3', [
    resolve(process.env.DND_SDK || '../DolphinDotNet', 'tests/generate_audio_fixtures.py'),
    dir,
  ])
  const file = (name) => new Uint8Array(readFileSync(join(dir, name)))
  const lengths = {
    dsp: 28,
    adx: 64,
    afc: 32,
    hps: 28,
    ssm: 28,
    ast: 32,
    wsys: 32,
    aaf: 32,
    rws: 56,
    afs: 64,
    sbh: 28,
    dtk: 56,
    awd: 28,
  }
  for (const [ext, frames] of Object.entries(lengths)) {
    const wave = ['wsys', 'aaf'].includes(ext)
    const read = codec().decode(
      file((wave ? 'wave-0' : 'tone') + '.' + ext),
      formats[ext],
      0,
      wave ? file('wave-0.aw') : ext === 'sbh' ? file('tone.sbb') : null,
    )
    assert.equal(read.frames, frames, ext)
    assert.equal(read.pcm.length, frames * read.channels)
  }
  for (const name of ['bad-predictor.dsp', 'bad-loop.adx', 'encrypted.adx', 'bad-block.hps']) {
    assert.throws(() => codec().decode(file(name), formats[name.split('.')[1]]))
  }
  const exit = readBank(file('break.dndsound'), codec(), 'break.dndsound')
  const loopGraph = exit.project.arrangements[0]
  assert.deepEqual(routeTo(loopGraph, 'n4', [0]), ['n0:body', 'n1:next', 'n2:next', 'n3:breakTo'])
  assert.deepEqual(routeTo(loopGraph, 'n4', [1]), [])
  const rendered = player(compileBank(exit.project, exit.audio), 1)
  assert.deepEqual(rendered.render(6), Int16Array.of(10, 10, 20))
  const afs = importArchive('town.afs', file('loop.afs'), null, codec)
  assert.equal(afs.project.arrangements[0].nodes[1].type, 'loop')
  for (const name of ['tone.dndsound', 'compressed.dndsound']) {
    const { project: p, audio: a } = readBank(file(name), codec(), name)
    const graph = p.arrangements[0]
    // Both paths converge on the same Play. Show the input that was actually taken.
    assert.deepEqual(routeTo(graph, 'n4', [3, false, 1]), ['n0:body', 'n1:no', 'n2:0'])
    assert.deepEqual(routeTo(graph, 'n4', [3, true, 1]), ['n0:body', 'n1:yes'])
    const b = compileBank(p, a, a.originalAdx ? 'ADX' : 'PCM16')
    const { render, wasm } = player(b, a.channels)
    const click = a.pcm.slice(a.channels, 13 * a.channels),
      bell = a.pcm.slice(35 * a.channels, 78 * a.channels)
    assert.equal(wasm.set_input(0, 1, 1.5), 0)
    assert.equal(wasm.set_input(1, 1, 2), 0)
    assert.deepEqual(render(12), click)
    assert.equal(wasm.info(4), 0)
    assert.equal(wasm.info(6), 3)
    assert.equal(wasm.set_input(2, 1, 1), 1)
    assert.deepEqual(render(43), bell)
    assert.equal(wasm.set_input(2, 1, 0), 1)
    assert.equal(wasm.set_input(1, 0, 1), 1)
    assert.deepEqual(render(43), bell)
    assert.equal(wasm.info(5), 2)
    assert.deepEqual(render(30), click)
    const other = player(b, a.channels)
    other.wasm.set_input(0, 1, 0)
    assert.deepEqual(other.render(30), click)
    const draft = structuredClone(p)
    draft.arrangements[0].nodes[2].default = null
    checkDraft(draft)
    assert.throws(() => validate(draft), /Connect/)
    draft.arrangements[0].nodes[2].cases = null
    assert.throws(() => checkDraft(draft))
  }
})

test('PCM8, PCM16, ADX and DSP preserve non-aligned loop endpoints', () => {
  for (const channels of [1, 2]) {
    const src = convert(audio, 32000, channels)
    for (const bits of [8, 16]) {
      const wav = readWave(waveBytes(src, loop, bits))
      assert.equal(wav.channels, channels)
      assert.equal(wav.frames, src.frames)
      assert.equal(wav.loop.start, loop.start)
      assert.equal(wav.loop.end, loop.end)
      if (bits === 16) assert.deepEqual(wav.pcm, src.pcm)
    }
    for (const [bytes, format] of [
      [adxBytes(src, loop), 2],
      [dspBytes(src, loop), 1],
    ]) {
      const result = codec().decode(bytes, format)
      assert.equal(result.frames, src.frames)
      assert.deepEqual(result.loop, loop)
      const expected = convert(src, 32000, result.channels)
      const mse = result.pcm.reduce((sum, v, i) => sum + (v - expected.pcm[i]) ** 2, 0) / result.pcm.length
      assert.ok(Math.sqrt(mse) < 650, 'encoder RMS error ' + Math.sqrt(mse))
    }
  }
  assert.equal(rawStereoDsp(dspBytes(audio, null, true), 32000, audio.frames).frames, audio.frames)
  for (const compressed of [true, false]) {
    const file = atmBytes(audio, loop, compressed)
    assert.deepEqual(readAtm(file).loop, loop)
    file[35] ^= 1
    assert.throws(() => readAtm(file))
  }
})

test('ADX markers generate an editable intro, infinite body and tail, with manual exit', () => {
  const bytes = adxBytes(audio, loop)
  const a = codec().decode(bytes, 2)
  const [markers, selected] = markersFromJSON(
    JSON.stringify({
      version: 1,
      defaultLoop: 'verse',
      loops: [
        { name: 'verse', startSample: 37, endSample: 1551 },
        { name: 'outro', startSeconds: 0.05, endSeconds: 0.06 },
      ],
    }),
    a,
  )
  const p = imported('music.adx', a, markers, selected)
  assert.deepEqual(
    p.samples.map((x) => x.name),
    ['music', 'verse', 'outro', 'intro', 'tail'],
  )
  const b = compileBank(p, a, 'ADX')
  assert.deepEqual(b.slice(-bytes.length), bytes)
  const restored = readBank(b, codec(), 'bank.dndsound')
  assert.deepEqual(compileBank(restored.project, restored.audio, 'ADX'), b)
  const { render, wasm } = player(b, 2)
  assert.deepEqual(render(loop.end), a.pcm.slice(0, loop.end * 2))
  assert.equal(wasm.info(6), -1)
  assert.deepEqual(render(17), a.pcm.slice(74, 108))
  wasm.info(7)
  assert.deepEqual(render(loop.end), a.pcm.slice(108, loop.end * 2))
  const g = p.arrangements[0],
    cycle = g.nodes[1]
  cycle.iterations = -1
  assert.throws(() => validate(p))
  cycle.iterations = 2
  cycle.body = g.nodes[3].id
  assert.throws(() => validate(p), /without playing/)
  assert.throws(() => readBank(b.slice(0, 100), codec(), 'short'))
})

// Single-row CRI table writer for independent, synthetic ACB fixtures.
function table(values) {
  let pool = Buffer.from('test\0'),
    data = Buffer.alloc(0)
  const string = (s) => {
    const off = pool.length
    pool = Buffer.concat([pool, Buffer.from(s + '\0')])
    return off
  }
  const keys = Object.keys(values)
  const schema = Buffer.alloc(keys.length * 5),
    row = Buffer.alloc(keys.length * 8)
  let n = 0
  keys.forEach((key, i) => {
    const value = values[key],
      type = typeof value === 'number' ? 4 : typeof value === 'string' ? 10 : 11
    schema[i * 5] = 0x50 + type
    schema.writeUInt32BE(string(key), i * 5 + 1)
    if (type === 11) {
      row.writeUInt32BE(data.length, n)
      row.writeUInt32BE(value.length, n + 4)
      data = Buffer.concat([data, value])
      n += 8
    } else {
      row.writeUInt32BE(type === 4 ? value : string(value), n)
      n += 4
    }
  })
  const b = Buffer.concat([Buffer.alloc(32), schema, row.subarray(0, n), pool, data])
  b.write('@UTF')
  b.writeUInt32BE(b.length - 8, 4)
  b.writeUInt32BE(24 + schema.length, 8)
  b.writeUInt32BE(24 + schema.length + n, 12)
  b.writeUInt32BE(24 + schema.length + n + pool.length, 16)
  b.writeUInt16BE(keys.length, 24)
  b.writeUInt16BE(n, 26)
  b.writeUInt32BE(1, 28)
  return b
}
test('ACB memory and streaming ADX cues, AWB directory and unsupported references', () => {
  const data = adxBytes(audio, loop)
  const awb = Buffer.alloc(32 + data.length)
  awb.write('AFS2')
  awb.set([1, 4, 2, 0], 4)
  awb.writeUInt32LE(1, 8)
  awb.writeUInt16LE(16, 12)
  awb.writeUInt16LE(42, 16)
  awb.writeUInt32LE(26, 18)
  awb.writeUInt32LE(awb.length, 22)
  awb.set(data, 32)
  for (const streamed of [0, 1]) {
    const cue = {
      CueNameTable: table({ CueIndex: 0, CueName: 'Harbor' }),
      CueTable: table({ ReferenceType: 3, ReferenceIndex: 0 }),
      SequenceTable: table({ NumTracks: 1, TrackIndex: Buffer.from([0, 0]) }),
      TrackTable: table({ EventIndex: 0 }),
      TrackEventTable: table({ Command: Buffer.from([7, 208, 4, 0, 2, 0, 0]) }),
      SynthTable: table({ ReferenceItems: Buffer.from([0, 1, 0, 0]) }),
      WaveformTable: table({ Streaming: streamed, MemoryAwbId: 42, StreamAwbId: 42 }),
      AwbFile: streamed ? Buffer.alloc(0) : awb,
    }
    const read = () => importArchive('Bank.acb', table(cue), streamed ? awb : null, codec)
    const { project: p, audio: a } = read()
    assert.equal(p.arrangements[0].name, 'Harbor')
    assert.equal(p.samples[0].name, 'Harbor')
    codec().open(compileBank(p, a), 0)
    cue.SequenceTable = table({ NumTracks: 2 })
    assert.match(read().audio.warning, /Multi-track/)
  }
  assert.equal(importArchive('test.awb', awb, null, codec).project.samples[0].name, 'Entry 42')
})
