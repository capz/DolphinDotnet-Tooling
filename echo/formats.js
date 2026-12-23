import { check } from './model.js'
export const decodeText = (arr, at, len) => new TextDecoder().decode(arr.subarray(at, at + len)).split('\0')[0]
const put = (bytes, offset, text) => bytes.set(new TextEncoder().encode(text), offset)
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const clamp = (v) => Math.max(-32768, Math.min(32767, Math.round(v)))
const align = (n, a = 32) => Math.ceil(n / a) * a
export function pcmBytes({ pcm }, little = false) {
  const out = new Uint8Array(2 * pcm.length),
    d = view(out)
  for (let i = 0; i < pcm.length; i++) d.setInt16(i * 2, pcm[i], little)
  return out
}
export function convert(audio, rate = audio.rate, channels = audio.channels) {
  if (rate === audio.rate && channels === audio.channels) return audio
  const frames = Math.round((audio.frames * rate) / audio.rate),
    pcm = new Int16Array(frames * channels)
  const get = (i, c) => audio.pcm[i * audio.channels + (audio.channels === 1 ? 0 : c)]
  for (let i = 0; i < frames; i++) {
    const pos = (i * audio.rate) / rate,
      j = Math.floor(pos),
      k = Math.min(j + 1, audio.frames - 1),
      t = pos - j
    for (let c = 0; c < channels; c++) {
      let value = get(j, c) * (1 - t) + get(k, c) * t
      if (channels === 1 && audio.channels === 2) value = (value + get(j, 1) * (1 - t) + get(k, 1) * t) / 2
      pcm[i * channels + c] = clamp(value)
    }
  }
  return { pcm, rate, frames, channels }
}
export function waveBytes({ pcm, frames, rate, channels }, loop, bits = 16) {
  const length = (pcm.length * bits) / 8,
    b = new Uint8Array(44 + align(length, 2) + (loop ? 68 : 0)),
    d = view(b)
  const u = (at, v) => d.setUint32(at, v, true),
    w = (at, v) => d.setUint16(at, v, true)
  put(b, 0, 'RIFF')
  u(4, b.length - 8)
  put(b, 8, 'WAVEfmt ')
  u(16, 16)
  w(20, 1)
  w(22, channels)
  u(24, rate)
  u(28, (rate * channels * bits) / 8)
  w(32, (channels * bits) / 8)
  w(34, bits)
  put(b, 36, 'data')
  u(40, length)
  if (bits === 8) for (let i = 0; i < pcm.length; i++) b[i + 44] = (pcm[i] >> 8) + 128
  else b.set(pcmBytes({ pcm }, true), 44)
  if (loop) {
    const s = 44 + align(length, 2)
    put(b, s, 'smpl')
    u(s + 4, 60)
    u(s + 16, Math.round(1e9 / rate))
    u(s + 20, 60)
    u(s + 36, 1)
    u(s + 52, loop.start)
    u(s + 56, loop.end - 1)
  }
  return b
}
export function readWave(b) {
  const d = view(b),
    u = (i) => d.getUint32(i, true),
    w = (i) => d.getUint16(i, true)
  check(decodeText(b, 0, 4) === 'RIFF' && decodeText(b, 8, 4) === 'WAVE', 'Invalid WAV')
  const cues = new Map(),
    names = new Map(),
    lengths = new Map(),
    markers = []
  let rate, channels, bits, pcm, loop
  for (let j = 12; j + 8 <= b.length;) {
    const id = decodeText(b, j, 4),
      n = u(j + 4),
      k = j + 8
    check(k + n <= b.length, 'Short WAV chunk')
    if (id === 'fmt ') {
      rate = u(k + 4)
      channels = w(k + 2)
      bits = w(k + 14)
      if (w(k) !== 1 || ![8, 16].includes(bits) || ![1, 2].includes(channels) || rate > 48000 || rate < 5000)
        return null
    } else if (id === 'data') {
      check(bits && n > 0 && n % ((channels * bits) / 8) === 0, 'Incomplete WAV frames')
      pcm = new Int16Array((n * 8) / bits)
      for (let i = 0; i < pcm.length; i++)
        pcm[i] = bits === 8 ? (b[k + i] - 128) * 256 : d.getInt16(k + i * 2, true)
    } else if (id === 'smpl' && n >= 60 && u(k + 28) > 0) {
      for (let i = 0; i < Math.min(u(k + 28), Math.floor((n - 36) / 24)); i++) {
        const at = k + 36 + i * 24
        if (u(at + 4) === 0) {
          const m = { start: u(at + 8), end: u(at + 12) + 1, id: u(at) }
          loop ??= m
          markers.push(m)
        }
      }
    } else if (id === 'cue ' && n >= 4) {
      for (let i = 0; i < Math.min(u(k), Math.floor((n - 4) / 24)); i++)
        cues.set(u(k + 4 + 24 * i), u(k + 24 + 24 * i))
    } else if (id === 'LIST' && decodeText(b, k, 4) === 'adtl') {
      for (let a = k + 4; a + 12 <= k + n;) {
        const label = decodeText(b, a, 4),
          len = u(a + 4)
        check(len >= 4 && a + 8 + len <= k + n, 'Invalid WAV labels')
        if (label === 'labl') names.set(u(a + 8), decodeText(b, a + 12, len - 4))
        if (label === 'ltxt' && len >= 8) lengths.set(u(a + 8), u(a + 12))
        a += 8 + align(len, 2)
      }
    }
    j = k + align(n, 2)
  }
  check(pcm && rate, 'WAV contains no PCM audio')
  const frames = pcm.length / channels
  for (const m of markers) m.name = names.get(m.id)
  const points = [...cues].sort((a, b) => a[1] - b[1])
  points.forEach(([id, start], i) => {
    const end = lengths.has(id) ? start + lengths.get(id) : (points[i + 1]?.[1] ?? frames)
    if (end > start && !markers.some((m) => m.id === id))
      markers.push({ kind: 'range', name: names.get(id) || 'Cue ' + id, start, end })
  })
  return { rate, channels, frames, pcm, loop, markers }
}

