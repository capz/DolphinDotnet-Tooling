import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Waveform,
  FlowArrow,
  FileAudio,
  FolderOpen,
  ArrowCounterClockwise,
  ArrowClockwise,
  FloppyDisk,
  DownloadSimple,
  SkipBack,
  Pause,
  Play,
  Stop,
  Repeat,
  ArrowLineRight,
  SpeakerHigh,
  X,
} from '@phosphor-icons/react'
import '@fontsource-variable/inter'
import './echo.css'
import { DolphinWordmark } from '../src/DolphinWordmark.jsx'
import { uid, byId, connect, outputs, cleanName, unique, validateGraph, countOK } from './model.js'
import { Button, Field, Pick, SeekControls, time } from './Controls.jsx'
import { Samples, ExportOptions } from './Samples.jsx'
import { Arrangement } from './Arrangement.jsx'
import { accepts } from './adaptive.js'
import {
  addSource,
  host,
  moduleReady,
  openFiles,
  settingsFor,
  exportTypes,
  exportFile,
  saveFile,
  sidecar,
} from './io.js'
import { Preview, registerRenderer } from './preview.js'

function App() {
  const [documentState, setDocument] = useState(null),
    [selection, setSelection] = useState({}),
    [tab, setTab] = useState(0)
  const [menu, setMenu] = useState(''),
    [dialog, show] = useState(''),
    [msg, message] = useState(''),
    [input, setInput] = useState(null)
  const [options, setOptions] = useState({}),
    [preview, report] = useState(null),
    [repeat, setRepeat] = useState(false),
    [live, updateLive] = useState({})
  const [volume, setVolume] = useState(0.72),
    [busy, setBusy] = useState(false)
  const history = useRef({ undo: [], redo: [] }),
    file = useRef(),
    add = useRef(),
    range = useRef(),
    notice = useRef(),
    dirty = useRef(false)
  const toast = (t) => {
    clearTimeout(notice.current)
    message(t?.message || String(t))
    notice.current = setTimeout(() => message(''), 6500)
  }
  const player = useRef(),
    saving = useRef(),
    views = useRef({ graphs: new Map() })
  const [modified, setModified] = useState(false)
  function mark(value) {
    dirty.current = value
    setModified(value)
    host?.postMessage(value ? 'dirty' : 'clean')
  }
  if (!player.current) player.current = new Preview(report, toast)
  const transport = player.current
  const { project: p, audio } = documentState || {}
  const s = p && byId(p.samples, selection.sample)
  const flow = p && (byId(p.arrangements, selection.flow) || p.arrangements[0])
  const n = flow && byId(flow.nodes, selection.node)
  const countIds = useMemo(
    () => new Set(flow?.nodes.map((node) => node.iterations?.variable).filter(Boolean)),
    [flow],
  )
  const values = useMemo(() => {
    const inputs = new Map()
    for (const v of flow?.variables || []) {
      const override = Object.hasOwn(live, v.id) ? live[v.id] : undefined
      // A number can become a loop count after it was edited in another block.
      const valid = accepts(v, override) && (!countIds.has(v.id) || countOK(override))
      inputs.set(v.id, valid ? (override ?? v.default) : v.default)
    }
    return inputs
  }, [flow, live, countIds])
  useLayoutEffect(() => {
    if (tab && flow && transport.ctx) transport.inputs([...values.values()])
  }, [tab, flow, values, transport])
  const chooseS = (sample) => setSelection((old) => ({ ...old, sample }))
  const chooseN = (node) => setSelection((old) => ({ ...old, node }))
  const stop = () => transport.stop()
  const changeTab = (t) => {
    if (tab !== t) {
      stop()
      updateLive({})
    }
    setTab(t)
    setMenu('')
  }
  function openNode(a, node) {
    if (flow !== a) updateLive({})
    stop()
    setSelection((old) => ({ ...old, flow: a.id, node: node?.id }))
    setTab(1)
  }
  function edit(recipe, layout = false) {
    if (!p) return
    if (!layout) stop()
    const project = structuredClone(p)
    recipe(project)
    if (
      project.arrangements.some(
        (a) =>
          a.grid ||
          a.nodes.some((n) => n.music || ['set', 'input', 'arithmetic'].includes(n.type)) ||
          a.variables.some((v) => !['bool', 'number'].includes(v.type)),
      )
    )
      project.version = 2
    commit({ ...documentState, project })
  }
  function commit(next) {
    const h = history.current
    h.undo.push(documentState)
    if (h.undo.length > 80) h.undo.shift()
    h.redo = []
    // Appends preserve the entire PCM prefix. Share that buffer with undo
    // snapshots instead of retaining one full recording per appended file.
    if (next.audio !== audio) {
      h.undo = h.undo.map((state) => ({
        ...state,
        audio: { ...state.audio, pcm: next.audio.pcm.subarray(0, state.audio.pcm.length) },
      }))
    }
    mark(true)
    setDocument(next)
  }
  function editFlow(recipe, layout = false) {
    edit((q) => {
      const current = byId(q.arrangements, flow.id)
      recipe(current)
      if (current.variables.length !== flow.variables.length) q.version = 2
    }, layout)
  }
  function undo(reverse = false) {
    const { undo, redo } = history.current,
      prior = (reverse ? redo : undo).pop()
    if (!prior) return
    stop()
    ;(reverse ? undo : redo).push(documentState)
    mark(true)
    updateLive({})
    setDocument(prior)
  }
  async function append(file) {
    if (!file) return
    stop()
    setBusy(true)
    try {
      commit(await addSource(documentState, file))
    } catch (e) {
      toast(e)
    } finally {
      setBusy(false)
    }
  }
  async function load(files, settings) {
    if (!files.length) return
    if (!settings) {
      if (dirty.current && !confirm('Discard unsaved edits and open another source?')) return
      const config = settingsFor(files)
      if (Object.keys(config).length) {
        setInput({ files, config })
        show('Import settings')
        return
      }
    }
    setBusy(true)
    stop()
    show('')
    try {
      const result = await openFiles(files, settings)
      const { project, audio } = result
      const marker =
        byId(project.samples, project.samples.find((x) => x.loopId)?.loopId) ||
        project.samples.find((x) => x.kind === 'loop')
      const current = project.export
      setOptions({
        format: Object.hasOwn(exportTypes, current?.format) ? current.format : Object.keys(exportTypes)[0],
        rate:
          Number.isInteger(current?.rate) && current.rate >= 5000 && current.rate <= 48000
            ? current.rate
            : audio.rate,
        layout: ['Mono', 'Stereo'].includes(current?.layout) ? current.layout : 'Source',
        codec: ['ADX', 'PCM16'].includes(current?.codec)
          ? current.codec
          : audio.originalAdx
            ? 'ADX'
            : 'PCM16',
        marker:
          current?.marker === '' || byId(project.samples, current?.marker)
            ? current.marker
            : marker?.id || '',
      })
      setSelection({
        sample: marker?.id || project.samples[0]?.id,
        flow: project.arrangements[0]?.id,
        node: project.arrangements[0]?.nodes.find((n) => n.type === 'loop')?.id,
      })
      views.current = { graphs: new Map(), key: uid() }
      setDocument(result)
      host?.postMessage('opened')
      setTab(0)
      updateLive({})
      history.current = { undo: [], redo: [] }
      mark(false)
      if (audio.warning) toast(audio.warning)
      else message('')
    } catch (e) {
      toast(e)
    } finally {
      setBusy(false)
    }
  }
  function open() {
    if (host) host.postMessage('open')
    else file.current.click()
  }
  useEffect(() => {
    if (!host) return
    const receive = async (e) => {
      if (e.data.error) return toast(e.data.error)
      if (e.data.saved) {
        if (e.data.project && p === saving.current) mark(false)
        toast('Saved ' + e.data.saved)
        return
      }
      if (e.data.probe) {
        const ctx = new OfflineAudioContext(1, 128, 32000)
        await registerRenderer(ctx)
        if ((await (await fetch(e.data.probe)).text()).includes('<title>Echo</title>'))
          host.postMessage('tested')
        return
      }
      if (e.data.files)
        load(
          e.data.files.map(({ name, url }) => {
            const read = async (method) => {
              const response = await fetch(url)
              if (!response.ok) throw Error('Could not read ' + name)
              return response[method]()
            }
            return { name, arrayBuffer: () => read('arrayBuffer'), text: () => read('text') }
          }),
        )
    }
    host.addEventListener('message', receive)
    return () => host.removeEventListener('message', receive)
  })
  useEffect(() => {
    if (host) {
      moduleReady.then(() => host.postMessage('ready')).catch(toast)
      return
    }
    const close = (e) => {
      if (dirty.current) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', close)
    return () => window.removeEventListener('beforeunload', close)
  }, [])
  function save() {
    if (!p) return
    saving.current = p
    saveFile(cleanName(p.source) + '.echoproj', JSON.stringify({ ...p, export: options }, null, 2))
    if (!host) mark(false)
  }
  async function write() {
    show('')
    setBusy(true)
    await new Promise((r) => setTimeout(r, 20))
    try {
      const type = exportTypes[options.format]
      const data = exportFile(p, audio, options)
      if (type === 'dndsound') {
        const unused = p.arrangements.reduce(
          (count, graph) => count + validateGraph(graph, p.samples).unreachable.length,
          0,
        )
        if (unused) toast('Unreachable nodes in this bank: ' + unused)
      }
      saveFile(cleanName(p.source) + '.' + type, data)
      if (type === 'dndsound' && data.length >= 8 * 1024 * 1024 - 1024)
        toast('Use a larger nativeBudgetBytes when loading this bank.')
    } catch (e) {
      toast(e)
    } finally {
      setBusy(false)
    }
  }
  function removeSample() {
    if (!s) return
    if (
      p.arrangements.some((a) => a.nodes.some((n) => n.sample === s.id)) ||
      p.samples.some((x) => x.loopId === s.id)
    )
      return toast('Remove sample references from loops and arrangements first.')
    edit((q) => (q.samples = q.samples.filter((t) => t.id !== s.id)))
    chooseS(null)
  }
  function removeNode() {
    if (!n) return
    editFlow((g) => {
      g.nodes = g.nodes.filter((v) => v.id !== n.id)
      for (const other of g.nodes)
        for (const [key, , to] of outputs(other)) if (to === n.id) connect(other, key, null)
      if (g.start === n.id) g.start = g.nodes.find((x) => x.type !== 'input')?.id
    })
    chooseN(null)
  }
  function removeFlow() {
    if (!confirm('Delete ' + flow.name + '?')) return
    edit((q) => (q.arrangements = q.arrangements.filter((a) => a.id !== flow.id)))
    updateLive({})
    chooseN(null)
  }
  function create() {
    const a = {
      id: uid(),
      name: unique('Arrangement', p.arrangements),
      variables: [],
      nodes: [],
      start: null,
    }
    edit((q) => q.arrangements.push(a))
    openNode(a, null)
  }
  function audition(item, seam = false) {
    if (item)
      transport.play(audio, { start: item.start, end: item.end, seam, repeat: !seam && repeat, volume })
  }
  function toggle() {
    if (!audio) return
    if (transport.ctx) return transport.toggle()
    if (tab) {
      if (!flow) return toast('Create an arrangement first')
      transport.play(audio, {
        p,
        flow,
        values: [...values.values()],
        volume,
        onSet: (changes) => updateLive((prev) => ({ ...prev, ...changes })),
      })
    } else {
      const r = range.current
      audition(
        r ? { start: r[0], end: r[1] > r[0] ? r[1] : audio.frames } : s || { start: 0, end: audio.frames },
      )
    }
  }
  const copy = async (code) => {
    try {
      await navigator.clipboard.writeText(code)
      toast('Copied playback code')
    } catch {
      toast('Clipboard unavailable')
    }
  }
  const markers = () => saveFile(cleanName(p.source) + '.adx.loops.json', sidecar(p, options))
  const m = {
    p,
    audio,
    s,
    n,
    flow,
    tab,
    preview,
    seek: (frame, clip = false) => transport.seek(frame, clip),
    toast,
    edit,
    editFlow,
    chooseS,
    chooseN,
    removeSample,
    removeFlow,
    removeNode,
    copy,
    openNode,
    create,
    append,
    add,
    range,
    options,
    setOptions,
    markers,
    changeTab,
    audition,
    countIds,
    values,
    setLive: (id, value) => {
      const v = byId(flow.variables, id)
      if (!v || !accepts(v, value) || (countIds.has(id) && !countOK(value)))
        return toast('Check the input type and range')
      updateLive((prev) => ({ ...prev, [id]: value }))
    },
    resetLive: () => updateLive({}),
    views: views.current,
  }
  useEffect(() => {
    function key(e) {
      if (e.key === 'Escape') {
        setMenu('')
        show('')
        return
      }
      if (dialog || busy || ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return
      const k = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey
      if (ctrl && k === 'o') open()
      else if (!p) return
      else if (ctrl && k === 'z') undo(e.shiftKey)
      else if (ctrl && k === 'y') undo(true)
      else if (ctrl && k === 's') save()
      else if (ctrl && k === 'e') show('Export')
      else if (k === 'delete') tab ? removeNode() : removeSample()
      else if (k === ' ') toggle()
      else if (!ctrl && (k === 'r' || k === 'l') && !tab) add.current?.(k === 'l' ? 'loop' : 'range')
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const menus = {
    File: [
      ['Open…', open],
      ['Save project', save],
      ['Export…', () => show('Export')],
    ],
    Edit: [
      ['Undo', () => undo()],
      ['Redo', () => undo(true)],
      ['Delete selection', tab ? removeNode : removeSample],
    ],
    View: [
      ['Samples', () => changeTab(0)],
      ['Arrangement', () => changeTab(1)],
      ['Controls & formats', () => show('Controls & formats')],
    ],
  }
  return (
    <main
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files.length) load([...e.dataTransfer.files])
      }}
      onPointerDown={() => setMenu('')}
    >
      <input
        type="file"
        ref={file}
        multiple
        hidden
        onChange={(e) => {
          load([...e.target.files])
          e.target.value = ''
        }}
      />
      <header className="row wordmark-header">
        <div className="brand row">
          <Waveform weight="bold" />
          Echo
        </div>
        {Object.entries(menus).map(([label, items]) => (
          <div key={label} className="menubar" onPointerDown={(e) => e.stopPropagation()}>
            <button onClick={() => setMenu(menu === label ? '' : label)}>{label}</button>
            {menu === label && (
              <div className="menu">
                {items.map(([t, fn]) => (
                  <button
                    key={t}
                    disabled={!p && fn !== open && t !== 'Controls & formats'}
                    onClick={() => {
                      setMenu('')
                      fn()
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        <div className="filename row grow">
          <FileAudio />
          <span>
            {p?.source || 'No file open'}
            {modified ? ' *' : ''}
          </span>
        </div>
        <Button tip="Open (Ctrl+O)" onClick={open}>
          <FolderOpen />
        </Button>
        <Button tip="Undo (Ctrl+Z)" onClick={() => undo()} disabled={!history.current.undo.length}>
          <ArrowCounterClockwise />
        </Button>
        <Button tip="Redo (Ctrl+Y)" onClick={() => undo(true)} disabled={!history.current.redo.length}>
          <ArrowClockwise />
        </Button>
        <button className="boxed" onClick={save} disabled={!p}>
          <FloppyDisk />
          Save project
        </button>
        <button className="primary" disabled={!p} onClick={() => show('Export')}>
          <DownloadSimple />
          Export
        </button>
        <DolphinWordmark />
      </header>
      <div className="row toolbar">
        <button className={tab ? '' : 'tabon'} onClick={() => changeTab(0)}>
          <Waveform />
          Samples
        </button>
        <button className={tab ? 'tabon' : ''} onClick={() => changeTab(1)}>
          <FlowArrow />
          Arrangement
        </button>
        <span className="divider" />
        <div className="grow" />
        <Button
          tip="Restart"
          onClick={() => {
            stop()
            toggle()
          }}
          disabled={!p}
        >
          <SkipBack weight="fill" />
        </Button>
        <Button tip="Play / pause (Space)" className="accent" disabled={!p} onClick={toggle}>
          {preview && !preview.paused ? <Pause weight="fill" /> : <Play weight="fill" />}
        </Button>
        <Button
          tip="Stop"
          onClick={() => {
            stop()
            updateLive({})
          }}
          disabled={!p}
        >
          <Stop weight="fill" />
        </Button>
        {!tab && (
          <Button
            tip="Repeat selection"
            className={repeat ? 'chosen' : ''}
            onClick={() => setRepeat(!repeat)}
          >
            <Repeat />
          </Button>
        )}
        <SeekControls m={m} />
        {!!tab ? (
          <button className="boxed exit" disabled={!preview?.loop} onClick={() => transport.exit()}>
            <ArrowLineRight />
            Exit loop
          </button>
        ) : (
          p && <small>/ {time((preview?.duration ?? p.frames) / audio.rate)}</small>
        )}
        <span className="divider" />
        <SpeakerHigh />
        <input
          aria-label="Volume"
          type="range"
          min="0"
          max="1"
          step=".01"
          value={volume}
          onChange={(e) => {
            setVolume(+e.target.value)
            transport.volume(+e.target.value)
          }}
        />
      </div>
      {!p ? (
        <div className="empty">
          <Waveform />
          <h2>Open a sound bank or audio file</h2>
          <p>Drop files here, including any companion files.</p>
          <button className="primary" onClick={open}>
            <FolderOpen />
            Open files
          </button>
        </div>
      ) : tab ? (
        <Arrangement m={m} />
      ) : (
        <Samples key={m.views.key} m={m} />
      )}
      <footer className="row">
        <i />
        {busy ? 'Working…' : preview ? (preview.paused ? 'Paused' : 'Playing') : 'Ready'}
        <span>{p && audio.rate / 1000 + ' kHz · ' + (audio.channels === 1 ? 'Mono' : 'Stereo')}</span>
        <span>Space　Play / pause</span>
        <span>{tab ? 'Drag canvas　Pan' : 'R　Add range'}</span>
        <span>{tab ? 'Wheel　Zoom' : 'L　Add loop'}</span>
        <div className="grow" />
        <button onClick={() => show('Controls & formats')}>Controls &amp; formats</button>
      </footer>
      {msg && (
        <button role="status" className="toast" onClick={() => message('')}>
          {msg}
          <X />
        </button>
      )}
      {dialog && (
        <div className="backdrop" onPointerDown={() => show('')}>
          <div className="dialog" role="dialog" onPointerDown={(e) => e.stopPropagation()}>
            <div className="sidehead">
              {dialog}
              <Button tip="Close" onClick={() => show('')}>
                <X />
              </Button>
            </div>
            {dialog === 'Export' ? (
              <>
                <ExportOptions m={m} />
                <section>
                  <button className="primary" onClick={write}>
                    <DownloadSimple />
                    Export file
                  </button>
                </section>
              </>
            ) : dialog === 'Import settings' ? (
              <section>
                {Object.entries(input.config).map(([k, v]) => (
                  <React.Fragment key={k}>
                    <label>
                      {
                        {
                          entry: 'Bank entry (zero-based)',
                          rate: 'Sample rate',
                          raw: 'Sample format',
                          frames: 'Valid DSP frames (0 for all)',
                          channels: 'PCM16 channels',
                        }[k]
                      }
                    </label>
                    {k === 'raw' ? (
                      <Pick
                        label={k}
                        value={v}
                        options={['PCM16 BE', 'Unsigned PCM8', 'Signed PCM8', 'Stereo DSP ADPCM']}
                        onChange={(raw) => setInput({ ...input, config: { ...input.config, raw } })}
                      />
                    ) : (
                      <Field
                        label={k}
                        type="number"
                        value={v}
                        onChange={(val) => setInput({ ...input, config: { ...input.config, [k]: val } })}
                      />
                    )}
                  </React.Fragment>
                ))}
                <button className="primary" onClick={() => load(input.files, input.config)}>
                  Import
                </button>
              </section>
            ) : (
              <section>
                <h3>Playback</h3>While playing or paused, drag the purple slider or enter a time like 1:02.500
                or a frame like 32000f and press Enter. Drag the sample ruler or the mint bar in Arrangement
                to scrub within the playing clip.
                <h3>Samples</h3>Drag to select. R adds a range and L adds a loop. Drag a handle to move it.
                Scroll to zoom, Alt-drag to pan. Double-click a Play node to audition.
                <h3>Arrangement</h3>Drag an output to a block or empty space. Click the canvas to rename the
                arrangement. Drag a variable onto the canvas and wire its blue square to any number of
                compatible inputs. Set variable and Arithmetic update a live value and follow Next
                immediately. Choose +, −, × or ÷ on Arithmetic to update A using a number or a variable at Y.
                Mint follows the playing route. Reset live values restores saved defaults.
                <h3>Files</h3>Ctrl+O opens audio. Select paired files together. Ctrl+S saves an .echoproj
                alongside its source. Ctrl+E exports a standalone bank.
                <small>
                  WAV · DSP · ADX · AFC · HPS · SSM · AST · WSYS / AAF + AW · RWS · AFS · ACB / AWB (ADX cues)
                  · RE4 + SBB · DTK · AWD · ATM · raw PCM · stereo ADPCM · browser audio
                </small>
              </section>
            )}
          </div>
        </div>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')).render(<App />)
