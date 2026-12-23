import React, { useState, useRef, useEffect } from 'react'
import {
  Waveform,
  Repeat,
  Trash,
  Copy,
  ArrowSquareOut,
  Play,
  SpeakerHigh,
  Flag,
  Plus,
} from '@phosphor-icons/react'
import { sampleName, uid, unique, byId, cleanName } from './model.js'
import { exportTypes } from './io.js'
import { Button, Field, Pick, Toggle, Seg, Wave, Zoom, time, clamp, drag } from './Controls.jsx'

export function ExportOptions({ m }) {
  const { options: o, audio, p } = m
  const change = (v) => m.setOptions((prev) => ({ ...prev, ...v }))
  const ext = exportTypes[o.format],
    bank = ext === 'dndsound'
  const frames = Math.round((o.rate * audio.frames) / audio.rate)
  const channels = o.layout === 'Mono' ? 1 : o.layout === 'Stereo' ? 2 : audio.channels
  const size = bank && o.codec === 'ADX' ? Math.ceil(frames / 32) * 18 * channels + 82 : frames * channels * 2
  const rates = Array.from(new Set([audio.rate, 48000, 44100, 32000, 24000, 22050, 16000, 11025, 8000]))
  return (
    <section className="export-options">
      <h3>Export settings</h3>
      <Pick
        label="Export format"
        value={o.format}
        options={Object.keys(exportTypes)}
        onChange={(format) => change({ format })}
      />
      <div className="pair">
        {bank ? (
          <Pick
            label="Codec"
            options={['PCM16', 'ADX']}
            value={o.codec}
            onChange={(codec) => change({ codec })}
          />
        ) : null}
        <Pick
          label="Sample rate"
          options={rates.map((r) => [r, r / 1000 + ' kHz'])}
          value={o.rate}
          onChange={(rate) => change({ rate: Number(rate) })}
        />
        {ext !== 'dsp' && ext !== 'adpcm' && o.format !== 'ATM2 buffered' && (
          <Pick
            label="Channels"
            options={['Source', 'Mono', 'Stereo']}
            value={o.layout}
            onChange={(layout) => change({ layout })}
          />
        )}
      </div>
      {!bank && (
        <>
          <label>{['pcm', 'adpcm'].includes(ext) ? 'ARAM loop' : 'Embedded loop'}</label>
          <Pick
            label="Embedded loop"
            value={o.marker}
            empty="None"
            options={p.samples.filter((x) => x.kind === 'loop').map((x) => [x.id, sampleName(x)])}
            onChange={(marker) => change({ marker })}
          />
          <small>
            {ext === 'atm'
              ? 'ATM ends at the loop end and repeats from its start. Select 16, 24 or 32 kHz.'
              : ['pcm', 'adpcm'].includes(ext)
                ? 'Pass the frame count and loop to AramMusic. Raw files have no header.'
                : 'Only SDK banks keep the complete arrangement.'}
          </small>
        </>
      )}
      {bank && (
        <>
          <div className="row spread">
            <span>Sample data</span>
            <strong>
              {size > 1048576 ? (size / 1048576).toFixed(2) + ' MiB' : Math.ceil(size / 1024) + ' KiB'}
            </strong>
          </div>
          <progress value={size} max={8388608} />
          <small>
            {size > 8388608 ? 'Above the default 8 MiB bank budget. ' : ''}
            {p.samples.length} samples · {p.arrangements.length} arrangement
            {p.arrangements.length === 1 ? '' : 's'}
          </small>
        </>
      )}
      {ext === 'adx' && (
        <button className="textbtn" onClick={m.markers}>
          Save named loop sidecar
        </button>
      )}
    </section>
  )
}

