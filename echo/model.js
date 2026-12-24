import { accepts, checkMusic, definitions, numeric } from './adaptive.js'
export function check(value, message) {
  if (!value) throw new Error(message)
  return value
}
export const uid = () => crypto.randomUUID()
export const positions = ['==', '!=', '<', '<=', '>', '>=']
// The array indices are the on-disk DNB2 operator and node codes.
export const arithmeticOps = ['+', '-', '*', '/']
export const opcodes = ['end', 'play', 'if', 'switch', 'loop', 'endPass', 'set', 'input', 'arithmetic']
export const hasBreak = (n) => n.type === 'endPass' && (n.breakMode === 'If' || n.breakMode === 'Always')
export const hasCondition = (n) => n.type === 'if' || (n.type === 'endPass' && n.breakMode === 'If')
export const extendedNode = (n) => n.music || ['set', 'input', 'arithmetic'].includes(n.type) || hasBreak(n)
export const numberOK = (n) => Number.isFinite(n) && Number.isFinite(Math.fround(n))
export const countOK = (n) => Number.isInteger(n) && n >= 0 && n <= 16777215
export const sampleName = (s) => s.name || 'Loop ' + s.id.slice(0, 8)
export const cleanName = (name) => name.replace(/\.[^.]*$/, '').slice(0, 54) || 'Track'
export const byId = (a, id) => a.find((x) => x.id === id)
export function unique(name, items) {
  let base = name.slice(0, 58),
    s = base,
    i = 1
  while (items.some((x) => x.name === s)) s = base + ' ' + ++i
  return s
}
export const play = (sample, x, y, next = null) => ({
  type: 'play',
  sample: sample.id,
  id: uid(),
  x,
  y,
  next,
})
export function simpleFlow(name, parts, repeat = null) {
  const end = { id: uid(), type: 'end', x: 0, y: 0 }
  const nodes = parts.map((s, i) => play(s, 32 + i * 210, 202))
  if (repeat) {
    const loop = {
      type: 'loop',
      name: 'Repeat',
      id: uid(),
      x: nodes.length * 210 + 32,
      y: 155,
      iterations: { infinite: true },
      done: end.id,
    }
    const back = { type: 'endPass', id: uid(), loop: loop.id, x: loop.x + 474, y: 112 }
    const body = play(repeat, loop.x + 250, 104, back.id)
    loop.body = body.id
    nodes.push(loop, body, back)
    end.x = body.x
    end.y = 342
  } else {
    end.x = 32 + 210 * nodes.length
    end.y = 225
  }
  for (let i = 0; i < parts.length; i++) nodes[i].next = nodes[i + 1]?.id || end.id
  return { name, id: uid(), start: nodes[0]?.id || end.id, nodes: [...nodes, end], variables: [] }
}
export function imported(source, audio, markers = [], defaultLoop = null) {
  const { rate, frames, loop } = audio
  const name = cleanName(source)
  const samples = [],
    arrangements = []
  function add(label, start, end, kind = 'range') {
    const s = { id: uid(), name: unique(label, samples), start, end, kind }
    samples.push(s)
    return s
  }
  const full = add(name, 0, frames)
  let selected
  for (const m of markers) {
    check(
      Number.isInteger(m.start) &&
        Number.isInteger(m.end) &&
        m.start >= 0 &&
        m.end <= frames &&
        m.start < m.end,
      'Invalid marker bounds',
    )
    const region = add(m.name || 'Loop', m.start, m.end, m.kind || 'loop')
    if (m.name === defaultLoop && region.kind === 'loop') selected = region
  }
  const active = loop || selected
  if (active) {
    const { start, end } = active
    const section =
      samples.find((s) => s.kind === 'loop' && s.start === start && s.end === end) ||
      add('loop', start, end, 'loop')
    if (selected && selected !== section)
      audio.warning = 'Kept the embedded loop. The companion default differs.'
    const intro = start ? [add('intro', 0, start)] : []
    if (end < frames) add('tail', end, frames)
    full.loopId = section.id
    full.playback = 'oneShot'
    arrangements.push(simpleFlow(name, intro, section))
  } else arrangements.push(simpleFlow(name, [full]))
  return { version: 1, source, sampleRate: rate, frames, samples, arrangements }
}
export function outputs(n) {
  switch (n.type) {
    case 'endPass':
      return hasBreak(n) ? [['breakTo', 'Break', n.breakTo]] : []
    case 'set':
    case 'arithmetic':
    case 'play':
      return [['next', 'Next', n.next]]
    case 'loop':
      return [
        ['body', 'Body', n.body],
        ['done', 'Done', n.done],
      ]
    case 'if':
      return [
        ['yes', 'True', n.yes],
        ['no', 'False', n.no],
      ]
    case 'switch':
      return [...n.cases.map((c, i) => [i, String(c.value), c.next]), ['default', 'Default', n.default]]
    default:
      return []
  }
}
export function connect(node, key, target) {
  if (typeof key === 'number') node.cases[key].next = target
  else node[key] = target
}

