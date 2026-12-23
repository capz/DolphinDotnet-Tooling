import React, { useEffect, useRef, useState, useLayoutEffect } from 'react'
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
  Hash,
  ToggleRight,
  Copy,
  CaretRight,
  ArrowLineRight,
  X,
} from '@phosphor-icons/react'
import { outputs, connect, byId, positions, play, uid, sampleName, unique, countOK, numberOK } from './model.js'
import { Button, Field, Pick, Toggle, NumberBox, Wave, Zoom, clamp, drag, Seg } from './Controls.jsx'

const types = {
  play: ['Play', Play],
  loop: ['Loop', Repeat],
  if: ['If', GitBranch],
  switch: ['Switch', TreeStructure],
  endPass: ['End pass', ArrowUDownLeft],
  end: ['End', Stop],
}
const size = (n) =>
  ({
    play: [152, 87],
    loop: [180, 185],
    if: [155, 131],
    switch: [162, 100 + 40 * (n.cases?.length || 0)],
    endPass: [116, 76],
    end: [97, 42],
  })[n.type]
function outputY(n, i) {
  return { play: 44, loop: i ? 158 : 51, if: i ? 105 : 62, switch: 76 + 40 * i }[n.type]
}
const ids = (items) => items.map((x) => [x.id, x.name])
const names = (items) => items.map((x) => [x.id, sampleName(x)])

function Variables({ m }) {
  const { flow: a, editFlow, live, values, setLive } = m
  const [mode, setMode] = useState('Live preview'),
    [adding, setAdding] = useState(null)
  const liveMode = mode === 'Live preview'
  function commit() {
    if (!adding.name.trim() || a.variables.some((v) => v.name === adding.name))
      return m.toast('Use a unique variable name')
    editFlow((g) => g.variables.push({ ...adding, id: uid(), default: adding.type === 'bool' ? false : 0 }))
    setAdding(null)
  }
  function update(v, x) {
    if (
      v.type === 'number' &&
      (!numberOK(x) || (a.nodes.some((n) => n.iterations?.variable === v.id) && !countOK(x)))
    )
      return m.toast('Use a nonnegative whole count')
    if (liveMode) setLive({ ...live, [v.id]: x })
    else editFlow((g) => (byId(g.variables, v.id).default = x))
  }
  function remove(v) {
    if (a.nodes.some((n) => [n.input, n.rhs, n.exitIf, n.iterations?.variable].includes(v.id)))
      return m.toast('Unlink the variable from its nodes first')
    editFlow((g) => (g.variables = g.variables.filter((x) => x.id !== v.id)))
  }
  return (
    <section className="variables">
      <div className="row spread">
        <h3>Variables</h3>
        <Button
          tip="Add variable"
          onClick={() => setAdding({ name: unique('Variable', a.variables), type: 'bool' })}
        >
          <Plus />
        </Button>
      </div>
      {adding && (
        <>
          <Field label="Variable name" value={adding.name} onChange={(name) => setAdding({ ...adding, name })} />
          <div className="pair">
            <Pick
              label="Variable type"
              options={[
                ['bool', 'Boolean'],
                ['number', 'Number'],
              ]}
              value={adding.type}
              onChange={(type) => setAdding({ ...adding, type })}
            />
            <button className="primary" onClick={commit}>
              Add
            </button>
            <button onClick={() => setAdding(null)}>Cancel</button>
          </div>
        </>
      )}
      <Seg value={mode} options={['Defaults', 'Live preview']} onChange={setMode} />
      <div>
        {a.variables.map((v, i) => {
          const value = liveMode ? values[i] : v.default
          return (
            <div key={v.id} className="row var">
              {v.type === 'bool' ? <ToggleRight className="amber" /> : <Hash className="blue" />}
              {liveMode ? (
                <span className="grow">{v.name}</span>
              ) : (
                <Field
                  label="Variable name"
                  value={v.name}
                  onChange={(name) => editFlow((g) => (byId(g.variables, v.id).name = name))}
                />
              )}
              {v.type === 'bool' ? (
                <Toggle label={v.name} value={value} onChange={(x) => update(v, x)} />
              ) : (
                <NumberBox value={value} label={v.name} onChange={(x) => update(v, x)} />
              )}
              {!liveMode && (
                <Button tip="Remove variable" onClick={() => remove(v)}>
                  <Trash />
                </Button>
              )}
            </div>
          )
        })}
      </div>
      {liveMode && (
        <button className="textbtn" onClick={() => setLive({})}>
          <ArrowCounterClockwise />
          Reset to defaults
        </button>
      )}
    </section>
  )
}