function Properties({ m }) {
  const { p, s, edit, removeSample, openNode } = m
  const [units, setUnits] = useState('Time')
  const frames = units === 'Sample frames'
  if (!s)
    return (
      <aside>
        <section>
          <h3>Select a sample</h3>Drag on the waveform to select an interval. Choose Add range or Add loop.
        </section>
        <ExportOptions m={m} />
      </aside>
    )
  const uses = p.arrangements.flatMap((a) => a.nodes.filter((n) => n.sample === s.id).map((n) => [a, n]))
  const update = (props) => edit((q) => Object.assign(byId(q.samples, s.id), props))
  const setBound = (key, v) => {
    const parts = String(v).split(':').map(Number)
    const pos = Math.round(
      (parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0]) * (frames ? 1 : p.sampleRate),
    )
    if (!(pos >= 0 && pos <= p.frames && (key === 'start' ? pos < s.end : pos > s.start)))
      return m.toast('Choose a position within the sample bounds')
    update({ [key]: pos })
  }
  const isLoop = s.kind === 'loop'
  const { format, rate, layout, marker } = m.options
  const region = byId(p.samples, marker)
  const scale = (value) => Math.round((value * rate) / p.sampleRate)
  const aram =
    format === 'ARAM stereo DSP'
      ? 'StereoDspAdpcm'
      : layout === 'Mono' || (layout === 'Source' && m.audio.channels === 1)
        ? 'Mono16'
        : 'Stereo16'
  const code = format.startsWith('ARAM')
    ? 'AramMusic.TryPlay' +
      (region ? 'Loop' : '') +
      '(buffer, AramMusicFormat.' +
      aram +
      ', ' +
      scale(p.frames) +
      ', ' +
      rate +
      (region ? ', ' + scale(region.start) + ', ' + scale(region.end) : '') +
      ');'
    : 'using var bank = await SoundBank.LoadAsync(' +
      JSON.stringify('sd:/audio/' + cleanName(p.source) + '.dndsound') +
      ');\nusing var sound = bank.Play(' +
      JSON.stringify(sampleName(s)) +
      ');'
  return (
    <aside>
      <div className="sidehead">
        {isLoop ? <Repeat className="mint" /> : <Waveform className="accent" />}
        {isLoop ? 'Loop marker' : 'Sample range'}
        <Button tip="Delete sample" onClick={removeSample}>
          <Trash />
        </Button>
      </div>
      <section>
        <label>Name {isLoop && <small>Optional</small>}</label>
        <Field
          label="Sample name"
          maxLength="63"
          value={s.name}
          placeholder={isLoop ? 'Optional' : 'Name'}
          onChange={(name) => update({ name })}
        />
        <label>Position units</label>
        <Seg value={units} onChange={setUnits} options={['Time', 'Sample frames']} />
        <div className="pair">
          {['start', 'end'].map((k) => (
            <div key={k}>
              <label>{k === 'start' ? 'Start' : 'End'}</label>
              <Field
                label={k}
                value={frames ? s[k] : time(s[k] / p.sampleRate)}
                onChange={(v) => setBound(k, v)}
              />
            </div>
          ))}
        </div>
        <div className="row spread">
          <small>{(s.end - s.start).toLocaleString()} frames</small>
          <strong>{((s.end - s.start) / p.sampleRate).toFixed(3)} s</strong>
        </div>
        {!isLoop && (
          <>
            <label>Standalone playback</label>
            <Seg
              value={s.playback === 'loop' ? 'Loop' : 'One-shot'}
              options={['One-shot', 'Loop']}
              onChange={(v) => update({ playback: v === 'Loop' ? 'loop' : 'oneShot' })}
            />
            {s.playback === 'loop' && (
              <Pick
                label="Inner loop"
                empty="Repeat entire range"
                value={s.loopId}
                options={p.samples
                  .filter((x) => x.kind === 'loop' && x.start >= s.start && x.end <= s.end)
                  .map((x) => [x.id, sampleName(x)])}
                onChange={(loopId) => update({ loopId })}
              />
            )}
          </>
        )}
      </section>
      {uses.length > 0 && (
        <section>
          <h3>Used in</h3>
          {uses.map(([a, n]) => (
            <button key={a.id + n.id} className="textbtn" onClick={() => openNode(a, n)}>
              <ArrowSquareOut />
              {a.name}
            </button>
          ))}
        </section>
      )}
      <ExportOptions m={m} />
      <section>
        <button className="textbtn" onClick={() => m.copy(code)}>
          <Copy />
          Copy C# playback code
        </button>
      </section>
    </aside>
  )
}

