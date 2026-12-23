import { check, validate, opcodes, positions, sampleName } from './model.js'
import { positionBankNodes } from './graph.js'
import { pcmBytes, adxBytes } from './formats.js'

const scratch = new DataView(new ArrayBuffer(4))
function bits(value) {
  scratch.setFloat32(0, Number(value))
  return scratch.getUint32(0)
}
export const ordered = (p) => [...p.samples].sort((a, b) => a.start - b.start)
export function compileBank(p, audio, compression = 'PCM16', preview = false) {
  const metadata = validate(p)
  check(audio.rate === p.sampleRate && audio.frames === p.frames, 'Project does not match the audio')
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
    for (const v of g.variables)
      variables.push([
        key(v.name),
        v.type === 'bool' ? 0 : metadata[gi].usedCounts.has(v.id) ? 2 : 1,
        bits(v.default),
      ])
    for (const n of g.nodes) {
      const row = [opcodes.indexOf(n.type)]
      switch (n.type) {
        case 'play':
          row.push(sample(n.sample), dest(n.next))
          break
        case 'if':
          row.push(
            variable(n.input),
            positions.indexOf(n.op),
            bits(n.value ?? 0),
            dest(n.yes),
            dest(n.no),
            n.rhs ? variable(n.rhs) + 1 : 0,
          )
          break
        case 'switch':
          row.push(variable(n.input), cases.length, n.cases.length, dest(n.default))
          for (const c of n.cases) cases.push([bits(c.value), dest(c.next)])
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
        case 'endPass':
          row.push(dest(n.loop))
          break
      }
      while (row.length < 8) row.push(0)
      nodes.push(row)
    }
  })
  check(
    nodes.length <= 16384 && variables.length <= 4096 && cases.length <= 32768 && keys.length <= 32768,
    'Bank index exceeds SDK limits',
  )
  const tables = [regions, graphs, variables, nodes, cases]
  const offset = 64 + tables.reduce((n, t) => n + t.length * (t[0]?.length || 0) * 4, 0) + keys.length * 128
  const compressed = compression === 'ADX'
  const payload = compressed ? audio.originalAdx || adxBytes(audio) : pcmBytes(audio)
  const cost = offset + payload.length + (compressed ? 16 * samples.length : 0) + 1024
  check(preview || cost <= 16 * 1024 * 1024, 'Bank exceeds 16 MiB. Reduce the sample rate or choose ADX.')
  const result = new Uint8Array(offset + payload.length),
    d = new DataView(result.buffer)
  const header = [
    0x444e4231,
    offset,
    compressed ? 2 : 1,
    audio.rate,
    audio.channels,
    audio.frames,
    ...tables.map((t) => t.length),
    keys.length,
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
    K = C + nc * 2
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
      return {
        id: 'v' + j,
        name: name(word(v)),
        type: word(v + 1) ? 'number' : 'bool',
        default: word(v + 1) ? f(v + 2) : !!f(v + 2),
      }
    })
    const nodes = Array.from({ length: word(base + 2) }, (_, i) => {
      const j = word(base + 1) + i,
        t = N + 8 * j
      const at = (k) => word(t + k),
        dest = (k) => 'n' + at(k)
      const n = { id: 'n' + j, type: opcodes[at(0)] }
      const val = (k) => (word(V + at(1) * 3 + 1) ? f(k) : !!f(k))
      switch (n.type) {
        case 'play':
          Object.assign(n, { sample: 's' + at(1), next: dest(2) })
          break
        case 'if':
          Object.assign(n, {
            input: 'v' + at(1),
            op: positions[at(2)],
            value: val(t + 3),
            rhs: at(6) ? 'v' + (at(6) - 1) : undefined,
            yes: dest(4),
            no: dest(5),
          })
          break
        case 'switch':
          Object.assign(n, {
            input: 'v' + at(1),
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
            iterations: at(2) === 2 ? { infinite: true } : at(2) === 1 ? { variable: 'v' + at(3) } : at(3),
            body: dest(4),
            done: dest(5),
            exitIf: at(6) ? 'v' + (at(6) - 1) : undefined,
          })
          break
        case 'endPass':
          n.loop = dest(1)
          break
      }
      return n
    })
    positionBankNodes(nodes)
    return { id: 'a' + g, name: name(word(base)), variables, nodes, start: 'n' + word(base + 3) }
  })
  const audio =
    word(2) === 1 ? readPcm(data.subarray(word(1)), word(3), word(4)) : codec.decode(data.subarray(word(1)), 2)
  const project = { version: 1, source, sampleRate: audio.rate, frames: audio.frames, samples, arrangements }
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
