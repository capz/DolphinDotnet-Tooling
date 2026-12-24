import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compileBank, readBank } from '../bank.js'
import { engine } from '../engine.js'
import { ScoreTimeline, parsePosition } from '../timeline.js'
import { validate, checkDraft } from '../model.js'
import { accepts, changeDefinition, definitions } from '../adaptive.js'
import { adxBytes } from '../formats.js'

const module = new WebAssembly.Module(readFileSync(new URL('../codec.wasm', import.meta.url)))
const length = 2000
const audio = {
  rate: 8000,
  channels: 1,
  frames: 6000,
  pcm: Int16Array.from({ length: 6000 }, (_, i) => 1000 + i),
}
function score(segment = false, timing = 'Immediate', fade = 0) {
  const samples = ['Calm', 'Alert', 'Battle'].map((name, i) => ({
    id: name,
    name,
    kind: 'range',
    start: i * length,
    end: (i + 1) * length,
  }))
  const variables = [
    { id: 'combat', name: 'InCombat', type: 'bool', default: false },
    {
      id: 'level',
      name: 'Intensity',
      type: 'enum',
      default: 'Calm',
      options: samples.map(({ id, name }) => ({ id, name })),
    },
    { id: 'count', name: 'Passes', type: 'integer', default: 2, min: 1, max: 3 },
    { id: 'gain', name: 'Tension', type: 'float', default: 0.25, min: 0, max: 1 },
  ]
  const nodes = [
    { type: 'if', id: 'choose', input: 'combat', op: '==', value: true, yes: 'Battle', no: 'Calm' },
    {
      type: 'switch',
      id: 'area',
      input: 'level',
      cases: samples.slice(1).map((s) => ({ value: s.id, next: s.id })),
      default: 'Calm',
    },
    ...samples.map(({ id }) => ({
      type: 'play',
      id,
      sample: id,
      next: segment ? 'area' : 'choose',
      music: {
        group: segment ? undefined : 'Forest',
        entry: 0,
        loopStart: 10,
        timing,
        fade,
        cues: [{ id: 'gate', name: 'Exit', frame: 50 }],
        cue: 'gate',
      },
    })),
    { type: 'input', id: 'control', input: 'level' },
  ].map((n, i) => ({ ...n, x: i * 220, y: 30 }))
  return {
    version: 2,
    source: 'test.wav',
    sampleRate: audio.rate,
    frames: audio.frames,
    samples,
    arrangements: [
      {
        id: 'theme',
        name: 'Theme',
        start: segment ? 'area' : 'choose',
        grid: { bpm: 120, beats: 4, origin: 0 },
        variables,
        nodes,
      },
    ],
  }
}
function play(p, source = audio, codec = 'PCM16') {
  const bank = compileBank(p, source, codec),
    e = engine(module)
  e.open(bank, 0)
  const ptr = e.reserve(8192),
    view = new DataView(e.wasm.memory.buffer, ptr)
  return {
    ...e.wasm,
    bank,
    render(count) {
      const out = []
      while (count > 0) {
        const n = Math.min(count, 4096)
        assert.equal(e.wasm.render(ptr, n), n)
        for (let i = 0; i < n; i++) out.push(view.getInt16(i * 2))
        count -= n
      }
      assert.equal(e.wasm.info(10), 0)
      return out
    },
  }
}
test('typed definitions, stable enum cases, referenced deletion and malformed drafts', () => {
  const p = score(true),
    a = p.arrangements[0],
    v = a.variables[1]
  assert.throws(() =>
    definitions([...a.variables, { id: 'x', name: ' Intensity ', type: 'bool', default: false }]),
  )
  assert.throws(() => changeDefinition(a, 'level', null), /Disconnect/)
  assert.throws(() => changeDefinition(a, 'level', { ...v, options: v.options.slice(0, 2) }), /Switch/)
  assert.throws(() => definitions([{ ...a.variables[3], min: 2 }]))
  assert.throws(() => definitions([{ ...v, default: 'unknown' }]))
  assert(!accepts(a.variables[2], 1.2))
  assert(!accepts(a.variables[0], 1))
  changeDefinition(a, 'level', {
    ...v,
    name: 'Threat',
    options: v.options.map((o) => ({ ...o, name: o.name + '!' })).reverse(),
  })
  const b = play(JSON.parse(JSON.stringify(p)))
  const read = readBank(b.bank, engine(module), 'theme.dndsound').project.arrangements[0]
  assert.deepEqual(read.variables, a.variables)
  assert.equal(read.nodes[1].cases[0].value, 'Alert')
  assert.equal(read.nodes[2].music.cues[0].name, 'Exit')
  assert.equal(b.set_input(1, 5, 0), 1)
  assert.equal(b.render(1)[0], 5000)
  a.nodes[2].music.cues = null
  assert.throws(() => checkDraft(p))
})
test('independent typed players, latest request wins, quantized positions across many loops', () => {
  for (const [timing, at] of [
    ['Next bar', 16000],
    ['Next beat', 4000],
    ['Immediate', 1],
  ]) {
    const p = score(false, timing),
      a = play(p),
      b = play(p)
    assert.equal(a.render(1)[0], 1000)
    for (const [i, t, v] of [
      [0, 0, 2],
      [0, 1, 1],
      [1, 5, 3],
      [2, 3, 1.5],
      [3, 6, 2],
      [9, 0, 1],
    ])
      assert.equal(a.set_input(i, t, v), 0)
    for (let i = 0; i < 1001; i++) a.set_input(0, 0, 1 - (i % 2))
    if (at > 1) {
      a.render(10)
      assert.equal(a.info(9), at - 11)
      a.set_input(0, 0, 0)
      a.render(1)
      assert.equal(a.info(8), 0)
      a.set_input(0, 0, 1)
      assert.equal(a.render(at - 12).at(-1), 1010 + ((at - 11) % 1990))
    }
    assert.equal(a.render(1)[0], 5000 + (at < 2000 ? at : 10 + ((at - 10) % 1990)))
    assert.equal(b.render(1)[0], 1000)
  }
})
test('cue wrap, segment entry, fade envelope, deferred writes and no gaps', () => {
  const a = play(score(true, 'Custom cue', 4))
  a.render(80)
  a.set_input(1, 5, 1)
  assert.equal(a.render(1960).at(-1), 1049)
  assert.deepEqual(a.render(2), [1537, 2026])
  a.set_input(1, 5, 2)
  assert.deepEqual(a.render(3), [2514, 3003, 3004])
  assert.equal(a.render(45).at(-1), 3049)
  assert.equal(a.render(4).at(-1), 5003)
})
test('compressed ADX seek matches decoded source after offset, mid-block and loop wrap', () => {
  const src = engine(module).decode(adxBytes(audio), 2)
  const p = score()
  for (const n of p.arrangements[0].nodes)
    if (n.music) {
      n.music.entry = 3
      n.music.loopEnd = 1997
    }
  const b = play(p, src, 'ADX')
  b.render(1989)
  b.set_input(0, 0, 1)
  assert.deepEqual(b.render(12), [...src.pcm.slice(5992, 6000), ...src.pcm.slice(4013, 4017)])
  b.set_input(0, 0, 0)
  assert.equal(b.render(1)[0], src.pcm[17])
})
test('Set writes without consuming frames, integer switch and float comparison, cycles rejected', () => {
  const p = score(),
    a = p.arrangements[0]
  a.nodes.unshift({ type: 'set', id: 'set', input: 'count', value: 3, next: 'area', x: 0, y: 0 })
  a.start = 'set'
  Object.assign(a.nodes[2], { input: 'count', cases: [{ value: 3, next: 'choose' }] })
  Object.assign(a.nodes[1], { input: 'gain', op: '>', value: 0.1 })
  const e = play(p)
  assert.equal(e.render(1)[0], 5000)
  assert.equal(e.input_value(2), 3)
  a.nodes[0].next = 'set'
  assert.throws(() => validate(p), /without playing/)
  a.nodes[0].next = 'area'
  a.nodes[2].cases.push({ value: 3, next: 'Battle' })
  assert.throws(() => validate(p), /duplicate/)
  a.nodes[2].cases = []
  a.nodes[2].input = 'gain'
  assert.throws(() => validate(p))
})
test('reject misalignment, unreachable cues, invalid ranges, overlong fades and damaged bank', () => {
  for (const patch of [
    { loopStart: 11 },
    { timing: 'Custom cue', cue: 'bad' },
    { entry: 2001 },
    { fade: 2000 },
  ]) {
    const p = score()
    Object.assign(p.arrangements[0].nodes[2].music, patch)
    assert.throws(() => validate(p))
  }
  const data = play(score()).bank
  new DataView(data.buffer).setUint32(52, 0xffffffff)
  assert.throws(() => engine(module).open(data, 0))
})

