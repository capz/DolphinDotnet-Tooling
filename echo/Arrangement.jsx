import React, { useRef, useState, useLayoutEffect } from 'react'
import {
  Play,
  Flag,
  Repeat,
  Equalizer,
  ArrowUDownLeft,
  TreeStructure,
  GitBranch,
  Stop,
  Plus,
  Trash,
  ArrowSquareOut,
  Waveform,
  ClockCounterClockwise,
  ArrowCounterClockwise,
  SlidersHorizontal,
  PencilSimpleLine,
  MathOperations,
  Copy,
  CaretRight,
  X,
} from '@phosphor-icons/react'
import {
  outputs,
  hasBreak,
  hasCondition,
  connect,
  byId,
  positions,
  uid,
  sampleName,
  unique,
  countOK,
  numberOK,
  switchIndex,
  unusedCase,
} from './model.js'
import {
  Button,
  Field,
  Pick,
  Toggle,
  NumberBox,
  LiveNumber,
  LiveToggle,
  Wave,
  Zoom,
  clamp,
  drag,
  Seg,
} from './Controls.jsx'
import { Arithmetic } from './Arithmetic.jsx'
import { Grid, Music } from './Music.jsx'
import { VariableTray, VariableEditor, Value } from './Variables.jsx'
import { accepts, changeDefinition, display, numeric, types as variableTypes } from './adaptive.js'
import { size, outputY } from './graph.js'

const types = {
  play: ['Play', Play],
  set: ['Set variable', PencilSimpleLine],
  arithmetic: ['Arithmetic', MathOperations],
  input: ['Variable', SlidersHorizontal],
  loop: ['Loop', Repeat],
  if: ['If', GitBranch],
  switch: ['Switch', TreeStructure],
  endPass: ['End pass', ArrowUDownLeft],
  end: ['End', Stop],
}
const ids = (items) => items.map((x) => [x.id, x.name])
const names = (items) => items.map((x) => [x.id, sampleName(x)])

function ports(n) {
  if (n.type === 'loop')
    return [
      ['count', n.iterations?.variable, 62],
      ['exit', n.exitIf, n.iterations?.variable != null ? 109 : 83],
    ]
  if (hasCondition(n) || n.type === 'arithmetic')
    return [
      ['input', n.input, 64],
      ['rhs', n.rhs, n.type === 'endPass' ? 103 : 109],
    ]
  if (n.type === 'switch' || n.type === 'set') return [['input', n.input, 64]]
  return []
}
function binding(n, v) {
  const input = v?.id
  if (n.type === 'arithmetic') return { input }
  if (n.type === 'set') return { input, value: v?.default }
  if (n.type === 'if' || n.type === 'endPass')
    return { input, value: v?.type === 'bool' ? true : 0, rhs: '', op: '==' }
  return { input, cases: v?.type === 'enum' ? v.options.map((o) => ({ value: o.id, next: null })) : [] }
}
function canBind(n, v) {
  if (n.type === 'arithmetic') return numeric(v)
  if (n.type === 'switch') return v.type !== 'float'
  if (n.type === 'if' || n.type === 'endPass') return v.type !== 'enum'
  return true
}
function availableCase(node, v) {
  if (v.type === 'enum') return v.options.find((o) => !node.cases.some((c) => c.value === o.id))?.id
  if (v.type === 'integer') {
    const used = new Set(node.cases.map((c) => c.value))
    let i = v.min ?? Math.min(0, v.max ?? 0)
    while (used.has(i)) i++
    if (accepts(v, i)) return i
    if (v.min == null) {
      i = (v.max ?? 0) - 1
      while (used.has(i)) i--
      if (accepts(v, i)) return i
    }
    return undefined
  }
  return unusedCase(node.cases, v.type)
}

function nodeName(p, node) {
  if (!node) return 'Connect…'
  const sample = byId(p.samples, node.sample)
  return node.name || (sample ? sampleName(sample) : types[node.type][0])
}

function BlockInput({ m, id }) {
  const variable = byId(m.flow.variables, id)
  if (!variable) return <div className="live-row">Choose input</div>
  const { name, type } = variable
  const props = { name, value: m.values.get(id), onChange: (value) => m.setLive(id, value) }
  return (
    <div className="live-row">
      <span title={name}>{name}</span>
      {type === 'enum' ? (
        <div className="enum-inline" onPointerDown={(e) => e.stopPropagation()}>
          <Pick label={name} options={ids(variable.options)} value={props.value} onChange={props.onChange} />
        </div>
      ) : type === 'bool' ? (
        <LiveToggle key={id} {...props} />
      ) : (
        <LiveNumber key={id} {...props} count={m.countIds.has(id)} validate={(x) => accepts(variable, x)} />
      )}
    </div>
  )
}

function loopLimit(node, values) {
  const it = node.iterations
  if (it?.variable != null) return values.get(it.variable)
  return it?.infinite ? -1 : it
}

