import { engine } from './engine.js'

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
    this.frame = 0
    this.serial = 0
    this.variables = new Float32Array(variables.length)
    this.changed = new Uint8Array(variables.length)
    this.status = new Uint32Array(11)
    const set = (i, value) => {
      if (!this.wasm.set_input(i, kinds[i], value)) throw Error('Invalid arrangement input')
      this.variables[i] = value
    }
    variables.forEach((value, i) => set(i, value))
    this.port.onmessage = (e) => {
      if (e.data === 'exit') this.wasm.info(7)
      else if (e.data === 'stop') this.done = true
      else for (const [i, value] of e.data) set(i, value)
    }
  }
  process(_, outputs) {
    if (this.done) return false
    const out = outputs[0],
      count = out[0].length
    const frames = this.wasm.render(this.ptr, count)
    for (let c = 0; c < out.length; c++) {
      for (let i = 0; i < frames; i++)
        out[c][i] = this.data.getInt16(this.ptr + (this.channels * i + c) * 2) / 32768
    }
    this.frame += frames
    const serial = this.wasm.info(2)
    if (
      this.serial !== serial ||
      this.status[8] !== this.wasm.info(8) ||
      this.frame % 1024 === 0 ||
      frames < count
    ) {
      const inputs = this.variables
      const changed = this.changed
      let notify = this.serial !== serial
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
        frame: this.frame,
        done: frames < count,
      })
    }
    return frames === count
  }
}
registerProcessor('echo-bank', EchoRenderer)