test('fractional beat grid stays anchored after a million frames and commits the latest branch', () => {
  const p = score(true, 'Next beat')
  p.arrangements[0].grid = { bpm: 123.456, beats: 3, origin: 17 }
  const a = play(p)
  for (let i = 0; i < 256; i++) a.render(4096)
  const now = 256 * 4096
  const period = (audio.rate * 60) / 123.456
  const next = 17 + Math.ceil((Math.floor((now - 17) / period) + 1) * period)
  a.set_input(1, 5, 1)
  a.render(next - now)
  a.set_input(1, 5, 2)
  assert.equal(a.render(1)[0], 5000)
  a.set_input(1, 5, 1)
  a.render(1)
  assert.ok(a.info(9) > 3800)
})

test('one-shot bridge after a cue, followed by segment with entry offset', () => {
  const p = score(true, 'Custom cue')
  const a = p.arrangements[0]
  a.nodes.push({ type: 'play', id: 'bridge', sample: 'Alert', next: 'Battle', x: 10, y: 20 })
  a.nodes[1].cases[1].next = 'bridge'
  a.nodes[4].music.entry = 30
  const e = play(p)
  e.render(2)
  e.set_input(1, 5, 2)
  e.render(48)
  assert.equal(e.render(1)[0], 3000)
  e.render(1999)
  assert.equal(e.render(1)[0], 5030)
})