// Echo and the SDK compare Switch inputs as single-precision numbers.
export function switchIndex(cases, value) {
  if (typeof value === 'string') return cases.findIndex((c) => c.value === value)
  const input = Math.fround(value)
  return cases.findIndex((c) => Math.fround(c.value) === input)
}

export function unusedCase(cases, type) {
  const used = new Set(cases.map((c) => Math.fround(c.value)))
  if (type === 'bool') return [true, false].find((v) => !used.has(Number(v)))
  let value = 0
  while (used.has(value)) value++
  return value
}

// Highlight the current input route, including decisions with a shared Play
// destination. Stop tracing at an earlier Play if a variable has since changed.
export function routeTo(flow, target, values) {
  const inputs = new Map(
    flow.variables.map((v, i) => [v.id, v.type === 'enum' ? values[i] : Math.fround(values[i])]),
  )
  const queue = [[flow.start, []]],
    visited = new Set()
  for (const [id, path] of queue) {
    if (id === target) return path
    if (visited.has(id)) continue
    visited.add(id)
    const node = byId(flow.nodes, id),
      x = inputs.get(node.input)
    let links = outputs(node)
    if (hasCondition(node)) {
      const y = node.rhs ? inputs.get(node.rhs) : Math.fround(node.value)
      const take = [x === y, x !== y, x < y, x <= y, x > y, x >= y][positions.indexOf(node.op)]
      links = node.type === 'endPass' ? (take ? links : []) : [links[take ? 0 : 1]]
    } else if (node.type === 'switch') {
      const index = switchIndex(node.cases, x)
      links = [links.at(index)]
    }
    for (const [pin, , to] of links) queue.push([to, [...path, id + ':' + pin]])
  }
  return []
}
export function validateGraph(a, samples) {
  const ids = new Map(a.nodes.map((n) => [n.id, n]))
  const vars = new Map(a.variables.map((v) => [v.id, v]))
  check(ids.size === a.nodes.length && vars.size === a.variables.length, 'Duplicate node or variable ID')
  check(ids.has(a.start) && ids.get(a.start).type !== 'input', 'Mark a start node')
  check(a.nodes.length <= 512 && a.variables.length <= 128, 'Too many nodes or variables')
  definitions(a.variables)
  named(a.nodes.filter((n) => n.type === 'loop'))
  const usedCounts = new Set()
  for (const n of a.nodes) {
    check(opcodes.includes(n.type), 'Unsupported node')
    for (const [, label, to] of outputs(n))
      check(
        ids.has(to) && ids.get(to).type !== 'input',
        'Connect ' + (n.type === 'endPass' ? 'End pass' : n.type) + ' / ' + label,
      )
    const variable = vars.get(n.input)
    if (n.type === 'arithmetic') {
      check(numeric(variable), 'Select a numeric target for Arithmetic')
      if (n.rhs) check(numeric(vars.get(n.rhs)), 'Choose a numeric operand for Arithmetic')
      else {
        check(numberOK(n.value), 'Enter a finite number for Arithmetic')
        check(n.op !== '/' || Math.fround(n.value) !== 0, 'Arithmetic cannot divide by zero')
      }
    }
    if (n.type === 'set' || n.type === 'input') {
      check(variable, 'Select a variable for ' + n.type)
      if (n.type === 'set') check(accepts(variable, n.value), 'Invalid Set value for ' + variable.name)
    }
    if (n.type === 'play') check(byId(samples, n.sample), 'Select a bank sample for Play')
    if (n.type === 'loop') {
      const it = n.iterations
      if (it?.variable) {
        const v = vars.get(it.variable)
        check(
          ['number', 'integer'].includes(v?.type) && countOK(v.default),
          'Select a whole number variable for ' + n.name,
        )
        usedCounts.add(v.id)
      } else check(countOK(it) || it?.infinite === true, 'Invalid loop count')
      if (n.exitIf) check(vars.get(n.exitIf)?.type === 'bool', 'Select an exit Boolean')
    }
    if (n.type === 'endPass') check(ids.get(n.loop)?.type === 'loop', 'Choose a parent loop')
    if (hasCondition(n) || n.type === 'switch') {
      check(variable, 'Select an input for ' + n.type)
      const valid = (x) => (variable.type === 'bool' ? typeof x === 'boolean' : numberOK(x))
      if (hasCondition(n)) {
        check(
          variable.type !== 'enum' &&
            positions.includes(n.op) &&
            (numeric(variable) || ['==', '!='].includes(n.op)),
          'Invalid comparison',
        )
        check(
          n.rhs
            ? vars.get(n.rhs)?.type === variable.type
            : valid(n.value) &&
                (variable.type !== 'integer' || (Number.isInteger(n.value) && Math.abs(n.value) <= 16777215)),
          'Invalid comparison value',
        )
      } else {
        check(
          variable.type !== 'float' &&
            n.cases.length <= 128 &&
            n.cases.every((c) => accepts(variable, c.value)) &&
            new Set(n.cases.map((c) => (variable.type === 'enum' ? c.value : Math.fround(c.value)))).size ===
              n.cases.length,
          'Invalid or duplicate Switch cases',
        )
      }
    }
  }
  for (const n of a.nodes) {
    if (n.type === 'set' && usedCounts.has(n.input)) check(countOK(n.value), 'Set needs a valid loop count')
    if (n.type === 'switch' && usedCounts.has(n.input) && vars.get(n.input).type === 'integer')
      check(
        n.cases.every((c) => countOK(c.value)),
        'A loop counter needs nonnegative cases',
      )
  }
  // Return blocks represent structured back edges. Other cycles must go
  // through Play. Track the loop stack at every join, including nested loops.
  const seen = new Map(),
    silent = new Set(),
    done = new Set()
  function walk(id, stack) {
    const n = ids.get(id),
      key = JSON.stringify(stack)
    if (seen.has(id)) {
      check(seen.get(id) === key, 'Branches cross loop boundaries')
      return
    }
    seen.set(id, key)
    if (n.type === 'endPass') {
      check(stack.at(-1) === n.loop, 'End pass must return to the innermost loop')
      // A taken Break leaves just this loop. In a nested loop its
      // destination still belongs to the enclosing pass.
      if (hasBreak(n)) walk(n.breakTo, stack.slice(0, -1))
      return
    }
    if (n.type === 'end') check(!stack.length, 'End is inside a loop. Use End pass with Break to reach End.')
    for (const [pin, , to] of outputs(n)) walk(to, pin === 'body' ? [...stack, id] : stack)
  }
  function silentCycle(id) {
    if (done.has(id)) return
    check(!silent.has(id), 'A route can repeat without playing audio')
    silent.add(id)
    const n = ids.get(id)
    if (n.type !== 'play') {
      if (n.type === 'endPass' && n.breakMode !== 'Always') silentCycle(n.loop)
      for (const [, , to] of outputs(n)) silentCycle(to)
    }
    silent.delete(id)
    done.add(id)
  }
  walk(a.start, [])
  for (const n of a.nodes) silentCycle(n.id)
  checkMusic(a, samples)
  return { usedCounts, unreachable: a.nodes.filter((n) => n.type !== 'input' && !seen.has(n.id)) }
}
function named(items) {
  const names = new Set()
  for (const { name } of items) {
    check(
      typeof name === 'string' && name.trim() && name.length <= 63 && !name.includes('\0'),
      'Names must contain 1–63 characters',
    )
    check(!names.has(name), 'Duplicate name: ' + name)
    names.add(name)
  }
}
// A draft may have unconnected outputs or unfinished names. Only accept shapes
// the editor can display safely. Full validation runs on export and preview.
export function checkDraft(p) {
  const list = (items, max) =>
    Array.isArray(items) &&
    items.length <= max &&
    items.every((x) => typeof x?.id === 'string' && x.id) &&
    new Set(items.map((x) => x.id)).size === items.length
  const name = (x) => typeof x.name === 'string'
  check(
    [1, 2].includes(p?.version) &&
      typeof p.source === 'string' &&
      list(p.samples, 4096) &&
      list(p.arrangements, 128),
    'Invalid Echo project',
  )
  if (p.sources != null)
    check(
      Array.isArray(p.sources) &&
        p.sources.length <= 32 &&
        p.sources.every((s) => typeof s?.name === 'string' && typeof s.sha256 === 'string'),
      'Invalid source list',
    )
  for (const s of p.samples)
    check(
      name(s) &&
        ['range', 'loop'].includes(s.kind) &&
        Number.isInteger(s.start) &&
        Number.isInteger(s.end) &&
        s.start >= 0 &&
        s.end <= p.frames &&
        s.start < s.end,
      'Invalid sample',
    )
  for (const a of p.arrangements) {
    check(name(a) && list(a.nodes, 512) && list(a.variables, 128), 'Invalid arrangement')
    definitions(a.variables)
    if (a.grid != null)
      check(
        ['bpm', 'beats', 'origin'].every((key) => Number.isFinite(a.grid[key])),
        'Invalid tempo grid',
      )
    for (const n of a.nodes) {
      if (n.music)
        check(
          n.type === 'play' &&
            Array.isArray(n.music.cues) &&
            n.music.cues.length <= 128 &&
            n.music.cues.every(
              (c) => typeof c?.name === 'string' && typeof c.id === 'string' && Number.isFinite(c.frame),
            ) &&
            ['entry', 'loopStart', 'fade'].every((key) => Number.isFinite(n.music[key])) &&
            (n.music.loopEnd == null || Number.isFinite(n.music.loopEnd)) &&
            typeof n.music.timing === 'string' &&
            (n.music.group == null || typeof n.music.group === 'string'),
          'Invalid adaptive Play settings',
        )
      check(opcodes.includes(n.type) && Number.isFinite(n.x) && Number.isFinite(n.y), 'Invalid graph node')
      if (n.type === 'endPass')
        check(
          (n.breakMode == null || hasBreak(n)) &&
            (n.breakTo == null || typeof n.breakTo === 'string') &&
            (n.breakMode !== 'If' ||
              (positions.includes(n.op) &&
                (n.rhs == null || typeof n.rhs === 'string') &&
                (typeof n.value === 'boolean' || numberOK(n.value)))),
          'Invalid End pass break condition',
        )
      if (n.type === 'arithmetic')
        check(
          arithmeticOps.includes(n.op) &&
            (n.rhs == null || typeof n.rhs === 'string') &&
            (n.value == null || numberOK(n.value)),
          'Invalid Arithmetic operator or operand',
        )
      if (n.type === 'switch')
        check(
          Array.isArray(n.cases) &&
            n.cases.length <= 128 &&
            n.cases.every(
              (c) => typeof c?.value === 'boolean' || typeof c?.value === 'string' || numberOK(c?.value),
            ),
          'Invalid cases',
        )
      if (n.type === 'loop')
        check(
          name(n) &&
            (countOK(n.iterations) ||
              n.iterations?.infinite === true ||
              typeof n.iterations?.variable === 'string'),
          'Invalid loop',
        )
    }
  }
}
export function validate(p) {
  checkDraft(p)
  check(
    [1, 2].includes(p.version) &&
      Number.isInteger(p.frames) &&
      p.frames > 0 &&
      Number.isInteger(p.sampleRate) &&
      p.sampleRate >= 5000 &&
      p.sampleRate <= 48000,
    'Unsupported project or sample rate',
  )
  check(
    p.samples.length > 0 && p.samples.length <= 4096 && p.arrangements.length <= 128,
    'Invalid number of samples or arrangements',
  )
  check(new Set(p.samples.map((x) => x.id)).size === p.samples.length, 'Duplicate sample ID')
  named(p.samples.map((s) => ({ name: s.kind === 'loop' ? sampleName(s) : s.name })))
  named(p.arrangements)
  for (const s of p.samples) {
    check(
      ['loop', 'range'].includes(s.kind) &&
        Number.isInteger(s.start) &&
        Number.isInteger(s.end) &&
        s.start >= 0 &&
        s.start < s.end &&
        s.end <= p.frames,
      'Invalid bounds for ' + s.name,
    )
    if (s.loopId) {
      const l = byId(p.samples, s.loopId)
      check(l?.kind === 'loop' && l.start >= s.start && l.end <= s.end, 'Loop must lie inside ' + s.name)
    }
  }
  return p.arrangements.map((a) => validateGraph(a, p.samples))
}
export function markersFromJSON(text, audio) {
  const data = JSON.parse(text)
  check(data.version === 1 && Array.isArray(data.loops), 'Unsupported marker file')
  if (data.sampleRate != null)
    check(
      data.sampleRate === audio.rate && data.sampleCount === audio.frames,
      'Marker file does not match the audio',
    )
  const markers = data.loops.map((m) => ({
    name: m.name,
    start: m.startSample ?? Math.round(m.startSeconds * audio.rate),
    end: m.endSample ?? Math.round(m.endSeconds * audio.rate),
  }))
  for (const m of markers)
    check(
      Number.isInteger(m.start) &&
        Number.isInteger(m.end) &&
        m.start >= 0 &&
        m.end <= audio.frames &&
        m.start < m.end,
      'Invalid loop position',
    )
  named(markers)
  if (data.defaultLoop)
    check(
      markers.some((m) => m.name === data.defaultLoop),
      'Unknown default loop',
    )
  return [markers, data.defaultLoop]
}
