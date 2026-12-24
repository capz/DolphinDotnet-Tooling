// The SDK stores numeric operands in single precision. Restrict integers to
// the contiguous exact range and lower option IDs only at the bank boundary.
export const numeric = (v) => ['integer', 'float', 'number'].includes(v?.type)
export const types = { bool: 'Boolean', integer: 'Integer', float: 'Float', enum: 'Enum', number: 'Number' }
export const timings = ['Immediate', 'Next beat', 'Next bar', 'Custom cue']
export const inputKind = (v) => ({ bool: 0, number: 1, integer: 3, enum: 5, float: 6 })[v.type]
export const operand = (v, value) =>
  v.type === 'enum' ? v.options.findIndex((o) => o.id === value) : Math.fround(value)
export const display = (v, value) =>
  v?.type === 'enum' ? (v.options.find((o) => o.id === value)?.name ?? 'Missing option') : String(value)

function requireThat(ok, message) {
  if (!ok) throw Error(message)
}
const key = (s) => typeof s === 'string' && !!s.trim() && s.length <= 63 && !s.includes('\0')
const frame = (x) => Number.isInteger(x) && x >= 0 && x <= 0x7fffffff
const number = (v, x) =>
  Number.isFinite(x) &&
  Number.isFinite(Math.fround(x)) &&
  (v.type !== 'integer' || (Number.isInteger(x) && Math.abs(x) <= 16777215))

export function accepts(v, x) {
  if (v.type === 'bool') return typeof x === 'boolean'
  if (v.type === 'enum') return v.options.some((o) => o.id === x)
  return numeric(v) && number(v, x) && x >= (v.min ?? -Infinity) && x <= (v.max ?? Infinity)
}

function validateList(items, label) {
  requireThat(
    Array.isArray(items) &&
      items.length <= 128 &&
      items.every((o) => key(o?.id) && key(o.name)) &&
      new Set(items.map((o) => o.id)).size === items.length &&
      new Set(items.map((o) => o.name.trim())).size === items.length,
    label + ' need unique IDs and names of 1–63 characters',
  )
}
export function definitions(variables) {
  validateList(variables, 'Variables')
  for (const v of variables) {
    requireThat(v.type === 'enum' || v.options == null, 'Only enums have options')
    requireThat(numeric(v) || (v.min == null && v.max == null), 'Only numbers have ranges')
    if (v.type === 'enum') {
      validateList(v.options, 'Enum options')
      requireThat(v.options.length, 'Add at least one enum option')
    } else if (numeric(v)) {
      requireThat(
        (v.min == null || number(v, v.min)) &&
          (v.max == null || number(v, v.max)) &&
          (v.min == null || v.max == null || v.min <= v.max),
        'Check the range for ' + v.name,
      )
    }
    requireThat(!v.description || key(v.description), 'Use up to 63 characters for the description')
    requireThat(accepts(v, v.default), 'Check the type and range of the default for ' + v.name)
  }
}

export function uses(flow, id) {
  return flow.nodes.filter((n) => [n.input, n.rhs, n.iterations?.variable, n.exitIf].includes(id))
}

export function changeDefinition(flow, id, replacement) {
  const prior = flow.variables.find((v) => v.id === id)
  const refs = uses(flow, id)
  if (replacement) requireThat(replacement.id === id, 'Keep the original variable ID')
  if (prior && refs.length) {
    const affected = refs.map((n) => flow.nodes.indexOf(n) + 1 + ' · ' + n.type).join(', ')
    requireThat(replacement?.type === prior.type, 'Disconnect these blocks first: ' + affected)
    for (const n of refs) {
      if (n.iterations?.variable === id)
        requireThat(
          frame(replacement.default) && replacement.default <= 16777215,
          'Invalid loop count for ' + n.name,
        )
      if (n.input === id && n.type === 'set')
        requireThat(accepts(replacement, n.value), 'Update Set first: ' + affected)
      if (n.input === id && n.type === 'switch')
        requireThat(
          n.cases.every((c) => accepts(replacement, c.value)),
          'Update Switch cases first: ' + affected,
        )
    }
  }
  const vars = flow.variables.filter((v) => v.id !== id)
  if (replacement) vars.splice(prior ? flow.variables.indexOf(prior) : vars.length, 0, replacement)
  definitions(vars)
  flow.variables = vars
}