test('Set is speculative until the boundary, with stable IDs in a reopened bank', () => {
  const p = score(false, 'Next beat')
  const a = p.arrangements[0]
  a.nodes[0].yes = 'set'
  a.nodes.push({ type: 'set', id: 'set', input: 'level', value: 'Battle', next: 'Battle', x: 10, y: 20 })
  const e = play(p)
  e.render(9)
  e.set_input(0, 0, 1)
  e.render(3991)
  assert.equal(e.input_value(1), 0)
  e.render(1)
  assert.equal(e.input_value(1), 2)
  const copy = readBank(e.bank, engine(module), 'test.dndsound')
  const set = copy.project.arrangements[0].nodes.at(-1)
  assert.equal(set.input, 'level')
  assert.equal(set.value, 'Battle')
  assert.deepEqual(compileBank(copy.project, copy.audio), e.bank)
})

test('rapid aligned requests finish the current fade first and identical signals stay at unity', () => {
  const p = score(false, 'Immediate', 4)
  const e = play(p)
  e.render(1)
  e.set_input(0, 0, 1)
  assert.deepEqual(e.render(2), [2001, 3002])
  e.set_input(0, 0, 0)
  assert.deepEqual(e.render(6), [4003, 5004, 4005, 3006, 2007, 1008])
  const same = play(p, { ...audio, pcm: new Int16Array(6000).fill(32767) })
  same.render(12)
  same.set_input(0, 0, 1)
  assert.deepEqual(same.render(5), Array(5).fill(32767))
})