// CRI ADX type 3, version 3. Estimate scale from residuals and then
// quantize using the reconstructed history the GameCube decoder will see.
export function adxBytes({ rate, channels, frames, pcm }, loop) {
  const blocks = Math.ceil(frames / 32),
    stride = 18 * channels
  const b = new Uint8Array(64 + blocks * stride + 18),
    d = view(b)
  b.set([128, 0, 0, 60, 3, 18, 4, channels])
  d.setUint32(8, rate)
  d.setUint32(12, frames)
  d.setUint16(16, 500)
  d.setUint16(18, 0x300)
  if (loop) {
    d.setUint16(22, 1)
    d.setUint32(24, 1)
    d.setUint32(28, loop.start)
    d.setUint32(32, 64 + Math.floor(loop.start / 32) * stride)
    d.setUint32(36, loop.end)
    d.setUint32(40, 64 + Math.ceil(loop.end / 32) * stride)
  }
  put(b, 58, '(c)CRI')
  const f = Math.fround,
    z = f(Math.cos(f((2 * Math.PI * 500) / rate))),
    a = f(Math.SQRT2 - z),
    q = f(Math.SQRT2 - 1)
  const c = f(f(a - f(Math.sqrt(f(f(a + q) * f(a - q))))) / q),
    A = Math.trunc(c * 8192),
    B = Math.trunc(f(c * c) * -4096)
  const pred = (x, y) => ((A * x) >> 12) + ((B * y) >> 12)
  for (let channel = 0; channel < channels; channel++) {
    let x = 0,
      y = 0
    for (let j = 0; j < blocks; j++) {
      let h = x,
        k = y,
        scale = 1
      const offset = 64 + j * stride + channel * 18
      const count = Math.min(32, frames - 32 * j)
      for (let i = 0; i < count; i++) {
        const v = pcm[(32 * j + i) * channels + channel],
          delta = v - pred(h, k)
        scale = Math.max(scale, Math.ceil(delta / (delta > 0 ? 7 : -8)))
        k = h
        h = v
      }
      scale = Math.min(32768, scale)
      d.setUint16(offset, scale - 1)
      for (let i = 0; i < count; i++) {
        const prediction = pred(x, y),
          v = pcm[(32 * j + i) * channels + channel]
        const n = Math.max(-8, Math.min(7, Math.round((v - prediction) / scale)))
        b[offset + 2 + (i >> 1)] |= (n & 15) << (i % 2 === 0 ? 4 : 0)
        y = x
        x = clamp(prediction + n * scale)
      }
    }
  }
  b.set([128, 1, 0, 14], b.length - 18)
  return b
}