function LoopInfo({ m, node, done }) {
  const it = node.iterations
  const live = m.preview?.loop === node.id ? m.preview : null
  const limit = loopLimit(node, m.values)
  let text
  if (done) text = 'Complete'
  else if (live && (m.values.get(node.exitIf) || (limit >= 0 && limit <= live.completed + 1)))
    text = 'Final pass'
  else if (limit == null) text = 'Choose count'
  else if (limit < 0) text = 'Infinite'
  else if (live) {
    const remaining = limit - live.completed
    text = remaining + (remaining > 9999 ? ' left' : ' passes left')
  } else text = limit + (limit === 1 ? ' pass' : ' passes')
  return (
    <>
      {it?.variable != null && <BlockInput m={m} id={it.variable} />}
      {node.exitIf && <BlockInput m={m} id={node.exitIf} />}
      <div className="loopdata">
        <span>{text}</span>
        {done ? (
          <progress value={1} max={1} />
        ) : (
          live && limit > 0 && <progress value={live.completed + 1} max={limit} />
        )}
      </div>
    </>
  )
}

function CaseChoice({ m, node, label, destination, selected, value }) {
  const invalidCount = m.countIds.has(node.input) && !countOK(value)
  const disabled = value === undefined || invalidCount
  const title = invalidCount
    ? 'A loop count must be a whole number from 0 to 16777215'
    : disabled
      ? 'No unused value for this branch'
      : label + ' · ' + destination
  return (
    <label className="case-choice" title={title} onPointerDown={(e) => e.stopPropagation()}>
      <input
        type="radio"
        name={'branch-' + node.id}
        checked={selected}
        disabled={disabled}
        onChange={() => m.setLive(node.input, value)}
      />
      <span>{label}</span>
      <small>{destination}</small>
    </label>
  )
}