function session(p) {
  const codec = engine(module)
  codec.open(compileBank(p, audio), 0)
  const { wasm } = codec,
    ptr = codec.reserve(8192)
  const timeline = new ScoreTimeline(wasm, 1, [0, 5, 3, 6], [0, 0, 2, 0.25])
  const data = new DataView(wasm.memory.buffer, ptr)
  return {
    timeline,
    wasm,
    play(frames) {
      assert.ok(frames <= 4096)
      const n = timeline.render(ptr, frames)
      return Array.from({ length: n }, (_, i) => data.getInt16(2 * i))
    },
  }
}
test('timecodes accept seconds, minutes and exact frame positions', () => {
  assert.equal(parsePosition('1:02.500', 8000), 500000)
  assert.equal(parsePosition(' 0.125 ', 8000), 1000)
  assert.equal(parsePosition('40001f', 8000), 40001)
  for (const s of ['0:60', '1:2:3', '-1', '1.2f', '', 'NaN']) assert.ok(Number.isNaN(parsePosition(s, 8000)))
})
test('scrubbing restores the exact frame, Set writes, fade phase and recorded future requests', () => {
  const p = score(false, 'Next beat', 100)
  const a = p.arrangements[0]
  a.nodes[0].yes = 'set'
  a.nodes.push({ type: 'set', id: 'set', input: 'level', value: 'Battle', next: 'Battle', x: 10, y: 20 })
  const { timeline, wasm, play } = session(p)
  assert.equal(timeline.duration, 0)
  const before = play(250)
  timeline.record([[0, 1]])
  const pcm = before.concat(play(4096))
  assert.equal(wasm.input_value(1), 2)
  for (const frame of [4027, 5, 4000, 3999, 4099, 0, 2000, 221]) {
    assert(timeline.jump(frame))
    assert.equal(wasm.input_value(1), frame < 4000 ? 0 : 2)
    assert.deepEqual(play(135), pcm.slice(frame, frame + 135))
  }
  assert(timeline.jump(100))
  timeline.record([[3, 0.8]])
  play(4080)
  assert.equal(wasm.info(0), 1)
  assert(timeline.jump(8000 * 3600))
  assert.equal(play(1)[0], 1000 + 10 + ((8000 * 3600 - 10) % 1990))
})
test('jump across a finite loop, request an exit, replay it and recover from invalid seeks', () => {
  const p = score()
  p.arrangements[0].start = 'verse'
  p.arrangements[0].nodes = [
    { type: 'loop', name: 'Verse', id: 'verse', iterations: 3, body: 'play', done: 'outro' },
    { type: 'play', sample: 'Calm', id: 'play', next: 'repeat' },
    { type: 'endPass', id: 'repeat', loop: 'verse' },
    { type: 'play', sample: 'Alert', id: 'outro', next: 'end' },
    { type: 'end', id: 'end' },
  ].map((n, i) => ({ ...n, x: i * 220, y: 0 }))
  const { timeline, wasm, play } = session(p)
  assert.equal(timeline.duration, 8000)
  assert(timeline.jump(4010))
  assert.equal(wasm.info(5), 2)
  assert.deepEqual(play(1), [1010])
  assert(timeline.jump(2000))
  assert.equal(wasm.info(5), 1)
  timeline.record('exit')
  assert.equal(timeline.duration, 6000)
  assert(timeline.jump(4000))
  assert.deepEqual(play(1), [3000])
  assert(!timeline.jump(6000))
  assert(!timeline.jump(-1))
  assert.deepEqual(play(1), [3001])
  assert(timeline.jump(1999))
  assert.equal(play(2002).at(-1), 3000)
})
test('local clip scrubs keep arrangement time and move a pending custom cue', () => {
  const { timeline, wasm, play } = session(score(true, 'Custom cue'))
  play(10)
  timeline.record([[1, 1]])
  play(10)
  assert.equal(wasm.info(9), 30)
  assert(timeline.record({ clip: 45 }))
  assert.equal(wasm.info(9), 5)
  assert.equal(timeline.frame, 20)
  assert.deepEqual(play(6), [1045, 1046, 1047, 1048, 1049, 3000])
  assert(timeline.jump(20))
  assert.deepEqual(play(6), [1045, 1046, 1047, 1048, 1049, 3000])
  assert(!timeline.record({ clip: 2000 }))
})

function arithmetic(p, props) {
  const a = p.arrangements[0]
  a.nodes.push({
    id: 'math',
    type: 'arithmetic',
    x: 0,
    y: 200,
    input: 'count',
    op: '+',
    value: -1,
    next: 'choose',
    ...props,
  })
  a.start = 'math'
}

test('Arithmetic writes A once before frame zero and preserves the operator and bindings in DNB2', () => {
  for (const [props, index, result] of [
    [{ op: '+' }, 2, 1],
    [{ op: '-' }, 2, 3],
    [{ op: '*', value: 1.5 }, 2, 3],
    [{ op: '/', value: 2 }, 2, 1],
    [{ op: '/', rhs: 'count' }, 2, 1],
    [{ op: '*', input: 'gain', rhs: 'count' }, 3, 0.5],
  ]) {
    const p = score()
    arithmetic(p, props)
    const e = play(p)
    assert.deepEqual(e.render(2), [1000, 1001])
    assert.equal(e.input_value(index), result)
    assert.equal(e.input_value(index === 3 ? 2 : 3), index === 3 ? 2 : 0.25)
    const copy = readBank(e.bank, engine(module), 'math.dndsound')
    const n = copy.project.arrangements[0].nodes.at(-1)
    assert.equal(n.input, props.input ?? 'count')
    assert.equal(n.op, props.op)
    assert.equal(n.rhs, props.rhs)
    assert.equal(n.value, props.value ?? -1)
    assert.deepEqual(compileBank(copy.project, copy.audio), e.bank)
  }
})