export function checkMusic(a, samples) {
  const groups = new Map(),
    nodes = new Map(a.nodes.map((n) => [n.id, n]))
  if (a.grid) {
    const { bpm, beats, origin } = a.grid
    requireThat(
      Number.isFinite(bpm) &&
        bpm >= 1 &&
        bpm <= 999 &&
        Math.round(bpm * 1000) / 1000 === bpm &&
        frame(beats) &&
        beats >= 1 &&
        beats <= 32 &&
        frame(origin),
      'Set BPM (1–999, up to three decimals), beats per bar (1–32) and grid origin in frames',
    )
  }
  for (const n of a.nodes) {
    const m = n.music
    if (!m) continue
    const s = samples.find((x) => x.id === n.sample)
    requireThat(n.type === 'play' && s, 'Choose a sample for adaptive playback')
    const length = s.end - s.start - m.entry
    const start = m.loopStart,
      end = m.loopEnd ?? length
    requireThat(
      frame(m.entry) && frame(start) && frame(end) && start < end && end <= length,
      'Check entry and loop frames for ' + s.name,
    )
    requireThat(frame(m.fade) && m.fade <= end - start, 'Fade exceeds loop duration for ' + s.name)
    requireThat(timings.includes(m.timing), 'Choose a transition timing')
    if (['Next beat', 'Next bar'].includes(m.timing)) requireThat(a.grid, 'Set the arrangement tempo grid')
    validateList(m.cues, 'Cues')
    requireThat(
      m.cues.every((c) => frame(c.frame) && c.frame < end),
      'Cue outside ' + s.name,
    )
    if (m.timing === 'Custom cue')
      requireThat(
        m.cues.some((c) => c.id === m.cue && c.frame >= start),
        'Select a cue inside the repeating region',
      )
    if (s.loopId && !m.override) {
      const inner = samples.find((x) => x.id === s.loopId)
      requireThat(
        inner?.start === s.start + m.entry + start && inner?.end === s.start + m.entry + end,
        'Match the linked loop or explicitly override it for ' + s.name,
      )
    }
    if (m.group != null) {
      requireThat(key(m.group), 'Name the synchronization group')
      const g = groups.get(m.group) || { start, end, samples: new Set() }
      requireThat(start === g.start && end === g.end, 'Align the loop start and end for ' + m.group)
      g.samples.add(s.id)
      groups.set(m.group, g)
    }
    // Adaptive decisions are pure. A normal Play can serve as a one-shot
    // bridge and continue through the existing serial graph at its end.
    const seen = new Set()
    function target(id) {
      if (seen.has(id)) return
      seen.add(id)
      const t = nodes.get(id)
      if (t?.type === 'if') {
        target(t.yes)
        target(t.no)
      } else if (t?.type === 'set' || t?.type === 'arithmetic') target(t.next)
      else if (t?.type === 'switch') {
        t.cases.forEach((c) => target(c.next))
        target(t.default)
      } else {
        requireThat(t?.type === 'play' || t?.type === 'end', 'Route adaptive decisions to Play or End')
        if (t.type === 'play') {
          const clip = samples.find((x) => x.id === t.sample)
          requireThat(
            clip && m.fade <= (t.music?.loopEnd ?? clip.end - clip.start - (t.music?.entry || 0)),
            'Fade exceeds destination duration',
          )
        }
      }
    }
    target(n.next)
  }
  for (const [name, g] of groups) requireThat(g.samples.size >= 2, 'Add a second aligned sample to ' + name)
}
