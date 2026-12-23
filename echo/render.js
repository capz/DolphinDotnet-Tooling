import { engine } from './engine.js'

// One instance per audition. The native VM produces interleaved big-endian
// PCM16 exactly as it does in the GameCube AESND callback.
class EchoRenderer extends AudioWorkletProcessor {
  constructor({ processorOptions: { module, bytes, index, channels, variables } }) {
    super()
    const codec = engine(module)
    codec.open(bytes, index)
    this.wasm = codec.wasm
    this.channels = channels
    this.ptr = codec.reserve(4096 * channels * 2)
    this.data = new DataView(this.wasm.memory.buffer)
    this.frame = 0
    this.serial = 0
    this.inputs = (values) => {
      this.variables = values
      values.forEach((v, i) => this.wasm.set_input(i, typeof v === 'boolean' ? 0 : 1, Number(v)))
    }
    this.inputs(variables)
    this.port.onmessage = (e) => {
      if (e.data === 'exit') this.wasm.info(7)
      else if (e.data === 'stop') this.done = true
      else this.inputs(e.data)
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
    if (this.serial !== serial || this.frame % 1024 === 0 || frames < count) {
      const inputs = this.serial === serial ? null : this.variables
      this.serial = serial
      const values = []
      for (let i = 0; i < 7; i++) values.push(this.wasm.info(i))
      this.port.postMessage({ values, inputs, frame: this.frame, done: frames < count })
    }
    return frames === count
  }
}
registerProcessor('echo-bank', EchoRenderer)
