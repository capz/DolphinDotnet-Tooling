import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MagnifyingGlassMinus, MagnifyingGlassPlus, CornersOut, Minus, Plus } from '@phosphor-icons/react'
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
    if (String(v) !== String(value) && draft !== '' && (!(type === 'number') || Number.isFinite(v))) onChange(v)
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
        <button key={t} className={value === t ? 'chosen' : ''} onClick={() => onChange(t)}>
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
  return Math.floor(t / 60) + ':' + (t % 60).toFixed(3).padStart(6, '0')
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
