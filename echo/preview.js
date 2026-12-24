import { inputKind, operand } from './adaptive.js'
import rendererUrl from './render.js?worker&url'
import { compileBank, ordered } from './bank.js'
import { moduleReady } from './io.js'
import { check, routeTo } from './model.js'
import { lastFrame } from './timeline.js'

// AudioWorklet fetches may bypass the desktop application's virtual host.
// Load the bundled, self-contained script in the page and hand it to the
// audio thread via a temporary URL. Vite development mode serves ES imports.
export async function registerRenderer(ctx) {
  if (import.meta.env.DEV) return ctx.audioWorklet.addModule(rendererUrl)
  const response = await fetch(rendererUrl)
  check(response.ok, 'Could not load the audio renderer')
  const url = URL.createObjectURL(new Blob([await response.text()], { type: 'text/javascript' }))
  try {
    await ctx.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export class Preview {
  constructor(status, fail) {
    this.report = status
    this.fail = fail
    this.token = 0
  }
  stop() {
    this.token++
    this.node?.port?.postMessage('stop')
    this.node?.disconnect()
    this.ctx?.close().catch(() => {})
    this.ctx = this.node = this.pendingInputs = this.flow = this.sampleSeek = null
    this.report(null)
  }
  encode(values) {
    return values.map((value, i) => operand(this.flow.variables[i], value))
  }
  inputs(values) {
    if (!this.flow) return
    const inputs = this.encode(values)
    // Send only edits. A Set on the audio thread may have changed another
    // input while its status message is still travelling to the inspector.
    if (this.node) {
      const changes = []
      for (let i = 0; i < inputs.length; i++)
        if (inputs[i] !== this.pendingInputs[i]) changes.push([i, inputs[i]])
      if (changes.length) this.node.port.postMessage(changes)
    }
    this.pendingInputs = inputs
  }
  volume(value) {
    if (this.gain) this.gain.gain.value = value
  }
  seek(frame, clip = false) {
    if (this.sampleSeek) this.sampleSeek(frame)
    else this.node?.port?.postMessage(clip ? { clip: frame } : { seek: frame })
  }
  exit() {
    this.node?.port?.postMessage('exit')
  }
  async toggle() {
    if (this.ctx?.state === 'running') await this.ctx.suspend()
    else if (this.ctx) await this.ctx.resume()
    this.report((prev) => prev && { ...prev, paused: this.ctx?.state === 'suspended' })
  }
  async play(audio, config) {
    this.stop()
    const token = this.token
    const stopped = () => token !== this.token
    const finish = () => {
      if (!stopped()) this.stop()
    }
    try {
      const ctx = (this.ctx = new AudioContext({ sampleRate: audio.rate }))
      const gain = (this.gain = ctx.createGain())
      gain.gain.value = config.volume
      gain.connect(ctx.destination)
      if (config.flow) {
        const { flow, p, values } = config
        this.flow = flow
        this.pendingInputs = this.encode(values)
        const bank = { ...p, arrangements: [flow] }
        const bytes = compileBank(bank, audio, 'PCM16', true)
        await registerRenderer(ctx)
        const module = await moduleReady
        if (stopped()) return
        check(ctx.sampleRate === audio.rate, 'This device cannot preview the source rate')
        const node = (this.node = new AudioWorkletNode(ctx, 'echo-bank', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [audio.channels],
          processorOptions: {
            module,
            bytes,
            channels: audio.channels,
            index: 0,
            variables: this.pendingInputs,
            kinds: flow.variables.map(inputKind),
          },
        }))
        const samples = ordered(p),
          history = []
        let prior = 0,
          route = []
        let error = 0,
          horizon = audio.rate * 60
        node.port.onmessage = ({
          data: { values: v, inputs, frame, duration, done, changed, jumped, error: seekError },
        }) => {
          if (stopped()) return
          if (seekError) return this.fail(new Error(seekError))
          if (v[10] && error !== v[10]) {
            error = v[10]
            this.fail(
              new Error(
                error === 3
                  ? 'Arithmetic skipped a write. Check the divisor, numeric type and target range.'
                  : error === 1
                    ? 'Check arrangement routing and decision limits'
                    : 'Audio decoder failed',
              ),
            )
          }
          const s = samples[v[0] - 1]
          const current = flow.nodes[v[3]]
          const pending = flow.nodes[v[8] - 1]
          if (inputs) {
            const changes = {}
            inputs = Array.from(inputs, (x, i) => {
              const def = flow.variables[i]
              const value = def.type === 'bool' ? !!x : def.type === 'enum' ? def.options[x].id : x
              if (changed[i]) {
                changes[def.id] = value
                this.pendingInputs[i] = x
              }
              return value
            })
            if (Object.keys(changes).length) config.onSet(changes)
          }
          if (done) return finish()
          if (jumped) history.length = 0
          if (jumped || v[2] !== prior) {
            history.push(s)
            if (history.length > 6) history.shift()
            prior = v[2]
            route = routeTo(flow, flow.nodes[v[3]]?.id, inputs)
          }
          if (!duration && frame > horizon)
            horizon = Math.min(lastFrame, Math.max(horizon * 2, frame + audio.rate * 60))
          this.report({
            horizon,
            paused: ctx.state === 'suspended',
            route,
            flow: flow.id,
            pending: pending && {
              node: pending.id,
              sample: bank.samples.find((x) => x.id === pending.sample),
              timing: current?.music?.timing,
              seconds: v[9] / audio.rate,
            },
            node: flow.nodes[v[3]]?.id,
            loop: flow.nodes[v[4]]?.id,
            completed: v[5],
            limit: v[6],
            sample: s,
            cursor: v[1],
            frame,
            duration,
            clipStart: v[11],
            clipEnd: v[12],
            time: frame / audio.rate,
            history: history.slice(),
          })
        }
        node.onprocessorerror = () => {
          if (!stopped()) {
            this.fail(new Error('Audio renderer failed'))
            finish()
          }
        }
        node.connect(gain)
      } else {
        const { start, end, repeat, seam } = config
        check(start >= 0 && end > start && end <= audio.frames, 'Select a valid interval')
        const size = end - start,
          edge = seam ? Math.min(Math.floor(audio.rate * 0.4), Math.ceil(size / 2)) : size
        const buffer = ctx.createBuffer(audio.channels, seam ? edge * 2 : size, audio.rate)
        for (let ch = 0; ch < audio.channels; ch++) {
          const data = buffer.getChannelData(ch)
          for (let j = 0; j < data.length; j++) {
            const frame = seam ? (j < edge ? end - edge + j : start + j - edge) : start + j
            data[j] = audio.pcm[frame * audio.channels + ch] / 32768
          }
        }
        let origin, first
        const tick = () => {
          if (stopped()) return
          const elapsed = first + Math.max(0, Math.round((ctx.currentTime - origin) * audio.rate))
          const f = repeat ? elapsed % buffer.length : Math.min(elapsed, buffer.length - 1)
          const cursor = seam ? (f < edge ? end - edge + f : start + f - edge) : start + f
          this.report({
            time: cursor / audio.rate,
            cursor,
            frame: cursor,
            start,
            duration: end,
            paused: ctx.state === 'suspended',
          })
          requestAnimationFrame(tick)
        }
        // Buffer sources are one-shot. Keep the decoded buffer and context
        // (including paused state), and retire the previous source before
        // starting a replacement at a frame-exact offset.
        const startAt = (offset) => {
          if (this.node) {
            this.node.onended = null
            this.node.stop()
            this.node.disconnect()
          }
          const node = (this.node = ctx.createBufferSource())
          node.buffer = buffer
          node.loop = repeat
          node.onended = () => {
            if (this.node === node) finish()
          }
          node.connect(gain)
          origin = ctx.currentTime
          first = offset
          node.start(0, offset / audio.rate)
        }
        this.sampleSeek = (frame) => {
          if (frame < start || frame >= end)
            return this.fail(new Error('Choose a time inside the playing range'))
          let offset = frame - start
          if (seam) {
            if (frame >= end - edge) offset = frame - end + edge
            else if (frame < start + edge) offset += edge
            else return this.fail(new Error('Choose a time inside the loop seam'))
          }
          startAt(offset)
        }
        startAt(0)
        tick()
      }
      await ctx.resume()
    } catch (e) {
      if (!stopped()) {
        finish()
        this.fail(e)
      }
    }
  }
}