const coefficients = [0, 0, 2048, 0, 4096, -2048, 3584, -1536, 3072, -1024, 1536, 0, 3840, -1824, 1856, -896]
const nibble = (i) => Math.floor(i / 14) * 16 + 2 + (i % 14)
export function dspBytes(audio, loop, raw = false) {
  const { rate, channels, pcm, frames } = convert(audio, audio.rate, raw ? 2 : 1)
  const first = raw ? 0 : 96,
    b = new Uint8Array(first + Math.ceil(frames / 14) * 8 * channels),
    d = view(b)
  if (!raw) {
    d.setUint32(0, frames)
    d.setUint32(4, nibble(frames - 1) + 1)
    d.setUint32(8, rate)
    d.setUint16(12, loop ? 1 : 0)
    d.setUint32(16, nibble(loop?.start ?? 0))
    d.setUint32(20, nibble((loop?.end ?? frames) - 1))
    d.setUint32(24, 2)
    coefficients.forEach((v, i) => d.setInt16(28 + i * 2, v))
  }
  const buf = new Uint8Array(8)
  for (let channel = 0; channel < channels; channel++) {
    let x = 0,
      y = 0
    for (let from = 0; from < frames; from += 14) {
      const offset = first + ((from / 14) * channels + channel) * 8
      let best = Infinity,
        bx = 0,
        by = 0
      for (let p = 0; p < 8; p++) {
        const a = coefficients[p * 2],
          c = coefficients[p * 2 + 1]
        let peak = 0,
          h = x,
          k = y
        for (let j = from; j < Math.min(from + 14, frames); j++) {
          const v = pcm[j * channels + channel]
          peak = Math.max(peak, Math.abs(v - ((a * h + c * k + 1024) >> 11)))
          k = h
          h = v
        }
        const shift = Math.max(0, Math.min(15, Math.ceil(Math.log2(peak / 7))))
        for (let scale = Math.max(0, shift - 1); scale <= shift; scale++) {
          buf.fill(0)
          buf[0] = (p << 4) | scale
          h = x
          k = y
          let cost = 0,
            lh = 0,
            lk = 0
          for (let j = 0; j < 14 && j + from < frames; j++) {
            if (from + j === loop?.start) {
              lh = h
              lk = k
            }
            const v = pcm[(from + j) * channels + channel],
              prediction = (a * h + c * k + 1024) >> 11
            const n = Math.max(-8, Math.min(7, Math.round((v - prediction) / (1 << scale))))
            buf[1 + (j >> 1)] |= (n & 15) << (j % 2 ? 0 : 4)
            k = h
            h = clamp(prediction + (n << scale))
            cost += (v - h) ** 2
          }
          if (cost < best) {
            b.set(buf, offset)
            best = cost
            bx = h
            by = k
            if (!raw && loop && loop.start >= from && loop.start < from + 14) {
              d.setUint16(68, buf[0])
              d.setInt16(70, lh)
              d.setInt16(72, lk)
            }
          }
        }
      }
      x = bx
      y = by
    }
  }
  if (!raw) d.setUint16(62, b[96])
  return b
}
export function rawStereoDsp(b, rate, frames) {
  check(frames > 0 && Math.ceil(frames / 14) * 16 <= b.length, 'Invalid DSP frame count')
  const pcm = new Int16Array(frames * 2)
  for (let c = 0; c < 2; c++) {
    let x = 0,
      y = 0
    for (let i = 0; i < frames; i++) {
      const off = Math.floor(i / 14) * 16 + 8 * c,
        h = b[off],
        p = h >> 4
      check(p < 8, 'Invalid DSP predictor')
      const code = (b[off + 1 + Math.floor((i % 14) / 2)] >> (i % 2 ? 0 : 4)) & 15
      const v = clamp(
        ((code < 8 ? code : code - 16) << (h & 15)) +
          ((x * coefficients[p * 2] + y * coefficients[p * 2 + 1] + 1024) >> 11),
      )
      pcm[2 * i + c] = v
      y = x
      x = v
    }
  }
  return { pcm, rate, frames, channels: 2 }
}
function checksum(bytes) {
  let h = 2166136261
  for (let j = bytes[3] === 50 ? 0 : 32; j < bytes.length; j++)
    if (j < 24 || j >= 28) h = Math.imul(h ^ bytes[j], 16777619) >>> 0
  return h
}
export function atmBytes(audio, loop, compressed) {
  const frames = loop?.end || audio.frames,
    channels = audio.channels
  check(
    [32000, 24000, 16000].includes(audio.rate) && frames >= 1024,
    'ATM requires 16, 24 or 32 kHz and at least 1024 frames',
  )
  const clipped = { ...audio, frames, pcm: audio.pcm.subarray(0, frames * channels) }
  const data = compressed ? dspBytes(clipped, null, true) : pcmBytes(clipped)
  check(align(data.length) <= 7 * 1024 * 1024, 'ATM exceeds 7 MiB')
  const b = new Uint8Array(32 + align(data.length)),
    d = view(b)
  ;[
    0x41544d32,
    compressed ? 2 : 1,
    audio.rate,
    compressed ? 2 : channels,
    frames,
    b.length - 32,
    0,
    loop?.start || 0,
  ].forEach((v, i) => d.setUint32(i * 4, v))
  b.set(data, 32)
  d.setUint32(24, checksum(b))
  return b
}
export function readAtm(bytes) {
  const d = view(bytes),
    w = (i) => d.getUint32(i * 4),
    rate = w(2),
    frames = w(4),
    channels = w(3)
  check(
    [0x41544d31, 0x41544d32].includes(w(0)) &&
      [1, 2].includes(w(1)) &&
      [1, 2].includes(channels) &&
      w(5) === bytes.length - 32 &&
      w(6) === checksum(bytes) &&
      w(7) < frames &&
      frames * channels * 2 <= 64 * 1024 * 1024,
    'Invalid ATM track',
  )
  let a
  if (w(1) === 2) a = rawStereoDsp(bytes.subarray(32), rate, frames)
  else {
    check(bytes.length >= 32 + frames * channels * 2, 'Short ATM data')
    const pcm = new Int16Array(frames * channels)
    for (let i = 0; i < pcm.length; i++) pcm[i] = d.getInt16(32 + 2 * i)
    a = { pcm, rate, frames, channels }
  }
  return { ...a, loop: { start: w(7), end: frames } }
}