function Properties({ m }) {
  const { n, flow: a, p, editFlow, chooseN } = m
  if (!a) return <section>Use + to add an arrangement.</section>
  if (!n)
    return (
      <section>
        <h3>Arrangement</h3>
        <Field label="Arrangement name" value={a.name} onChange={(name) => editFlow((g) => (g.name = name))} />
        <small>
          Drag a bank sample onto the canvas. Drag an output to a node or choose a destination in the inspector.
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
    numbers = a.variables.filter((v) => v.type === 'number')
  const it = n.iterations
  const nodeOptions = a.nodes.map((x, i) => [
    x.id,
    i + 1 + ' · ' + (x.name || sampleName(byId(p.samples, x.sample) || { name: types[x.type][0] })),
  ])
  const target = ([pin, label, to]) => (
    <div key={pin} className="row output">
      <label>{label}</label>
      <Pick
        label={label + ' destination'}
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
          </>
        )}
        {['if', 'switch'].includes(n.type) && (
          <>
            <label>Input</label>
            <Pick
              label="Input"
              value={n.input}
              empty="Select variable"
              options={ids(a.variables)}
              onChange={(input) =>
                update({
                  input,
                  value: byId(a.variables, input)?.type === 'bool' ? true : 0,
                  rhs: '',
                  op: '==',
                  ...(n.type === 'switch' ? { cases: [] } : {}),
                })
              }
            />
            {n.type === 'if' && variable && (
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
                  const change = (props) => editFlow((g) => Object.assign(byId(g.nodes, n.id).cases[i], props))
                  return (
                    <div className="row case" key={i}>
                      {variable.type === 'bool' ? (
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
                  disabled={variable.type === 'bool' && n.cases.length >= 2}
                  onClick={() =>
                    update({
                      cases: [
                        ...n.cases,
                        {
                          value: variable.type === 'bool' ? !n.cases.some((x) => x.value) : n.cases.length,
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
        {a.start !== n.id && n.type !== 'endPass' && (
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
    const zoom = clamp(Math.min((w - 48) / width, (h - 100) / height, 1), 0.1, 2)
    setCamera({ x: (w - width * zoom) / 2 - x0 * zoom, y: 26 + (h - height * zoom) / 2 - y0 * zoom, z: zoom })
  }
  useLayoutEffect(() => {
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
    const id = uid(),
      node = { type, id, x: at.x, y: at.y }
    if (type === 'play') node.sample = sample || p.samples[0]?.id
    if (type === 'loop') Object.assign(node, { name: unique('Loop', nodes), iterations: 2 })
    if (type === 'endPass') node.loop = nodes.find((x) => x.type === 'loop')?.id
    if (type === 'if')
      Object.assign(node, { input: a.variables.find((v) => v.type === 'bool')?.id, op: '==', value: true })
    if (type === 'switch')
      Object.assign(node, {
        input: a.variables.find((v) => v.type === 'number')?.id,
        cases: [{ value: 0, next: null }],
      })
    // Keep blocks created from the toolbar individually selectable.
    while (nodes.some((n) => Math.abs(n.x - node.x) < 35 && Math.abs(n.y - node.y) < 35)) node.x += 42
    editFlow((g) => {
      if (!g.nodes.length) g.start = id
      if (pending) connect(byId(g.nodes, pending.id), pending.pin, id)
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
          if (target !== node.id) editFlow((g) => connect(byId(g.nodes, node.id), pin, target))
          setPending(null)
        } else setMenu(point(ev))
      },
    )
  }
  function grab(e, node) {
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
    setMenu(null)
    setPending(null)
    chooseN(null)
    drag(e, (dx, dy) => setCamera({ x: x + dx, y: y + dy, z }))
  }
  // Color the route actually taken by the VM when a decision was rendered.
  const trace = new Set(live?.route || [])
  function edge(node, [pin, , to], i) {
    const active = pending?.id === node.id && pending?.pin === pin
    const target = active ? pending : byId(nodes, to)
    if (!target) return null
    const ax = node.x + size(node)[0],
      ay = node.y + outputY(node, i),
      bx = target.x,
      by = target.y + (active ? 0 : size(target)[1] / 2)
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
    const current = live?.flow === a.id && live.node === node.id,
      active = live?.loop === node.id
    const variable = byId(a.variables, node.input)
    const it = node.iterations
    const count = active
      ? live.limit < 0
        ? 'Infinite'
        : Math.max(0, live.limit - live.completed) + ' passes left'
      : it?.infinite
        ? 'Infinite'
        : it?.variable != null
          ? byId(a.variables, it.variable)?.name || 'Choose count'
          : it + ' passes'
    return (
      <div
        key={node.id}
        data-node={node.id}
        className={'node ' + node.type + (n?.id === node.id ? ' focused' : '') + (current ? ' playing' : '')}
        style={{ width: w, height: h, left: node.x, top: node.y }}
        onPointerDown={(e) => grab(e, node)}
        onDoubleClick={() => s && m.audition(s)}
      >
        {a.start === node.id ? (
          <span className="startflag">
            <Flag />
            Start
          </span>
        ) : (
          <i className="socket inlet" />
        )}
        <div className="nodehead">
          {current ? <Equalizer /> : <Icon />}
          <b>{node.type === 'play' ? (s ? sampleName(s) : 'Select…') : title}</b>
        </div>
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
        {node.type === 'loop' && (
          <div className="loopdata">
            <b>{node.name}</b>
            <span>{count}</span>
            {active && live.limit > 0 && <progress value={live.completed + 1} max={live.limit} />}
          </div>
        )}
        {node.type === 'endPass' && <div className="return">{byId(nodes, node.loop)?.name || 'Choose loop'}</div>}
        {['switch', 'if'].includes(node.type) && (
          <div title={variable?.name} className="inputname">
            {variable?.name || 'Input'}
          </div>
        )}
        {outputs(node).map(([pin, label], i) => (
          <span
            key={pin}
            className={'pin ' + (trace.has(node.id + ':' + pin) ? 'mint' : '')}
            style={{ top: outputY(node, i) }}
          >
            {pin === 'next' ? '' : label}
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
          onWheel={(e) => {
            const r = ref.current.getBoundingClientRect()
            zoom(e.deltaY < 0 ? 1.12 : 0.9, e.clientX - r.left, e.clientY - r.top)
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const id = e.dataTransfer.getData('sample')
            if (a && byId(p.samples, id)) add('play', point(e), id)
          }}
        >
          <div className="world" style={{ transform: `translate(${x}px,${y}px) scale(${z})` }}>
            <svg className="wires">
              {nodes.flatMap((node) => outputs(node).map((out, i) => edge(node, out, i)))}
            </svg>
            {nodes.map(block)}
          </div>
          <div className="floating" onPointerDown={(e) => e.stopPropagation()}>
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
            <Zoom zoom={z} adjust={zoom} fit={fit} />
          </div>
          {menu && (
            <div
              className="menu"
              style={{
                left: clamp(x + menu.x * z, 0, ref.current.clientWidth - 180),
                top: clamp(y + menu.y * z, 0, ref.current.clientHeight - 245),
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {Object.entries(types).map(([key, [title, Icon]]) => (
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
        <div className="row traytitle">
          <h3>Bank samples</h3>
          <small>{p.samples.length}</small>
          <div className="grow" />
          <small>Drag onto the graph to add a Play node</small>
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
        <div className="trace row">
          <ClockCounterClockwise />
          Playback
          {live?.flow && (
            <>
              {live.history.slice(-3).map((s, i) => (
                <React.Fragment key={i}>
                  <CaretRight />
                  <span>{sampleName(s)}</span>
                </React.Fragment>
              ))}
              <Equalizer className="mint" />
              {live.sample && (
                <>
                  <progress max={live.sample.end - live.sample.start} value={live.cursor - live.sample.start} />
                  <span>
                    {((live.cursor - live.sample.start) / audio.rate).toFixed(1)} /{' '}
                    {((live.sample.end - live.sample.start) / audio.rate).toFixed(1)} s
                  </span>
                </>
              )}
              {live.loop && (
                <span className="accent">
                  Pass {live.completed + 1}
                  {live.limit < 0 ? ' · Infinite' : ' of ' + live.limit}
                </span>
              )}
            </>
          )}
        </div>
      </div>
      <aside>
        <Properties m={m} />
        {a && <Variables m={m} />}
      </aside>
    </div>
  )
}
