import { engine } from './engine.js'
import { ScoreTimeline } from './timeline.js'

// One instance per audition. The native VM produces interleaved big-endian
// PCM16 exactly as it does in the GameCube AESND callback.
class EchoRenderer extends AudioWorkletProcessor {
  constructor({ processorOptions: { module, bytes, index, channels, variables, kinds } }) {
    super()
    const codec = engine(module)
    codec.open(bytes, index)
    this.wasm = codec.wasm
    this.channels = channels
    this.ptr = codec.reserve(4096 * channels * 2)
    this.data = new DataView(this.wasm.memory.buffer)
    this.timeline = new ScoreTimeline(this.wasm, channels, kinds, variables)
    this.serial = 0
    this.variables = new Float32Array(variables)
    this.changed = new Uint8Array(variables.length)
    this.status = new Uint32Array(13)
    this.port.onmessage = ({ data }) => {
      if (data === 'stop') this.done = true
      else if (data.seek != null || data.clip != null) {
        const valid = data.seek != null ? this.timeline.jump(data.seek) : this.timeline.record(data)
        if (valid) this.report(false, true)
        else this.port.postMessage({ error: 'Outside the playable range or too many decisions to seek' })
      } else {
        this.timeline.record(data)
        if (Array.isArray(data)) for (const [i, value] of data) this.variables[i] = value
      }
    }
  }
  report(done, jumped = false) {
    const inputs = this.variables,
      changed = this.changed
    const serial = this.wasm.info(2)
    let notify = jumped || this.serial !== serial
    for (let i = 0; i < inputs.length; i++) {
      const value = this.wasm.input_value(i)
      changed[i] = Number(value !== inputs[i])
      if (changed[i]) notify = true
      inputs[i] = value
    }
    this.serial = serial
    for (let i = 0; i < this.status.length; i++) if (i !== 7) this.status[i] = this.wasm.info(i)
    this.port.postMessage({
      values: this.status,
      inputs: notify ? inputs : null,
      changed: notify ? changed : null,
      frame: this.timeline.frame,
      duration: this.timeline.duration,
      done,
      jumped,
    })
  }
  process(_, outputs) {
    if (this.done) return false
    const out = outputs[0],
      count = out[0].length
    const frames = this.timeline.render(this.ptr, count)
    for (let c = 0; c < out.length; c++) {
      for (let i = 0; i < frames; i++)
        out[c][i] = this.data.getInt16(this.ptr + (this.channels * i + c) * 2) / 32768
    }
    if (
      this.serial !== this.wasm.info(2) ||
      this.status[8] !== this.wasm.info(8) ||
      this.timeline.frame % 1024 < count ||
      frames < count
    )
      this.report(frames < count)
    return frames === count
  }
}
registerProcessor('echo-bank', EchoRenderer)