export function Samples({ m }) {
  const { p, s, audio, preview, chooseS } = m
  const { frames, rate } = audio
  const [snap, setSnap] = useState(m.views.snap ?? true),
    [bounds, setBounds] = useState(m.views.bounds || [0, frames]),
    [selection, setSelection] = useState(null),
    [changing, setChanging] = useState(null)
  useEffect(() => {
    m.views.bounds = bounds
    m.views.snap = snap
  }, [m.views, bounds, snap])
  const area = useRef(),
    [lo, hi] = bounds,
    span = hi - lo
  const [ticks, setTicks] = useState(10)
  useEffect(() => {
    const ro = new ResizeObserver(([entry]) =>
      setTicks(clamp(Math.floor(entry.contentRect.width / 96), 2, 12)),
    )
    ro.observe(area.current)
    return () => ro.disconnect()
  }, [])
  const percentage = (n) => (100 * (n - lo)) / span + '%'
  function zoom(factor, center = 0.5) {
    const width = clamp(Math.round(span / factor), Math.min(32, frames), frames)
    const start = clamp(Math.round(lo + center * (span - width)), 0, frames - width)
    setBounds([start, start + width])
  }
  function nearest(x) {
    x = clamp(x, 0, frames)
    if (!snap || x === 0 || x === frames) return x
    for (let delta = 0; delta < Math.min(200, span / 100); delta++)
      for (const i of [x - delta, x + delta]) {
        const j = i * audio.channels
        if (i > 0 && i < frames && audio.pcm[j] * audio.pcm[j - audio.channels] <= 0) return i
      }
    return x
  }
  function position(e) {
    const r = area.current.getBoundingClientRect()
    return nearest(Math.round(lo + ((e.clientX - r.left) * span) / r.width))
  }
  function start(e, edge) {
    e.stopPropagation()
    const first = position(e)
    if (e.button === 1 || e.altKey) {
      const width = area.current.clientWidth
      drag(e, (x) => {
        const from = clamp(lo - Math.round((x * span) / width), 0, frames - span)
        setBounds([from, from + span])
      })
      return
    }
    if (preview && !edge && e.clientY - area.current.getBoundingClientRect().top < 30) {
      const r = area.current.getBoundingClientRect()
      const scrub = (ev) =>
        m.seek(
          clamp(
            Math.round(lo + ((ev.clientX - r.left) * span) / r.width),
            preview.start,
            preview.duration - 1,
          ),
        )
      scrub(e)
      drag(e, (_, __, ev) => scrub(ev))
      return
    }
    if (edge) {
      let next
      drag(
        e,
        (_, __, ev) => {
          const v = position(ev)
          next = { ...s, [edge]: edge === 'start' ? Math.min(v, s.end - 1) : Math.max(s.start + 1, v) }
          setChanging(next)
        },
        () => {
          if (next) m.edit((q) => Object.assign(byId(q.samples, s.id), next))
          setChanging(null)
        },
      )
    } else {
      setSelection([first, first])
      drag(e, (_, __, ev) => {
        const end = position(ev)
        setSelection([Math.min(first, end), Math.max(first, end)])
      })
    }
  }
  function add(kind) {
    const [start, end] = selection && selection[0] < selection[1] ? selection : [lo, hi]
    const item = { kind, id: uid(), start, end, name: unique(kind === 'loop' ? 'Loop' : 'Sample', p.samples) }
    m.edit((q) => q.samples.push(item))
    chooseS(item.id)
    setSelection(null)
  }
  useEffect(() => {
    m.add.current = add
    m.range.current = selection
    return () => {
      m.add.current = null
      m.range.current = null
    }
  })
  useEffect(() => {
    setSelection(null)
    if (s && (s.end <= lo || s.start >= hi)) setBounds([0, frames])
  }, [s?.id])
  const sorted = [...p.samples].sort((a, b) => a.start - b.start || a.end - b.end),
    active = changing || s
  const markers = sorted.filter((x) => x.end > lo && x.start < hi)
  const lanes = []
  const labels = markers.map((item) => {
    const x = changing?.id === item.id ? changing : item
    let lane = lanes.findIndex((v) => v <= x.start)
    if (lane < 0) lane = lanes.length
    lanes[lane] = x.end
    return (
      <button
        key={x.id}
        title={sampleName(x)}
        className={'marker ' + x.kind + (s?.id === x.id ? ' selected' : '')}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => {
          chooseS(x.id)
          setSelection(null)
        }}
        style={{
          left: percentage(Math.max(lo, x.start)),
          width: (100 * (Math.min(hi, x.end) - Math.max(lo, x.start))) / span + '%',
          top: 38 + lane * 28,
        }}
      >
        {sampleName(x)}
      </button>
    )
  })
  return (
    <div className="workspace">
      <div className="samples">
        <div className="bar row">
          <Button tip="Add range (R)" className="boxed" onClick={() => add('range')}>
            <Plus />
            Add range
          </Button>
          <Button tip="Add loop (L)" className="boxed" onClick={() => add('loop')}>
            <Flag />
            Add loop
          </Button>
          {selection && (
            <small>
              {time(selection[0] / rate)} – {time(selection[1] / rate)}
            </small>
          )}
          <div className="grow" />
          <Zoom adjust={(f) => zoom(f)} fit={() => setBounds([0, frames])} />
        </div>
        <div
          className="timeline"
          ref={area}
          onPointerDown={(e) => start(e)}
          onWheel={(e) =>
            zoom(
              e.deltaY < 0 ? 1.35 : 1 / 1.35,
              clamp((e.clientX - area.current.getBoundingClientRect().left) / area.current.clientWidth, 0, 1),
            )
          }
        >
          {Array.from({ length: ticks + 1 }, (_, i) => (
            <span
              key={i}
              className={'ruler' + (i === ticks ? ' last' : '')}
              style={{ left: (i * 100) / ticks + '%' }}
            >
              {span / rate < 1
                ? Math.round(lo + (span * i) / ticks)
                : time((lo + (span * i) / ticks) / rate).replace(/\.000$/, '')}
            </span>
          ))}
          <div className="peaks" style={{ top: Math.min(150, 47 + lanes.length * 28) }}>
            <Wave audio={audio} from={lo} to={hi} highlight={active?.kind === 'loop' ? active : null} />
          </div>
          {active && (
            <div
              className={'interval ' + active.kind}
              style={{
                left: percentage(active.start),
                width: (100 * (active.end - active.start)) / span + '%',
              }}
            >
              {['start', 'end'].map((edge) => (
                <i key={edge} className={edge} onPointerDown={(e) => start(e, edge)} />
              ))}
            </div>
          )}
          {labels}
          {selection && (
            <div
              className="brush"
              style={{
                left: percentage(selection[0]),
                width: (100 * (selection[1] - selection[0])) / span + '%',
              }}
            />
          )}
          {preview && <div className="seek-ruler" title="Drag to seek in the playing sample" />}
          {preview && <div className="playhead" style={{ left: percentage(preview.cursor) }} />}
        </div>
        <div className="row traytitle">
          <h3>Bank samples</h3>
          <small>{p.samples.length}</small>
          <div className="grow" />
          <button disabled={!s} onClick={() => m.audition(s, true)}>
            <SpeakerHigh />
            Audition loop seam
          </button>
          <label>Zero-crossing snap</label>
          <Toggle label="Zero-crossing snap" value={snap} onChange={setSnap} />
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {['', 'Name', 'Type', 'Start', 'End', 'Duration', 'Used in'].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((x) => {
                const flow = p.arrangements.find((a) => a.nodes.some((n) => n.sample === x.id))
                return (
                  <tr
                    key={x.id}
                    className={x.id === s?.id ? 'sel' : ''}
                    onClick={() => {
                      chooseS(x.id)
                      setSelection(null)
                      if (x.end <= lo || x.start >= hi) setBounds([0, frames])
                    }}
                  >
                    <td>
                      <Button tip={'Play ' + sampleName(x)} onClick={() => m.audition(x)}>
                        <Play weight="fill" />
                      </Button>
                    </td>
                    <td>{sampleName(x)}</td>
                    <td>
                      {x.kind === 'loop' ? (
                        <span className="mint">
                          <Repeat /> Loop
                        </span>
                      ) : (
                        <span>
                          <Waveform /> Range
                        </span>
                      )}
                    </td>
                    {[x.start, x.end, x.end - x.start].map((v, i) => (
                      <td key={i}>{time(v / rate)}</td>
                    ))}
                    <td>
                      {flow && (
                        <button
                          className="textbtn"
                          onClick={() =>
                            m.openNode(
                              flow,
                              flow.nodes.find((n) => n.sample === x.id),
                            )
                          }
                        >
                          {flow.name}
                          <ArrowSquareOut />
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
      <Properties m={m} />
    </div>
  )
}
