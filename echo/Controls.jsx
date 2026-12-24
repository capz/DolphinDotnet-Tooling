import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MagnifyingGlassMinus, MagnifyingGlassPlus, CornersOut, Minus, Plus } from '@phosphor-icons/react'
import { countOK, numberOK } from './model.js'
import './LiveControls.css'
import { lastFrame, parsePosition } from './timeline.js'

export function Button({ tip, children, ...props }) {
  return (
    <button type="button" aria-label={tip} title={tip} {...props}>
      {children}
    </button>
  )
}
export function Field({ value, onChange, label, type = 'text', ...props }) {
  const ref = useRef(),
    [draft, set] = useState(String(value ?? ''))
  useLayoutEffect(() => {
    set(String(value ?? ''))
  }, [value])
  function commit() {
    const v = type === 'number' ? Number(draft) : draft.trim()
    if (String(v) !== String(value) && draft !== '' && (!(type === 'number') || Number.isFinite(v)))
      onChange(v)
    else if (draft === '' && props.placeholder === 'Optional') onChange('')
    set(String(value ?? ''))
  }
  return (
    <input
      {...props}
      aria-label={label}
      ref={ref}
      type={type}
      value={draft}
      onChange={(e) => set(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') ref.current.blur()
        if (e.key === 'Escape') set(String(value ?? ''))
      }}
    />
  )
}
export function Pick({ value, onChange, options, label, empty, ...props }) {
  return (
    <select {...props} aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      {empty && <option value="">{empty}</option>}
      {options.map((o) => {
        const [key, name] = Array.isArray(o) ? o : [o, o]
        return (
          <option key={key} value={key}>
            {name}
          </option>
        )
      })}
    </select>
  )
}
export function Seg({ value, options, onChange }) {
  return (
    <div className="seg">
      {options.map((t) => (
        <button
          key={t}
          aria-pressed={value === t}
          className={value === t ? 'chosen' : ''}
          onClick={() => onChange(t)}
        >
          {t}
        </button>
      ))}
    </div>
  )
}
export function Toggle({ value, onChange, label }) {
  return (
    <button
      aria-label={label}
      className="toggle"
      role="switch"
      aria-checked={!!value}
      onClick={() => onChange(!value)}
    >
      <i />
    </button>
  )
}
export function NumberBox({ value, label, onChange }) {
  return (
    <div className="counter">
      <Button tip={'Decrease ' + label} onClick={() => onChange(value - 1)}>
        <Minus />
      </Button>
      <Field type="number" step="any" label={label} value={value} onChange={onChange} />
      <Button tip={'Increase ' + label} onClick={() => onChange(value + 1)}>
        <Plus />
      </Button>
    </div>
  )
}
// A gesture on a live value must never drag a node or trigger a canvas shortcut.
const stop = (e) => e.stopPropagation()
const liveEvents = { onPointerDown: stop, onWheel: stop }

export function LiveToggle({ name, value, onChange }) {
  return (
    <Button
      {...liveEvents}
      tip={name}
      className="live-toggle"
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
    >
      {value ? 'On' : 'Off'}
      <i aria-hidden="true" />
    </Button>
  )
}

