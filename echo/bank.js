import { inputKind, operand, timings } from './adaptive.js'
import {
  check,
  validate,
  extendedNode,
  hasBreak,
  arithmeticOps,
  opcodes,
  positions,
  sampleName,
} from './model.js'
import { positionBankNodes } from './graph.js'
import { pcmBytes, adxBytes } from './formats.js'

// DNB2 stores a breaking End pass as a distinct opcode. This keeps older
// readers from silently treating a Break route as a normal loop return.
const BREAK = 9
const ALWAYS = 0xffffffff
const scratch = new DataView(new ArrayBuffer(4))
function bits(value) {
  scratch.setFloat32(0, Number(value))
  return scratch.getUint32(0)
}
export const ordered = (p) => [...p.samples].sort((a, b) => a.start - b.start)
export function compileBank(p, audio, compression = 'PCM16', preview = false) {
  const metadata = validate(p)
  check(audio.rate === p.sampleRate && audio.frames === p.frames, 'Project does not match the audio')
  const extended = p.arrangements.some(
    (a) =>
      (p.version === 2 && a.variables.length) ||
      a.grid ||
      a.nodes.some(extendedNode) ||
      a.variables.some((v) => inputKind(v) > 1 || v.min != null || v.max != null || v.description),
  )
  const defs = [],
    options = [],
    music = [],
    cues = [],
    grids = []
  const samples = ordered(p),
    graphs = [],
    variables = [],
    nodes = [],
    cases = [],
    keys = []
  const key = (name) => {
    let i = keys.indexOf(name)
    if (i < 0) {
      i = keys.length
      keys.push(name)
    }
    return i
  }
  const sample = (id) => samples.findIndex((s) => s.id === id)
  const regions = samples.map((s) => [
    key(sampleName(s)),
    s.start,
    s.end,
    s.loopId ? sample(s.loopId) + 1 : 0,
    (s.kind === 'loop' ? 1 : 0) + ((s.playback ?? s.kind) === 'loop' ? 2 : 0),
  ])
  p.arrangements.forEach((g, gi) => {
    const first = nodes.length,
      v0 = variables.length
    const dest = (id) => first + g.nodes.findIndex((n) => n.id === id)
    const variable = (id) => v0 + g.variables.findIndex((v) => v.id === id)
    graphs.push([key(g.name), first, g.nodes.length, dest(g.start), v0, g.variables.length])
    if (extended)
      grids.push(g.grid ? [Math.round(g.grid.bpm * 1000), g.grid.beats, g.grid.origin] : [0, 0, 0])
    for (const v of g.variables) {
      const kind = inputKind(v)
      variables.push([
        key(v.name),
        metadata[gi].usedCounts.has(v.id) ? kind + 1 : kind,
        bits(operand(v, v.default)),
      ])
      if (extended) {
        defs.push([
          key(v.id),
          bits(v.min ?? -Infinity),
          bits(v.max ?? Infinity),
          options.length,
          v.options?.length ?? 0,
          v.description ? key(v.description) + 1 : 0,
        ])
        for (const o of v.options || []) options.push([key(o.id), key(o.name)])
      }
    }
    for (const n of g.nodes) {
      const row = [opcodes.indexOf(n.type)]
      switch (n.type) {
        case 'play':
          row.push(sample(n.sample), dest(n.next))
          if (n.music) {
            const m = n.music,
              s = samples[row[1]]
            row.push(music.length + 1)
            music.push([
              m.group ? key(m.group) + 1 : 0,
              m.entry,
              m.loopStart,
              m.loopEnd ?? s.end - s.start - m.entry,
              timings.indexOf(m.timing),
              m.cues.findIndex((c) => c.id === m.cue) + 1,
              m.fade,
              cues.length,
              m.cues.length,
              Number(!!m.override),
            ])
            for (const c of m.cues) cues.push([key(c.id), key(c.name), c.frame])
          }
          break
        case 'input':
          row.push(variable(n.input))
          break
        case 'arithmetic':
          row.push(
            variable(n.input),
            arithmeticOps.indexOf(n.op),
            bits(n.value ?? 0),
            dest(n.next),
            n.rhs ? variable(n.rhs) + 1 : 0,
          )
          break
        case 'set':
          row.push(
            variable(n.input),
            bits(operand(g.variables[variable(n.input) - v0], n.value)),
            dest(n.next),
          )
          break
        case 'endPass':
        case 'if': {
          const exit = hasBreak(n)
          if (n.type === 'endPass' && !exit) {
            row.push(dest(n.loop))
            break
          }
          if (exit) row[0] = BREAK
          const always = exit && n.breakMode === 'Always'
          row.push(
            always ? ALWAYS : variable(n.input),
            always ? 0 : positions.indexOf(n.op),
            always ? 0 : bits(n.value ?? 0),
            dest(exit ? n.loop : n.yes),
            dest(exit ? n.breakTo : n.no),
            !always && n.rhs ? variable(n.rhs) + 1 : 0,
          )
          break
        }
        case 'switch':
          row.push(variable(n.input), cases.length, n.cases.length, dest(n.default))
          for (const c of n.cases)
            cases.push([bits(operand(g.variables[row[1] - v0], c.value)), dest(c.next)])
          break
        case 'loop': {
          const it = n.iterations
          row.push(
            key(n.name),
            it.infinite ? 2 : it.variable ? 1 : 0,
            it.variable ? variable(it.variable) : it.infinite ? 0 : it,
            dest(n.body),
            dest(n.done),
            n.exitIf ? variable(n.exitIf) + 1 : 0,
          )
          break
        }
      }
      while (row.length < 8) row.push(0)
      nodes.push(row)
    }
  })
  check(
    nodes.length <= 16384 &&
      variables.length <= 4096 &&
      cases.length <= 32768 &&
      keys.length <= 32768 &&
      options.length <= 32768 &&
      cues.length <= 32768,
    'Bank index exceeds SDK limits',
  )
  const tables = [regions, graphs, variables, nodes, cases]
  if (extended) tables.push(defs, options, music, cues, grids)
  const offset = 64 + tables.reduce((n, t) => n + t.length * (t[0]?.length || 0) * 4, 0) + keys.length * 128
  const compressed = compression === 'ADX'
  const payload = compressed ? audio.originalAdx || adxBytes(audio) : pcmBytes(audio)
  const cost =
    offset +
    payload.length +
    (compressed ? 16 * (music.length ? Math.ceil(audio.frames / 256) : samples.length) : 0) +
    1024
  check(preview || cost <= 16 * 1024 * 1024, 'Bank exceeds 16 MiB. Reduce the sample rate or choose ADX.')
  const result = new Uint8Array(offset + payload.length),
    d = new DataView(result.buffer)
  const header = [
    extended ? 0x444e4232 : 0x444e4231,
    offset,
    compressed ? 2 : 1,
    audio.rate,
    audio.channels,
    audio.frames,
    ...tables.slice(0, 5).map((t) => t.length),
    keys.length,
    options.length,
    music.length,
    cues.length,
  ]
  header.forEach((n, i) => d.setUint32(i * 4, n))
  let pos = 64
  for (const t of tables)
    for (const r of t)
      for (const w of r) {
        d.setUint32(pos, w)
        pos += 4
      }
  for (const name of keys) {
    d.setUint16(pos, name.length)
    for (let j = 0; j < name.length; j++) d.setUint16(pos + 2 + j * 2, name.charCodeAt(j))
    pos += 128
  }
  result.set(payload, offset)
  return result
}