function Properties({ m }) {
  const { n, flow: a, p, editFlow, chooseN } = m
  if (!a) return <section>Use + to add an arrangement.</section>
  if (!n)
    return (
      <section>
        <h3>Arrangement</h3>
        <Field
          label="Arrangement name"
          value={a.name}
          onChange={(name) => editFlow((g) => (g.name = name))}
        />
        <Grid m={m} />
        <small>
          Drag a bank sample onto the canvas. Drag an output to a node or choose a destination in the
          inspector.
        </small>
        <button
          className="textbtn"
          onClick={() =>
            m.copy('using var music = bank.CreateArrangement(' + JSON.stringify(a.name) + ');\nmusic.Play();')
          }
        >
          <Copy />
          Copy C# playback code
        </button>
        <button onClick={m.removeFlow}>
          <Trash />
          Delete arrangement
        </button>
      </section>
    )
  const [title, Icon] = types[n.type]
  const update = (props) => editFlow((g) => Object.assign(byId(g.nodes, n.id), props))
  const sample = byId(p.samples, n.sample),
    variable = byId(a.variables, n.input)
  const loops = a.nodes.filter((x) => x.type === 'loop'),
    booleans = a.variables.filter((v) => v.type === 'bool'),
    numbers = a.variables.filter((v) => ['integer', 'number'].includes(v.type))
  const it = n.iterations
  const nodeOptions = a.nodes.flatMap((x, i) =>
    x.type === 'input' ? [] : [[x.id, i + 1 + ' · ' + nodeName(p, x)]],
  )
  const target = ([pin, label, to]) => (
    <div key={pin} className="row output">
      <label>{n.music ? 'Decision' : label}</label>
      <Pick
        label={(n.music ? 'Decision' : label) + ' destination'}
        empty="Connect…"
        value={to}
        options={nodeOptions}
        onChange={(v) => editFlow((g) => connect(byId(g.nodes, n.id), pin, v || null))}
      />
    </div>
  )
  function wrap() {
    const loop = {
      type: 'loop',
      name: unique('Loop', loops),
      iterations: 2,
      x: n.x,
      y: n.y,
      id: uid(),
      body: n.id,
      done: n.next,
    }
    const back = { type: 'endPass', x: n.x + 445, y: n.y, loop: loop.id, id: uid() }
    editFlow((g) => {
      for (const other of g.nodes) {
        if (other.x > n.x) other.x += 445
        for (const [pin, , id] of outputs(other)) if (id === n.id) connect(other, pin, loop.id)
      }
      if (g.start === n.id) g.start = loop.id
      Object.assign(byId(g.nodes, n.id), { next: back.id, x: n.x + 240 })
      g.nodes.push(loop, back)
    })
    m.views.refit = true
    chooseN(loop.id)
  }
  return (
    <>
      <div className="sidehead">
        <Icon className="accent" />
        {title}
        <Button tip="Delete node" onClick={m.removeNode}>
          <Trash />
        </Button>
      </div>
      <section>
        {n.type === 'input' && (
          <>
            <label>Variable</label>
            <strong>{variable?.name || 'Missing variable'}</strong>
            {variable && (
              <>
                <small>
                  {variableTypes[variable.type]} · Drag the blue square to an input on another block.
                </small>
                <Value
                  live
                  v={variable}
                  label={'Preview ' + variable.name}
                  value={m.values.get(variable.id)}
                  onChange={(x) => m.setLive(variable.id, x)}
                />
              </>
            )}
          </>
        )}
        {n.type === 'arithmetic' && <Arithmetic node={n} variables={a.variables} update={update} />}
        {n.type === 'set' && (
          <>
            <label>Variable</label>
            <Pick
              label="Set variable target"
              value={n.input}
              empty="Choose variable"
              options={ids(a.variables)}
              onChange={(id) => update(binding(n, byId(a.variables, id)))}
            />
            {variable && (
              <>
                <label>Value</label>
                <Value
                  v={variable}
                  label="Set value"
                  value={n.value}
                  onChange={(value) => update({ value })}
                />
              </>
            )}
          </>
        )}
        {n.type === 'play' && (
          <>
            <label>Bank sample</label>
            <Pick
              label="Bank sample"
              value={n.sample}
              options={names(p.samples)}
              empty="Select sample"
              onChange={(sample) => update({ sample })}
            />
            {sample && (
              <>
                <Music m={m} sample={sample} update={update} />
                <div className="mini">
                  <Wave audio={m.audio} from={sample.start} to={sample.end} tick={2} />
                </div>
                <button
                  className="textbtn"
                  onClick={() => {
                    m.chooseS(sample.id)
                    m.changeTab(0)
                  }}
                >
                  <ArrowSquareOut />
                  Edit in Samples
                </button>
                <div className="row">
                  <button className="boxed" onClick={() => m.audition(sample)}>
                    <Play />
                    Audition
                  </button>
                  <button className="boxed" onClick={wrap}>
                    <Repeat />
                    Wrap in Loop
                  </button>
                </div>
              </>
            )}
          </>
        )}
        {n.type === 'loop' && (
          <>
            <label>Name</label>
            <Field label="Loop name" value={n.name} onChange={(name) => update({ name })} />
            <label>Iterations</label>
            <Seg
              options={['Count', 'Variable', 'Infinite']}
              value={it?.infinite ? 'Infinite' : it?.variable != null ? 'Variable' : 'Count'}
              onChange={(mode) =>
                update({
                  iterations:
                    mode === 'Count'
                      ? 2
                      : mode === 'Variable'
                        ? { variable: numbers[0]?.id || '' }
                        : { infinite: true },
                })
              }
            />
            {typeof it === 'number' && (
              <NumberBox
                label="Iterations"
                value={it}
                onChange={(x) =>
                  countOK(x) ? update({ iterations: x }) : m.toast('Use a nonnegative whole count')
                }
              />
            )}
            {it?.variable != null && (
              <Pick
                label="Count variable"
                value={it.variable}
                options={ids(numbers)}
                empty="Choose a number"
                onChange={(variable) => update({ iterations: { variable } })}
              />
            )}
            <label>Exit after pass if</label>
            <Pick
              label="Exit variable"
              empty="Never"
              value={n.exitIf}
              options={ids(booleans)}
              onChange={(exitIf) => update({ exitIf })}
            />
          </>
        )}
        {n.type === 'endPass' && (
          <>
            <label>Return to</label>
            <Pick
              label="Return to loop"
              value={n.loop}
              empty="Choose loop"
              options={ids(loops)}
              onChange={(loop) => update({ loop })}
            />
            <label>Break</label>
            <Seg
              value={n.breakMode ?? 'Off'}
              options={['Off', 'If', 'Always']}
              onChange={(mode) => {
                if (mode === (n.breakMode ?? 'Off')) return
                const condition =
                  mode === 'If'
                    ? binding(
                        n,
                        a.variables.find((v) => canBind(n, v)),
                      )
                    : { input: undefined, op: undefined, value: undefined, rhs: undefined }
                update({
                  ...condition,
                  breakMode: mode === 'Off' ? undefined : mode,
                  breakTo: mode === 'Off' ? undefined : n.breakTo,
                })
              }}
            />
          </>
        )}
        {(hasCondition(n) || n.type === 'switch') && (
          <>
            <label>Input</label>
            <Pick
              label="Input"
              value={n.input}
              empty="Select variable"
              options={ids(a.variables.filter((v) => canBind(n, v)))}
              onChange={(input) => {
                if (
                  n.type === 'switch' &&
                  n.cases.some((c) => c.next) &&
                  !confirm('Replace the Switch cases and their connections?')
                )
                  return
                update(binding(n, byId(a.variables, input)))
              }}
            />
            {hasCondition(n) && variable && (
              <>
                <label>Condition</label>
                <Pick
                  label="Condition"
                  options={
                    variable.type === 'bool'
                      ? [
                          ['==', 'Equals'],
                          ['!=', 'Does not equal'],
                        ]
                      : positions
                  }
                  value={n.op}
                  onChange={(op) => update({ op })}
                />
                <Pick
                  label="Compare with"
                  empty="Literal value"
                  options={ids(a.variables.filter((v) => v.type === variable.type))}
                  value={n.rhs}
                  onChange={(rhs) => update({ rhs })}
                />
                {!n.rhs &&
                  (variable.type === 'bool' ? (
                    <Pick
                      label="Expected value"
                      value={String(n.value)}
                      options={['true', 'false']}
                      onChange={(v) => update({ value: v === 'true' })}
                    />
                  ) : (
                    <Field
                      label="Compare value"
                      type="number"
                      value={n.value}
                      onChange={(value) => update({ value })}
                    />
                  ))}
              </>
            )}
            {n.type === 'switch' && variable && (
              <>
                <label>Case and output</label>
                {n.cases.map((c, i) => {
                  const change = (props) =>
                    editFlow((g) => Object.assign(byId(g.nodes, n.id).cases[i], props))
                  return (
                    <div className="row case" key={i}>
                      {variable.type === 'enum' ? (
                        <Pick
                          label={'Case ' + i}
                          value={c.value}
                          empty="Select option"
                          options={ids(variable.options)}
                          onChange={(value) => change({ value })}
                        />
                      ) : variable.type === 'bool' ? (
                        <Toggle label={'Case ' + i} value={c.value} onChange={(value) => change({ value })} />
                      ) : (
                        <Field
                          label={'Case ' + i}
                          type="number"
                          value={c.value}
                          onChange={(value) => change({ value })}
                        />
                      )}
                      <Pick
                        label={'Output ' + i}
                        value={c.next}
                        empty="Connect…"
                        options={nodeOptions}
                        onChange={(next) => change({ next })}
                      />
                      <Button
                        tip="Remove case"
                        onClick={() => update({ cases: n.cases.filter((_, k) => k !== i) })}
                      >
                        <X />
                      </Button>
                    </div>
                  )
                })}
                <button
                  className="textbtn"
                  disabled={availableCase(n, variable) === undefined || n.cases.length >= 128}
                  onClick={() =>
                    update({
                      cases: [
                        ...n.cases,
                        {
                          value: availableCase(n, variable),
                          next: null,
                        },
                      ],
                    })
                  }
                >
                  <Plus />
                  Add case
                </button>
              </>
            )}
          </>
        )}
        {outputs(n)
          .filter(([k]) => typeof k === 'string')
          .map(target)}
        {n.type === 'endPass' && n.breakMode === 'If' && <small>If false, finish the pass normally.</small>}
        {a.start !== n.id && !['input', 'endPass'].includes(n.type) && (
          <button className="textbtn" onClick={() => editFlow((g) => (g.start = n.id))}>
            <Flag />
            Set as start
          </button>
        )}
      </section>
    </>
  )
}
export function Arrangement({ m }) {
  const { flow: a, p, n, editFlow, preview: live, chooseN, audio } = m
  const [selected, select] = useState(null)
  const chosen = a && byId(a.variables, selected)
  const sourceInput = useRef()
  function remove(v) {
    try {
      m.editFlow((g) => changeDefinition(g, v.id, null))
      select(null)
    } catch (e) {
      m.toast(e)
    }
  }
  const ref = useRef(),
    [camera, setCamera] = useState({ x: 0, y: 0, z: 1 }),
    [pending, setPending] = useState(null),
    [menu, setMenu] = useState(null),
    [dragging, setDragging] = useState(null)
  const { x, y, z } = camera
  const nodes = (a?.nodes || []).map((v) => (dragging?.id === v.id ? { ...v, ...dragging } : v))
  function fit() {
    const w = ref.current?.clientWidth,
      h = ref.current?.clientHeight
    if (!nodes.length || !w || !h) return
    const x0 = Math.min(...nodes.map((n) => n.x)),
      y0 = Math.min(...nodes.map((n) => n.y))
    const width = Math.max(...nodes.map((n) => n.x + size(n)[0])) - x0,
      height = Math.max(...nodes.map((n) => n.y + size(n)[1])) - y0
    const adaptive = nodes.some((n) => n.music)
    const zoom = clamp(
      Math.min((w - (adaptive ? 130 : 48)) / width, (h - (adaptive ? 162 : 100)) / height, 1),
      0.1,
      2,
    )
    setCamera({ x: (w - width * zoom) / 2 - x0 * zoom, y: 26 + (h - height * zoom) / 2 - y0 * zoom, z: zoom })
  }
  useLayoutEffect(() => {
    select(null)
    const saved = m.views.graphs.get(a?.id)
    if (saved) setCamera(saved)
    else fit()
    setMenu(null)
    setPending(null)
  }, [a?.id])
  useLayoutEffect(() => {
    if (m.views.refit) {
      m.views.refit = false
      fit()
    }
    if (a) m.views.graphs.set(a.id, camera)
  }, [camera, a])
  function zoom(factor, px = ref.current.clientWidth / 2, py = ref.current.clientHeight / 2) {
    const nz = clamp(z * factor, 0.1, 3)
    setCamera({ z: nz, x: px - ((px - x) * nz) / z, y: py - ((py - y) * nz) / z })
  }
  function point(e) {
    const r = ref.current.getBoundingClientRect()
    return { x: (e.clientX - r.left - x) / z, y: (e.clientY - r.top - y) / z }
  }
  function add(type, at, sample) {
    select(null)
    if (type === 'input') {
      const existing = nodes.find((n) => n.type === 'input' && n.input === sample)
      if (existing) {
        chooseN(existing.id)
        return
      }
    }
    const id = uid(),
      node = { type, id, x: at.x, y: at.y }
    if (type === 'input') node.input = sample
    if (type === 'arithmetic')
      Object.assign(node, { input: a.variables.find(numeric)?.id, op: '+', value: 1 })
    if (type === 'set') Object.assign(node, binding(node, a.variables[0]))
    if (type === 'play') node.sample = sample || p.samples[0]?.id
    if (type === 'loop') Object.assign(node, { name: unique('Loop', nodes), iterations: 2 })
    if (type === 'endPass') node.loop = nodes.find((x) => x.type === 'loop')?.id
    if (type === 'if')
      Object.assign(node, { input: a.variables.find((v) => v.type === 'bool')?.id, op: '==', value: true })
    if (type === 'switch') {
      const v =
        a.variables.find((x) => x.type === 'enum') ||
        a.variables.find((x) => ['number', 'integer'].includes(x.type))
      Object.assign(node, binding(node, v))
      if (v && v.type !== 'enum') node.cases.push({ value: v.default, next: null })
    }
    // Keep blocks created from the toolbar individually selectable.
    while (nodes.some((n) => Math.abs(n.x - node.x) < 35 && Math.abs(n.y - node.y) < 35)) node.x += 42
    editFlow((g) => {
      if (!g.start && type !== 'input') g.start = id
      if (pending && !pending.data && type !== 'input') connect(byId(g.nodes, pending.id), pending.pin, id)
      g.nodes.push(node)
    })
    chooseN(id)
    setPending(null)
    setMenu(null)
  }
  function wire(e, node, pin) {
    e.stopPropagation()
    const start = { ...point(e), id: node.id, pin }
    setPending(start)
    drag(
      e,
      (_, __, ev) => setPending({ ...start, ...point(ev) }),
      (ev) => {
        const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-node]')?.dataset.node
        if (target) {
          if (target !== node.id && byId(nodes, target)?.type !== 'input')
            editFlow((g) => connect(byId(g.nodes, node.id), pin, target))
          setPending(null)
        } else setMenu(point(ev))
      },
    )
  }
  function dataWire(e, node) {
    e.stopPropagation()
    const v = byId(a.variables, node.input)
    if (!v) return
    const start = { id: node.id, data: true, ...point(e) }
    setPending(start)
    drag(
      e,
      (_, __, ev) => setPending({ ...start, ...point(ev) }),
      (ev) => {
        setPending(null)
        const el = document.elementFromPoint(ev.clientX, ev.clientY)
        const dest = byId(nodes, el?.closest('[data-node]')?.dataset.node)
        const port =
          el?.closest('[data-port]')?.dataset.port ||
          (dest?.type === 'loop' ? (v.type === 'bool' ? 'exit' : 'count') : 'input')
        const reject = () =>
          m.toast('Connect to a compatible If, Switch, Loop, End pass, Set or Arithmetic input')
        if (!dest || !ports(dest).length || !canBind(dest, v)) return reject()
        let patch
        if (port === 'count') {
          if (!['number', 'integer'].includes(v.type) || !countOK(v.default)) return reject()
          patch = { iterations: { variable: v.id } }
        } else if (port === 'exit') {
          if (v.type !== 'bool') return reject()
          patch = { exitIf: v.id }
        } else if (port === 'rhs') {
          if (dest.type !== 'arithmetic' && byId(a.variables, dest.input)?.type !== v.type) return reject()
          patch = { rhs: v.id }
        } else {
          if (dest.input === v.id) return
          if (
            dest.type === 'switch' &&
            dest.cases.some((c) => c.next) &&
            !confirm('Replace the Switch cases and their connections?')
          )
            return
          patch = binding(dest, v)
        }
        editFlow((g) => Object.assign(byId(g.nodes, dest.id), patch))
        select(null)
        chooseN(dest.id)
      },
    )
  }
  function dataPath(node, x, y, key) {
    const from = node.x + size(node)[0],
      top = node.y + 64,
      d = Math.max(40, Math.abs(x - from) * 0.48)
    return (
      <path
        key={key}
        className="data-wire"
        d={`M${from} ${top} C${from + d} ${top} ${x - d} ${y} ${x} ${y}`}
      />
    )
  }
  function connections(node) {
    if (node.type !== 'input') return null
    return (
      <React.Fragment key={node.id}>
        {nodes.flatMap((dest) =>
          ports(dest).map(([port, id, y]) =>
            id === node.input ? dataPath(node, dest.x, dest.y + y, dest.id + port) : null,
          ),
        )}
        {pending?.id === node.id && pending.data && dataPath(node, pending.x, pending.y, 'pending')}
      </React.Fragment>
    )
  }
  function grab(e, node) {
    select(null)
    e.stopPropagation()
    chooseN(node.id)
    setMenu(null)
    setPending(null)
    const pos = (dx, dy) => ({ x: Math.round(node.x + dx / z), y: Math.round(node.y + dy / z), id: node.id })
    drag(
      e,
      (dx, dy) => setDragging(pos(dx, dy)),
      (ev) => {
        setDragging(null)
        const dx = ev.clientX - e.clientX,
          dy = ev.clientY - e.clientY
        if (Math.abs(dx) + Math.abs(dy) > 2)
          editFlow((g) => Object.assign(byId(g.nodes, node.id), pos(dx, dy)), true)
      },
    )
  }
  function pan(e) {
    select(null)
    setMenu(null)
    setPending(null)
    chooseN(null)
    drag(e, (dx, dy) => setCamera({ x: x + dx, y: y + dy, z }))
  }
  // Color the route actually taken by the VM when a decision was rendered.
  const trace = new Set(live?.route || [])
  const loop = byId(nodes, live?.loop)
  const limit = loop && loopLimit(loop, m.values)
  const top = Math.min(...nodes.map((n) => n.y))
  const bottom = Math.max(...nodes.map((n) => n.y + size(n)[1]))
  function edge(node, [pin, , to], i) {
    const active = pending?.id === node.id && pending?.pin === pin
    const target = active ? pending : byId(nodes, to)
    if (!target) return null
    const ax = node.x + size(node)[0],
      ay = node.y + outputY(node, i),
      bx = target.x,
      by = target.y + (active ? 0 : ports(target).length ? 20 : size(target)[1] / 2)
    // A looping Play usually points back to its decision. Route returns
    // around the score so they don't obscure forward connections and inputs.
    if (!active && node.music && bx < ax) {
      const above = ay < (top + bottom) / 2
      const lane = above ? top - 26 : bottom + 26
      const sign = above ? -1 : 1
      const path = `M${ax} ${ay} q28 0 28 ${sign * 20} V${lane - sign * 18}
        q0 ${sign * 18} -18 ${sign * 18} H${bx - 14} q-18 0 -18 ${-sign * 18}
        V${by + sign * 20} q0 ${-sign * 20} 32 ${-sign * 20}`
      return <path key={node.id + '-return'} d={path} className="return-wire" />
    }
    const dx = Math.max(26, Math.abs(bx - ax) * 0.53)
    return (
      <path
        key={node.id + '-' + pin}
        d={`M${ax} ${ay} C${ax + dx} ${ay} ${bx - dx} ${by} ${bx} ${by}`}
        className={active ? 'drawing' : trace.has(node.id + ':' + pin) ? 'taken' : ''}
      />
    )
  }
  function block(node) {
    const [w, h] = size(node),
      [title, Icon] = types[node.type],
      s = byId(p.samples, node.sample)
    const current = live?.flow === a.id && live.node === node.id
    const variable = byId(a.variables, node.input)
    const isSwitch = node.type === 'switch' && variable
    const index = isSwitch ? switchIndex(node.cases, m.values.get(variable.id)) : -1
    const fallback = isSwitch ? availableCase(node, variable) : undefined
    const operand = node.rhs ? byId(a.variables, node.rhs)?.name : node.value
    const comparison =
      node.type === 'if' && variable && !(node.op === '==' && operand === true)
        ? node.op + ' ' + (operand ?? '…')
        : ''
    const subtitle = node.type === 'loop' ? node.name : comparison
    return (
      <div
        key={node.id}
        data-node={node.id}
        className={
          'node ' +
          node.type +
          (hasBreak(node) ? ' has-break' : '') +
          (n?.id === node.id ? ' focused' : '') +
          (current ? ' playing' : live?.pending?.node === node.id ? ' queued' : '')
        }
        style={{ width: w, height: h, left: node.x, top: node.y }}
        onPointerDown={(e) => grab(e, node)}
        onDoubleClick={() => s && m.audition(s)}
      >
        {ports(node).map(([port, id, y]) => (
          <i
            key={port}
            title={'Connect variable · ' + port}
            data-port={port}
            className={'socket data-port' + (id ? ' bound' : '')}
            style={{ top: y - 6 }}
          />
        ))}
        {node.type === 'input' ? (
          <i
            className="socket data-port outlet bound"
            style={{ top: 58 }}
            title="Connect variable"
            onPointerDown={(e) => dataWire(e, node)}
          />
        ) : a.start === node.id ? (
          <span className="startflag">
            <Flag />
            Start
          </span>
        ) : (
          <i className="socket inlet" />
        )}
        {a.start === node.id && nodes.some((n) => n.music && n.next === node.id) && (
          <i className="socket inlet" />
        )}
        <div className="nodehead">
          {current ? <Equalizer /> : <Icon />}
          <b>{node.type === 'play' ? (s ? sampleName(s) : 'Select…') : title}</b>
          {subtitle && (
            <span className="node-subtitle" title={comparison ? variable.name + ' ' + comparison : subtitle}>
              {subtitle}
            </span>
          )}
        </div>
        {node.type === 'input' && <BlockInput m={m} id={node.input} />}
        {node.type === 'arithmetic' && (
          <Arithmetic
            inline
            node={node}
            variables={a.variables}
            update={(props) => editFlow((g) => Object.assign(byId(g.nodes, node.id), props))}
          />
        )}
        {node.type === 'set' && (
          <div className="set-body" onPointerDown={(e) => e.stopPropagation()}>
            <span>{variable?.name || 'Choose variable'}</span>
            {variable && (
              <Value
                v={variable}
                label={'Set ' + variable.name}
                value={node.value}
                onChange={(value) => editFlow((g) => (byId(g.nodes, node.id).value = value))}
              />
            )}
          </div>
        )}
        {node.type === 'play' && s && (
          <div className="snippet">
            <Wave audio={audio} from={s.start} to={s.end} tick={3} color={current ? '#72dec1' : '#aca4c2'} />
            {current && (
              <i
                className="playhead"
                style={{ left: ((live.cursor - s.start) / (s.end - s.start)) * 100 + '%' }}
              />
            )}
          </div>
        )}
        {node.type === 'loop' && <LoopInfo m={m} node={node} done={trace.has(node.id + ':done')} />}
        {node.type === 'endPass' && (
          <>
            {hasCondition(node) && (
              <div className="break-condition">
                <span>Break if</span>
                <span title={variable?.name}>{variable?.name ?? 'Choose input'}</span>
                <span className="accent">{node.op}</span>
                <span title={String(operand ?? '')}>{String(operand ?? '…')}</span>
              </div>
            )}
            <div className="return">
              {node.breakMode === 'If' ? 'Else · ' : node.breakMode === 'Always' ? 'Exit · ' : ''}
              {byId(nodes, node.loop)?.name || 'Choose loop'}
            </div>
          </>
        )}
        {['switch', 'if'].includes(node.type) && <BlockInput m={m} id={node.input} />}
        {node.type === 'if' && node.rhs && <BlockInput m={m} id={node.rhs} />}
        {outputs(node).map(([pin, label, to], i) => (
          <span
            key={pin}
            className={'pin ' + (trace.has(node.id + ':' + pin) ? 'mint' : '') + (isSwitch ? ' branch' : '')}
            style={{ top: outputY(node, i) }}
          >
            {isSwitch ? (
              <CaseChoice
                m={m}
                node={node}
                label={typeof pin === 'number' ? display(variable, node.cases[pin].value) : label}
                destination={nodeName(p, byId(nodes, to))}
                selected={pin === 'default' ? index < 0 : index === pin}
                value={pin === 'default' ? fallback : node.cases[i].value}
              />
            ) : pin === 'next' && node.type === 'play' ? (
              ''
            ) : (
              label
            )}
            <i className="socket" title={'Connect ' + label} onPointerDown={(e) => wire(e, node, pin)} />
          </span>
        ))}
      </div>
    )
  }
  return (
    <div className="workspace">
      <div className="arr">
        <div
          ref={ref}
          className="graph"
          onPointerDown={pan}
          onKeyDown={(e) => {
            // Let focused buttons handle Space without also toggling playback.
            if (e.target.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Delete')) e.stopPropagation()
          }}
          onWheel={(e) => {
            const r = ref.current.getBoundingClientRect()
            zoom(e.deltaY < 0 ? 1.12 : 0.9, e.clientX - r.left, e.clientY - r.top)
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const variable = e.dataTransfer.getData('variable')
            if (a && byId(a.variables, variable)) return add('input', point(e), variable)
            const id = e.dataTransfer.getData('sample')
            if (a && byId(p.samples, id)) add('play', point(e), id)
          }}
        >
          <div className="world" style={{ transform: `translate(${x}px,${y}px) scale(${z})` }}>
            <svg className="wires">
              {nodes.map(connections)}
              {nodes.flatMap((node) => outputs(node).map((out, i) => edge(node, out, i)))}
            </svg>
            {nodes.map(block)}
          </div>
          <div className="floating" onPointerDown={(e) => e.stopPropagation()}>
            <Pick
              label="Arrangement"
              options={ids(p.arrangements)}
              value={a?.id}
              onChange={(id) => m.openNode(byId(p.arrangements, id), null)}
            />
            <Button tip="New arrangement" onClick={m.create}>
              <Plus />
            </Button>
            <Button
              tip="Add node"
              disabled={!a}
              className="boxed"
              onClick={() => {
                setPending(null)
                setMenu(menu ? null : { x: (150 - x) / z, y: (100 - y) / z })
              }}
            >
              <Plus />
              Add node
            </Button>
            {!!a?.variables.length && (
              <button className="reset-live" onClick={m.resetLive}>
                <ArrowCounterClockwise />
                Reset live values
              </button>
            )}
            <Zoom zoom={z} adjust={zoom} fit={fit} />
          </div>
          {menu && (
            <div
              className="menu"
              style={{
                left: clamp(x + menu.x * z, 0, ref.current.clientWidth - 180),
                top: clamp(y + menu.y * z, 0, ref.current.clientHeight - 320),
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {Object.entries(types)
                .filter(([key]) => key !== 'input')
                .map(([key, [title, Icon]]) => (
                  <button key={key} onClick={() => add(key, menu)}>
                    <Icon />
                    {title}
                  </button>
                ))}
            </div>
          )}
          {!nodes.length && (
            <div className="emptyhint">
              {a ? 'Add a node or drag a sample here' : 'Add an arrangement with + above'}
            </div>
          )}
        </div>
        <div className="trays">
          <div className="sample-tray">
            <div className="row traytitle">
              <h3>Bank samples</h3>
              <small>{p.samples.length}</small>
              <div className="grow" />
              <button className="textbtn" onClick={() => sourceInput.current.click()}>
                <Plus />
                Add audio
              </button>
              <input
                type="file"
                hidden
                ref={sourceInput}
                accept=".adx,.wav"
                onChange={(e) => {
                  m.append(e.target.files[0])
                  e.target.value = ''
                }}
              />
            </div>
            <div className="banktray">
              {p.samples.map((s) => (
                <div
                  key={s.id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('sample', s.id)}
                  className="card"
                  onDoubleClick={() => m.audition(s)}
                >
                  <div className="row">
                    {s.kind === 'loop' ? <Repeat className="mint" /> : <Waveform />}
                    <strong>{sampleName(s)}</strong>
                    <small>{((s.end - s.start) / audio.rate).toFixed(1)} s</small>
                  </div>
                  <button onClick={() => m.audition(s)} title={'Audition ' + sampleName(s)}>
                    <Play weight="fill" />
                    <Wave
                      audio={audio}
                      from={s.start}
                      to={s.end}
                      tick={3}
                      color={s.kind === 'loop' ? '#65ddbb' : '#afa4cb'}
                    />
                  </button>
                </div>
              ))}
            </div>
          </div>
          <VariableTray
            m={m}
            selected={selected}
            select={(id) => {
              chooseN(null)
              select(id)
            }}
            remove={remove}
          />
        </div>
        <div className="trace row">
          <ClockCounterClockwise />
          Playback
          {live?.flow && (
            <>
              {live.history.slice(live.pending ? -1 : -3).map((s, i) => (
                <React.Fragment key={i}>
                  <CaretRight />
                  <span>{sampleName(s)}</span>
                </React.Fragment>
              ))}
              <Equalizer className="mint" />
              {live.sample && (
                <>
                  <input
                    type="range"
                    className="scrubber"
                    aria-label="Seek playing clip"
                    min={0}
                    max={live.clipEnd - live.clipStart - 1}
                    value={Math.min(live.cursor, live.clipEnd - 1) - live.clipStart}
                    onChange={(e) => m.seek(+e.target.value, true)}
                  />
                  <span>
                    {((live.cursor - live.clipStart) / audio.rate).toFixed(1)} /{' '}
                    {((live.clipEnd - live.clipStart) / audio.rate).toFixed(1)} s
                  </span>
                </>
              )}
              {live.pending && (
                <span className="accent pending">
                  Pending {live.pending.sample ? sampleName(live.pending.sample) : 'End'} ·{' '}
                  {live.pending.timing} · {live.pending.seconds.toFixed(2)} s
                </span>
              )}
              {live.loop && (
                <span className="accent">
                  Pass {live.completed + 1}
                  {limit < 0 ? ' · Infinite' : limit <= live.completed ? ' · Final' : ' of ' + limit}
                </span>
              )}
            </>
          )}
        </div>
      </div>
      <aside key={selected ?? n?.id ?? a?.id}>
        {a && (selected === '' || chosen) ? (
          <VariableEditor m={m} existing={chosen} remove={remove} close={() => select(null)} />
        ) : (
          <Properties m={m} />
        )}
      </aside>
    </div>
  )
}
