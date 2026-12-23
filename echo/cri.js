// CRI's ADX stream, archive directory, wave bank and cue sheet have distinct
// metadata. Never infer sequencing from directory order.
import { check, imported, unique, cleanName } from './model.js'
import { convert, decodeText } from './formats.js'

const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength)
function slice(b, at, n) {
  check(at >= 0 && n >= 0 && at + n <= b.length, 'Invalid archive offset')
  return b.subarray(at, at + n)
}
function integer(d, p, n) {
  if (n === 2) return d.getUint16(p, true)
  if (n === 4) return d.getUint32(p, true)
  check(n === 1, 'Unsupported archive index width')
  return d.getUint8(p)
}
export function archive(b) {
  const d = view(b),
    out = new Map()
  if (decodeText(b, 0, 4) === 'AFS') {
    const count = d.getUint32(4, true)
    check(count > 0 && count <= 65536 && 8 + 8 * count <= b.length, 'Invalid AFS directory')
    const dirEnd = 8 + 8 * count,
      first = d.getUint32(8, true)
    const names = dirEnd + 8 <= first && dirEnd + 8 <= b.length ? d.getUint32(dirEnd, true) : 0
    for (let i = 0; i < count; i++) {
      const off = d.getUint32(8 + 8 * i, true),
        size = d.getUint32(12 + 8 * i, true)
      if (!size) continue
      const name = names >= first && names + 48 * count <= b.length ? decodeText(b, names + i * 48, 32) : ''
      out.set(i, { bytes: slice(b, off, size), name })
    }
  } else {
    check(decodeText(b, 0, 4) === 'AFS2', 'Expected an AFS2 wave bank')
    const count = d.getUint32(8, true),
      align = d.getUint16(12, true),
      size = b[5],
      width = b[6]
    check(count > 0 && count <= 65536 && align > 0, 'Invalid AWB directory')
    const offsets = 16 + width * count
    for (let i = 0; i < count; i++) {
      const id = integer(d, 16 + i * width, width)
      const start = Math.ceil(integer(d, offsets + i * size, size) / align) * align
      const end = integer(d, offsets + (i + 1) * size, size)
      out.set(id, { bytes: slice(b, start, end - start) })
    }
  }
  return out
}

// Plain @UTF tables. Blobs are bounded views of the original file.
export function utf(b) {
  if (!b?.length) return []
  const d = view(b),
    u32 = (p) => d.getUint32(p),
    u16 = (p) => d.getUint16(p)
  check(decodeText(b, 0, 4) === '@UTF' && b.length >= 32 && u32(4) <= b.length - 8, 'Unsupported CRI table')
  const rowsAt = 8 + u16(10),
    strings = 8 + u32(12),
    data = 8 + u32(16),
    count = u32(28),
    stride = u16(26),
    cols = u16(24)
  check(
    count <= 65536 &&
      cols <= 1024 &&
      cols * count <= 2000000 &&
      rowsAt + stride * count <= strings &&
      strings <= data &&
      data <= b.length,
    'Invalid CRI table bounds',
  )
  function text(i) {
    check(i + strings < data, 'Bad CRI string offset')
    return decodeText(b, strings + i, Math.min(4096, data - strings - i))
  }
  let pos = 32
  function field(t) {
    const at = pos
    pos += [1, 1, 2, 2, 4, 4, 8, 8, 4, 8, 4, 8][t]
    switch (t) {
      case 0:
        return b[at]
      case 1:
        return d.getInt8(at)
      case 2:
        return u16(at)
      case 3:
        return d.getInt16(at)
      case 4:
        return u32(at)
      case 5:
        return d.getInt32(at)
      case 6:
        return Number(d.getBigUint64(at))
      case 7:
        return Number(d.getBigInt64(at))
      case 8:
        return d.getFloat32(at)
      case 9:
        return d.getFloat64(at)
      case 10:
        return text(u32(at))
      case 11:
        return slice(b, data + u32(at), u32(at + 4))
      default:
        throw new Error('Unsupported CRI column type')
    }
  }
  const columns = Array.from({ length: cols }, () => {
    const flags = b[pos++],
      name = text(u32(pos)),
      kind = flags & 15,
      storage = flags & 240
    pos += 4
    check([16, 48, 80].includes(storage), 'Unsupported CRI column storage')
    return { name, kind, storage, value: storage === 48 ? field(kind) : 0 }
  })
  check(pos <= rowsAt, 'Truncated CRI schema')
  return Array.from({ length: count }, (_, i) => {
    pos = rowsAt + i * stride
    const row = Object.create(null)
    for (const c of columns) row[c.name] = c.storage === 80 ? field(c.kind) : c.value
    check(pos <= rowsAt + (i + 1) * stride, 'Truncated CRI row')
    return row
  })
}