test('Arithmetic validates operators, numeric references and fixed divisors', () => {
  for (const props of [
    { op: '%' },
    { input: 'combat' },
    { rhs: 'level' },
    { rhs: 'missing' },
    { value: Infinity },
    { op: '/', value: 0 },
    { op: '/', value: 1e-49 },
  ]) {
    const p = score()
    arithmetic(p, props)
    assert.throws(() => compileBank(p, audio), /Arithmetic/)
  }
  const p = score()
  arithmetic(p, { rhs: 'gain' })
  const a = p.arrangements[0]
  for (const id of ['gain', 'count']) assert.throws(() => changeDefinition(a, id, null), /Disconnect/)
  const bank = compileBank(p, audio)
  const offset = 64 + p.samples.length * 20 + 24 + a.variables.length * 12 + (a.nodes.length - 1) * 32
  for (const [word, value] of [
    [1, 0],
    [2, 4],
    [4, a.nodes.length],
    [5, 2],
    [5, 100],
  ]) {
    const invalid = bank.slice()
    new DataView(invalid.buffer).setUint32(offset + word * 4, value)
    assert.throws(() => engine(module).open(invalid, 0))
  }
})

test('A failed Arithmetic write preserves A and follows Next during playback and seeks', () => {
  for (const props of [
    { value: 2 },
    { op: '/', value: 3 },
    { op: '/', rhs: 'gain' },
    { op: '*', value: 3e38 },
  ]) {
    const p = score()
    arithmetic(p, props)
    const { timeline, wasm, play } = session(p)
    if (props.rhs) timeline.record([[3, 0]])
    assert.deepEqual(play(1), [1000])
    assert.equal(wasm.input_value(2), 2)
    assert.equal(wasm.info(10), 3)
    assert.ok(timeline.jump(50))
    assert.deepEqual(play(1), [1050])
    assert.equal(wasm.input_value(2), 2)
  }
})

test('Pending Arithmetic commits exactly once at the beat, including after a rewind', () => {
  const p = score(false, 'Next beat')
  arithmetic(p, { next: 'Battle', value: 1 })
  const a = p.arrangements[0]
  a.start = 'choose'
  a.nodes[0].yes = 'math'
  const { timeline, wasm, play } = session(p)
  play(1)
  timeline.record([[0, 1]])
  play(20)
  timeline.record([[0, 0]])
  play(20)
  assert.equal(wasm.input_value(2), 2)
  timeline.record([[0, 1]])
  play(3959)
  assert.equal(wasm.input_value(2), 2)
  const audio = play(100)
  assert.equal(wasm.input_value(2), 3)
  assert.ok(timeline.jump(3999))
  assert.equal(wasm.input_value(2), 2)
  play(1)
  assert.deepEqual(play(100), audio)
  assert.equal(wasm.input_value(2), 3)
  assert.equal(wasm.info(10), 0)
})

test('A canceled division by zero reports no warning, a committed one still enters Play', () => {
  const p = score(false, 'Next beat')
  arithmetic(p, { next: 'Battle', op: '/', rhs: 'gain' })
  const a = p.arrangements[0]
  a.start = 'choose'
  a.nodes[0].yes = 'math'
  const { timeline, wasm, play } = session(p)
  play(1)
  timeline.record([[3, 0], [0, 1]])
  play(19)
  timeline.record([[0, 0]])
  play(3981)
  assert.equal(wasm.info(10), 0)
  assert.equal(wasm.info(0), 1)
  timeline.record([[0, 1]])
  play(3999)
  assert.equal(wasm.info(10), 0)
  play(1)
  assert.equal(wasm.info(10), 3)
  assert.equal(wasm.input_value(2), 2)
  assert.equal(wasm.info(0), 3)
})
