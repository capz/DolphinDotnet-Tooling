import { check } from './model.js'

export const formats = {
  dsp: 1,
  adx: 2,
  afc: 3,
  hps: 4,
  ssm: 5,
  ast: 6,
  wsys: 7,
  aaf: 7,
  rws: 8,
  afs: 9,
  sbh: 10,
  rit: 10,
  shd: 10,
  dtk: 11,
  awd: 12,
}
export function engine(module) {
  const wasm = new WebAssembly.Instance(module, { wasi_snapshot_preview1: { random_get: () => 52 } }).exports
  wasm._initialize()
  function reserve(n) {
    return check(wasm.reserve(n), 'Out of audio memory')
  }
  function copy(bytes) {
    if (!bytes?.length) return 0
    const ptr = reserve(bytes.length)
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes)
    return ptr
  }
  return {
    wasm,
    reserve,
    open(bytes, index) {
      check(wasm.open_bank(copy(bytes), bytes.length, index), 'Invalid Echo sound bank or arrangement')
    },
    decode(bytes, format, entry = 0, body = null) {
      const ptr = wasm.parse(copy(bytes), bytes.length, copy(body), body?.length || 0, format, entry)
      check(ptr, 'The SDK could not read this stream. Check the entry, companion file and encoding.')
      const [rate, channels, frames, has, start, end] = new Uint32Array(wasm.memory.buffer, ptr, 6)
      const size = frames * channels * 2
      check(size > 0 && size <= 256 * 1024 * 1024, 'Decoded audio exceeds 256 MiB')
      const dest = reserve(size)
      check(wasm.decode(dest) === frames, 'Audio ended early or a predictor is invalid')
      const pcm = new Int16Array(size / 2),
        data = new DataView(wasm.memory.buffer, dest, size)
      for (let i = 0; i < pcm.length; i++) pcm[i] = data.getInt16(i * 2)
      return {
        rate,
        channels,
        frames,
        pcm,
        loop: has ? { start, end } : null,
        originalAdx: format === 2 ? bytes : undefined,
      }
    },
  }
}
