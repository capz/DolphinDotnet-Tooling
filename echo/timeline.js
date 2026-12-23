// The preview records control gestures at the audio thread's first unrendered
// frame. Set writes are produced by the VM itself on every traversal.
export const lastFrame = 0x7ffffffe
export class ScoreTimeline {
  constructor(wasm, channels, kinds, initial) {
    this.wasm = wasm
    this.stride = channels * 2
    this.kinds = kinds
    this.initial = initial
    this.events = []
    this.prepared = false
    this.index = this.frame = 0
    this.resetInputs()
    this.measure()
  }
  set(i, value) {
    if (!this.wasm.set_input(i, this.kinds[i], value)) throw Error('Invalid arrangement input')
  }
  resetInputs() {
    for (let i = 0; i < this.initial.length; i++) this.set(i, this.initial[i])
  }
  apply(data) {
    if (data === 'exit') this.wasm.info(7)
    else if (data.clip != null) return !!this.wasm.scrub_clip(data.clip)
    else for (const [i, value] of data) this.set(i, value)
    return true
  }
  replay(event) {
    // At an exact boundary a paused jump already shows the incoming block.
    // Apply subsequent edits to that block, including loop exit requests.
    if (event.prepared && !this.wasm.prepare_preview()) return false
    return this.apply(event.data)
  }
  record(data) {
    if (!this.apply(data)) return false
    // A new gesture after a rewind starts a new route at that point.
    this.events.length = this.index
    const prev = this.events[this.index - 1]
    if (data.clip != null && prev?.frame === this.frame && prev.data.clip != null) prev.data = data
    else {
      this.events.push({ frame: this.frame, data, prepared: this.prepared })
      this.index++
    }
    this.prepared = false
    if (this.duration || data === 'exit') this.measure()
    return true
  }
  // Estimate finite scores on a second VM. Repeating music and paths that
  // exceed the VM's work budget get an expanding time range instead.
  measure() {
    const limit = lastFrame - this.frame
    const n = this.wasm.remaining_frames(limit)
    this.duration = n >= 0 && n < limit ? this.frame + n : 0
  }
  jump(target) {
    if (
      !Number.isInteger(target) ||
      target < 0 ||
      target > lastFrame ||
      (this.duration && target >= this.duration)
    )
      return false
    const w = this.wasm
    w.swap_preview(1)
    this.resetInputs()
    let frame = 0,
      index = 0
    while (index < this.events.length && this.events[index].frame <= target) {
      const e = this.events[index++]
      if (w.skip_frames(e.frame - frame) !== e.frame - frame || !this.replay(e)) {
        w.swap_preview(0)
        return false
      }
      frame = e.frame
    }
    if (w.skip_frames(target - frame) !== target - frame || !w.prepare_preview()) {
      w.swap_preview(0)
      return false
    }
    this.index = index
    this.prepared = true
    this.frame = target
    return true
  }
  render(ptr, count) {
    this.prepared = false
    let written = 0
    while (written < count) {
      const event = this.events[this.index]
      if (event && event.frame <= this.frame) {
        this.replay(event)
        this.index++
        continue
      }
      const n = event ? Math.min(count - written, event.frame - this.frame) : count - written
      const frames = this.wasm.render(ptr + written * this.stride, n)
      this.frame += frames
      written += frames
      if (frames < n) break
    }
    return written
  }
}

export function parsePosition(text, rate) {
  const s = text.trim()
  if (/^\d+f$/i.test(s)) return Number(s.slice(0, -1))
  const match = /^(?:(\d+):)?(\d+(?:\.\d+)?|\.\d+)$/.exec(s)
  if (!match || (match[1] && +match[2] >= 60)) return NaN
  return Math.round((Number(match[1] || 0) * 60 + Number(match[2])) * rate)
}