function atom(bytes, external, warnings) {
  const header = check(utf(bytes)[0], 'No CRI cue sheet')
  const internal = header.AwbFile?.length ? archive(header.AwbFile) : new Map()
  const stream = external ? archive(external) : new Map()
  const tables = {}
  for (const key of ['CueName', 'Cue', 'Waveform', 'Synth', 'Sequence', 'Track', 'TrackEvent', 'Command'])
    tables[key] = utf(header[key + 'Table'])
  const cues = new Map(tables.CueName.map((row) => [row.CueIndex, row.CueName]))
  function resolve(type, i, depth = 0) {
    check(depth < 16, 'Cyclic cue reference')
    if (type === 1) {
      const w = check(tables.Waveform[i], 'Missing waveform')
      const id = w.Id ?? (w.Streaming ? w.StreamAwbId : w.MemoryAwbId)
      return check(
        (w.Streaming ? stream : internal).get(id),
        'Missing ' + (w.Streaming ? 'external' : 'embedded') + ' wave ' + id,
      )
    }
    if (type === 2) {
      const references = tables.Synth[i]?.ReferenceItems
      check(references?.length === 4, 'Layered or randomized synth')
      return resolve(view(references).getUint16(0), view(references).getUint16(2), depth + 1)
    }
    if (type === 3) {
      const seq = tables.Sequence[i]
      check(seq?.NumTracks === 1 && seq.TrackIndex?.length >= 2, 'Multi-track sequence')
      const track = tables.Track[view(seq.TrackIndex).getUint16(0)]
      const cmd = (tables.TrackEvent.length ? tables.TrackEvent : tables.Command)[track?.EventIndex]?.Command
      check(cmd?.length, 'Missing track event')
      let target
      for (let p = 0; p + 3 <= cmd.length;) {
        const id = view(cmd).getUint16(p),
          n = cmd[p + 2]
        check(p + 3 + n <= cmd.length, 'Truncated cue command')
        if (id === 2000 || id === 2003) {
          check(!target && n >= 4, 'Multiple note events')
          target = resolve(view(cmd).getUint16(p + 3), view(cmd).getUint16(p + 5), depth + 1)
        } else if (id !== 0) throw new Error('Unsupported track command ' + id)
        p += 3 + n
      }
      return check(target, 'No playable note')
    }
    throw new Error('Unsupported cue reference ' + type)
  }
  const entries = []
  for (const [i, c] of tables.Cue.entries()) {
    const name = cues.get(i) || 'Cue ' + (c.CueId ?? i)
    try {
      entries.push({ ...resolve(c.ReferenceType, c.ReferenceIndex), name })
    } catch (e) {
      warnings.push(name + ' · ' + e.message)
    }
  }
  // Keep unreferenced streams accessible even if a cue is too complex.
  const used = new Set(entries.map((e) => e.bytes))
  for (const [label, waves] of [
    ['Memory', internal],
    ['Stream', stream],
  ])
    for (const [id, wave] of waves) if (!used.has(wave.bytes)) entries.push({ ...wave, name: label + ' ' + id })
  return entries
}

export function importArchive(name, b, external, createEngine) {
  const warnings = []
  const entries =
    decodeText(b, 0, 4) === '@UTF'
      ? atom(b, external, warnings)
      : [...archive(b)].map(([i, v]) => ({ ...v, name: v.name ? cleanName(v.name) : 'Entry ' + i }))
  const tracks = new Map(),
    valid = []
  let rate = 0,
    channels = 1,
    total = 0
  for (const entry of entries) {
    if (valid.length >= 128 || total > 64000000) {
      warnings.push('Archive exceeds editor capacity')
      break
    }
    try {
      if (!tracks.has(entry.bytes)) {
        check(entry.bytes[0] === 128 && entry.bytes[1] === 0, 'Unsupported non-ADX wave')
        const audio = createEngine().decode(entry.bytes, 2)
        total += audio.frames * audio.channels
        check(total <= 64000000 && valid.length < 128, 'Archive exceeds editor capacity')
        rate = Math.max(rate, audio.rate)
        channels = Math.max(channels, audio.channels)
        tracks.set(entry.bytes, audio)
      }
      valid.push(entry)
    } catch (e) {
      warnings.push(entry.name + ' · ' + e.message)
    }
  }
  check(valid.length, 'No playable ADX entries. ' + (warnings[0] || 'Choose an AWB companion with the ACB.'))
  let frames = 0
  for (const audio of tracks.values()) {
    audio.offset = frames
    frames += Math.round((audio.frames * rate) / audio.rate)
  }
  check(frames * channels <= 128000000, 'Combined bank is too large')
  const pcm = new Int16Array(frames * channels),
    samples = [],
    arrangements = []
  for (const audio of tracks.values()) pcm.set(convert(audio, rate, channels).pcm, audio.offset * channels)
  for (const entry of valid) {
    const audio = tracks.get(entry.bytes)
    const p = imported(entry.name + '.adx', audio)
    p.arrangements[0].name = unique(entry.name, arrangements)
    for (const s of p.samples) {
      s.name = unique((s === p.samples[0] ? entry.name : entry.name + ' ' + s.name).slice(0, 63), samples)
      for (const k of ['start', 'end']) s[k] = audio.offset + Math.round((s[k] * rate) / audio.rate)
      samples.push(s)
    }
    arrangements.push(...p.arrangements)
  }
  return {
    project: { source: name, version: 1, sampleRate: rate, frames, samples, arrangements },
    audio: {
      pcm,
      rate,
      channels,
      frames,
      warning: warnings.length ? warnings.length + ' skipped. ' + warnings.slice(0, 3).join(' • ') : '',
    },
  }
}