// Always run the native parser first. Reconstruct editor identities and
// positions, which are intentionally omitted from the runtime bank.
export function readBank(data, codec, source) {
  codec.open(data, -1)
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const word = (i) => d.getUint32(i * 4),
    f = (i) => d.getFloat32(i * 4)
  const [ns, ng, nv, nn, nc] = [6, 7, 8, 9, 10].map(word)
  const G = 16 + ns * 5,
    V = G + ng * 6,
    N = V + nv * 3,
    C = N + nn * 8,
    extended = word(0) === 0x444e4232,
    D = C + nc * 2,
    O = D + nv * 6,
    M = O + word(12) * 2,
    Q = M + word(13) * 10,
    T = Q + word(14) * 3,
    K = extended ? T + ng * 3 : D
  function name(id) {
    const at = (K + 32 * id) * 4
    return Array.from({ length: d.getUint16(at) }, (_, i) =>
      String.fromCharCode(d.getUint16(at + 2 + i * 2)),
    ).join('')
  }
  const samples = Array.from({ length: ns }, (_, i) => {
    const r = 16 + i * 5,
      flags = word(r + 4)
    return {
      id: 's' + i,
      name: name(word(r)),
      kind: flags & 1 ? 'loop' : 'range',
      start: word(r + 1),
      end: word(r + 2),
      playback: flags & 2 ? 'loop' : 'oneShot',
      loopId: word(r + 3) ? 's' + (word(r + 3) - 1) : undefined,
    }
  })
  const arrangements = Array.from({ length: ng }, (_, g) => {
    const base = G + g * 6,
      v0 = word(base + 4)
    const variables = Array.from({ length: word(base + 5) }, (_, i) => {
      const j = v0 + i,
        v = V + 3 * j
      const a = D + j * 6,
        type = ['bool', 'number', 'number', 'integer', 'integer', 'enum', 'float'][word(v + 1)]
      const def = {
        id: extended ? name(word(a)) : 'v' + j,
        name: name(word(v)),
        type,
        default: type === 'bool' ? !!f(v + 2) : f(v + 2),
      }
      if (extended) {
        if (Number.isFinite(f(a + 1))) def.min = f(a + 1)
        if (Number.isFinite(f(a + 2))) def.max = f(a + 2)
        if (word(a + 5)) def.description = name(word(a + 5) - 1)
        if (type === 'enum') {
          def.options = Array.from({ length: word(a + 4) }, (_, i) => {
            const o = O + 2 * (word(a + 3) + i)
            return { id: name(word(o)), name: name(word(o + 1)) }
          })
          def.default = def.options[def.default].id
        }
      }
      return def
    })
    const nodes = Array.from({ length: word(base + 2) }, (_, i) => {
      const j = word(base + 1) + i,
        t = N + 8 * j
      const at = (k) => word(t + k),
        dest = (k) => 'n' + at(k)
      const n = { id: 'n' + j, type: at(0) === BREAK ? 'endPass' : opcodes[at(0)] }
      const variable = (index) => variables[index - v0]
      const val = (k) => {
        const v = variable(at(1))
        return v.type === 'bool' ? !!f(k) : v.type === 'enum' ? v.options[f(k)].id : f(k)
      }
      switch (n.type) {
        case 'play':
          Object.assign(n, { sample: 's' + at(1), next: dest(2) })
          if (extended && at(3)) {
            const m = M + 10 * (at(3) - 1)
            const cues = Array.from({ length: word(m + 8) }, (_, i) => {
              const c = Q + 3 * (word(m + 7) + i)
              return { id: name(word(c)), name: name(word(c + 1)), frame: word(c + 2) }
            })
            n.music = {
              group: word(m) ? name(word(m) - 1) : undefined,
              entry: word(m + 1),
              loopStart: word(m + 2),
              loopEnd: word(m + 3),
              timing: timings[word(m + 4)],
              cue: cues[word(m + 5) - 1]?.id,
              fade: word(m + 6),
              override: !!word(m + 9),
              cues,
            }
          }
          break
        case 'input':
          n.input = variable(at(1)).id
          break
        case 'arithmetic':
          Object.assign(n, {
            input: variable(at(1)).id,
            op: arithmeticOps[at(2)],
            value: f(t + 3),
            next: dest(4),
            rhs: at(5) ? variable(at(5) - 1).id : undefined,
          })
          break
        case 'set':
          Object.assign(n, { input: variable(at(1)).id, value: val(t + 2), next: dest(3) })
          break
        case 'endPass':
        case 'if':
          if (at(0) === BREAK) {
            Object.assign(n, {
              loop: dest(4),
              breakTo: dest(5),
              breakMode: at(1) === ALWAYS ? 'Always' : 'If',
            })
            if (n.breakMode === 'Always') break
          } else if (n.type === 'endPass') {
            n.loop = dest(1)
            break
          } else Object.assign(n, { yes: dest(4), no: dest(5) })
          Object.assign(n, {
            input: variable(at(1)).id,
            op: positions[at(2)],
            value: val(t + 3),
            rhs: at(6) ? variable(at(6) - 1).id : undefined,
          })
          break
        case 'switch':
          Object.assign(n, {
            input: variable(at(1)).id,
            cases: Array.from({ length: at(3) }, (_, l) => ({
              value: val(C + 2 * (at(2) + l)),
              next: 'n' + word(C + 2 * (at(2) + l) + 1),
            })),
            default: dest(4),
          })
          break
        case 'loop':
          Object.assign(n, {
            name: name(at(1)),
            iterations:
              at(2) === 2 ? { infinite: true } : at(2) === 1 ? { variable: variable(at(3)).id } : at(3),
            body: dest(4),
            done: dest(5),
            exitIf: at(6) ? variable(at(6) - 1).id : undefined,
          })
          break
      }
      return n
    })
    positionBankNodes(nodes)
    const t = T + 3 * g
    const grid =
      extended && word(t) ? { bpm: word(t) / 1000, beats: word(t + 1), origin: word(t + 2) } : undefined
    return { grid, id: 'a' + g, name: name(word(base)), variables, nodes, start: 'n' + word(base + 3) }
  })
  const audio =
    word(2) === 1
      ? readPcm(data.subarray(word(1)), word(3), word(4))
      : codec.decode(data.subarray(word(1)), 2)
  const project = {
    version: extended ? 2 : 1,
    source,
    sampleRate: audio.rate,
    frames: audio.frames,
    samples,
    arrangements,
  }
  validate(project)
  return { audio, project }
}
export function readPcm(bytes, rate, channels) {
  check([1, 2].includes(channels) && bytes.length % (2 * channels) === 0, 'Incomplete PCM frames')
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const pcm = new Int16Array(bytes.length / 2)
  for (let i = 0; i < pcm.length; i++) pcm[i] = d.getInt16(i * 2)
  return { rate, channels, pcm, frames: pcm.length / channels }
}