export function LiveNumber({ name, value, onChange, count, validate = numberOK }) {
  const [draft, setDraft] = useState(null)
  const valid = (v) => validate(v) && (!count || countOK(v))
  const text = draft ?? String(value)
  const accept = (s) => /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) && valid(Number(s))
  const timer = useRef()
  const step = useRef()
  useLayoutEffect(() => {
    // Keep trailing dots and zeros when our own keystroke updates the shared value.
    setDraft((s) => (s && Number(s) === value ? s : null))
  }, [value])
  function move(delta) {
    const next = value + delta
    if (!valid(next) || next === value) return false
    setDraft(null)
    onChange(next)
    return true
  }
  useLayoutEffect(() => {
    step.current = move
  })
  const release = () => clearTimeout(timer.current)
  useEffect(() => {
    window.addEventListener('blur', release)
    return () => {
      release()
      window.removeEventListener('blur', release)
    }
  }, [])
  function press(e, delta) {
    if (!e.isPrimary || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    release()
    move(delta)
    timer.current = setTimeout(function repeat() {
      if (step.current(delta)) timer.current = setTimeout(repeat, 90)
    }, 400)
  }
  function button(delta) {
    return (
      <Button
        tip={(delta < 0 ? 'Decrease ' : 'Increase ') + name}
        disabled={!valid(value + delta) || value + delta === value}
        onPointerDown={(e) => press(e, delta)}
        onLostPointerCapture={release}
        onPointerCancel={release}
        onPointerUp={release}
        onClick={(e) => {
          // Keyboard and assistive activation have no preceding pointer press.
          if (!e.detail) move(delta)
        }}
      >
        {delta < 0 ? <Minus weight="bold" /> : <Plus weight="bold" />}
      </Button>
    )
  }
  return (
    <div {...liveEvents} className={text.length > 3 ? 'live-number wide' : 'live-number'}>
      {button(-1)}
      <input
        role="spinbutton"
        inputMode={count ? 'numeric' : 'decimal'}
        aria-label={name}
        aria-valuenow={value}
        aria-valuemin={count ? 0 : undefined}
        aria-valuemax={count ? 16777215 : undefined}
        aria-invalid={!accept(text)}
        title={text}
        value={text}
        onChange={(e) => {
          const next = e.target.value
          setDraft(next)
          if (accept(next)) onChange(Number(next))
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            move(e.key === 'ArrowUp' ? 1 : -1)
          }
        }}
      />
      {button(1)}
    </div>
  )
}
export function Zoom({ adjust, fit, zoom }) {
  return (
    <div className="zoom">
      <Button tip="Zoom out" onClick={() => adjust(0.8)}>
        <MagnifyingGlassMinus />
      </Button>
      {zoom != null && <span>{Math.round(zoom * 100)}%</span>}
      <Button tip="Zoom in" onClick={() => adjust(1.25)}>
        <MagnifyingGlassPlus />
      </Button>
      <Button tip="Fit all" onClick={fit}>
        <CornersOut />
        {zoom != null ? 'Fit all' : ''}
      </Button>
    </div>
  )
}
export function time(t) {
  const ms = Math.round(t * 1000)
  return Math.floor(ms / 60000) + ':' + ((ms % 60000) / 1000).toFixed(3).padStart(6, '0')
}
export function SeekControls({ m }) {
  const { preview, audio, seek, toast } = m
  const [draft, setDraft] = useState(null)
  const frame = preview?.frame ?? 0
  const start = preview?.start ?? 0
  const end = preview?.duration ? preview.duration - 1 : (preview?.horizon ?? 1)
  const title = 'Enter minutes:seconds, seconds or a frame number ending in f'
  function jump(e) {
    if (e.key === 'Escape') e.currentTarget.blur()
    if (e.key !== 'Enter') return
    const target = parsePosition(e.currentTarget.value, audio.rate)
    if (
      !Number.isInteger(target) ||
      target < start ||
      target > lastFrame ||
      (preview.duration && target > end)
    ) {
      toast('Choose a position inside playback, such as 0:01.250 or 100f')
      e.currentTarget.select()
      return
    }
    seek(target)
    e.currentTarget.blur()
  }
  return (
    <>
      <input
        className="scrubber"
        type="range"
        min={start}
        max={end}
        step={1}
        value={frame}
        aria-label={preview?.flow ? 'Seek arrangement' : 'Seek sample'}
        aria-valuetext={time(preview?.time || 0)}
        disabled={!preview}
        onChange={(e) => seek(+e.target.value)}
      />
      <input
        className="timecode"
        type="text"
        aria-label="Jump to time"
        title={title}
        value={draft ?? time(preview?.time || 0)}
        disabled={!preview}
        onFocus={(e) => {
          setDraft(e.target.value)
          e.target.select()
        }}
        onBlur={() => setDraft(null)}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={jump}
      />
    </>
  )
}
export function Wave({ audio, from, to, color = '#afa4cb', tick = 1, highlight }) {
  const ref = useRef()
  useEffect(() => {
    const canvas = ref.current,
      ctx = canvas.getContext('2d')
    const draw = () => {
      const dpr = window.devicePixelRatio || 1,
        w = canvas.clientWidth,
        h = canvas.clientHeight
      if (!w || !h || !audio) return
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.scale(dpr, dpr)
      const { pcm, channels } = audio,
        per = (to - from) / w
      for (let i = 0; i < w; i += tick) {
        const frame = i * per + from
        ctx.fillStyle = highlight && frame >= highlight.start && frame < highlight.end ? '#79e5c4' : color
        const a = Math.floor(i * per + from) * channels,
          b = Math.min(pcm.length, Math.ceil((i + tick) * per + from) * channels)
        let low = 0,
          high = 0
        for (let j = a; j < b; j++) {
          if (pcm[j] > high) high = pcm[j]
          if (pcm[j] < low) low = pcm[j]
        }
        ctx.fillRect(
          i,
          h * 0.5 - (high * h) / 65536,
          Math.max(1, tick - 1),
          Math.max(1, ((high - low) * h) / 65536),
        )
      }
    }
    const ro = new ResizeObserver(draw)
    ro.observe(canvas)
    draw()
    return () => ro.disconnect()
  }, [audio, from, to, tick, color, highlight?.start, highlight?.end])
  return <canvas className="wave" ref={ref} />
}
export const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
export function drag(e, move, release) {
  const x = e.clientX,
    y = e.clientY
  function step(ev) {
    move(ev.clientX - x, ev.clientY - y, ev)
  }
  function end(ev) {
    window.removeEventListener('pointermove', step)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    release?.(ev)
  }
  window.addEventListener('pointermove', step)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
}
