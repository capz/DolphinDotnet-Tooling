import rendererUrl from './render.js?worker&url'
import { compileBank, ordered } from './bank.js'
import { moduleReady } from './io.js'
import { check, routeTo } from './model.js'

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
    this.ctx = this.node = this.pendingInputs = null
    this.report(null)
  }
  inputs(values) {
    this.pendingInputs = values
    this.node?.port?.postMessage(values)
  }
  volume(value) {
    if (this.gain) this.gain.gain.value = value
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
          processorOptions: { module, bytes, channels: audio.channels, index: 0, variables: values },
        }))
        // Changes made during compilation must be visible to the first decision.
        if (this.pendingInputs) node.port.postMessage(this.pendingInputs)
        const samples = ordered(p),
          history = []
        let prior = 0,
          route = []
        node.port.onmessage = ({ data: { values: v, inputs, frame, done } }) => {
          if (stopped()) return
          if (done) {
            finish()
            return
          }
          const s = samples[v[0] - 1]
          if (v[2] !== prior) {
            history.push(s)
            if (history.length > 6) history.shift()
            prior = v[2]
            route = routeTo(flow, flow.nodes[v[3]]?.id, inputs)
          }
          this.report({
            route,
            flow: flow.id,
            node: flow.nodes[v[3]]?.id,
            loop: flow.nodes[v[4]]?.id,
            completed: v[5],
            limit: v[6],
            sample: s,
            cursor: v[1],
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
        const node = (this.node = ctx.createBufferSource())
        node.buffer = buffer
        node.loop = repeat
        node.onended = finish
        node.connect(gain)
        const offset = ctx.currentTime
        const tick = () => {
          if (stopped()) return
          const time = ctx.currentTime - offset,
            f = Math.floor(time * audio.rate) % buffer.length
          const cursor = seam ? (f < edge ? end - edge + f : start + f - edge) : start + f
          this.report({
            time: cursor / audio.rate,
            cursor,
            paused: ctx.state === 'suspended',
          })
          requestAnimationFrame(tick)
        }
        node.start()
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
