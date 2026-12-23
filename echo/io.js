import {
  uid,
  unique,
  check,
  checkDraft,
  imported,
  markersFromJSON,
  validate,
  sampleName,
  cleanName,
} from './model.js'
import { formats, engine } from './engine.js'
import {
  decodeText,
  readAtm,
  readWave,
  waveBytes,
  rawStereoDsp,
  convert,
  adxBytes,
  dspBytes,
  atmBytes,
  pcmBytes,
} from './formats.js'
import { importArchive } from './cri.js'
import { compileBank, readPcm, readBank } from './bank.js'
import codecUrl from './codec.wasm?url'

export const moduleReady = fetch(codecUrl)
  .then((r) => r.arrayBuffer())
  .then((b) => WebAssembly.compile(b))
export const extension = (s) => s.split('.').at(-1).toLowerCase()
export const isProject = (s) => /\.(echoproj|sonarproj)$/i.test(s)
export const host = window.chrome?.webview
const rawExt = ['pcm', 'raw', 'pcm8', 'pcm16', 'adpcm']
export function settingsFor(files) {
  const main = files.find((f) => !/\.(aw|awb|sbb|json|txt)$/i.test(f.name)) || files[0]
  if (!main || files.some((f) => isProject(f.name))) return {}
  const ext = extension(main.name)
  if (rawExt.includes(ext))
    return {
      raw: ext === 'pcm8' ? 'Unsigned PCM8' : ext === 'adpcm' ? 'Stereo DSP ADPCM' : 'PCM16 BE',
      rate: 32000,
      channels: 1,
      frames: 0,
    }
  if (['ssm', 'wsys', 'aaf', 'rws', 'sbh', 'rit', 'shd', 'awd'].includes(ext)) return { entry: 0 }
  return {}
}
async function browserAudio(bytes) {
  const ctx = new AudioContext({ sampleRate: 48000 })
  try {
    const a = await ctx.decodeAudioData(bytes.slice().buffer)
    const channels = Math.min(2, a.numberOfChannels),
      pcm = new Int16Array(a.length * channels)
    for (let c = 0; c < channels; c++) {
      const data = a.getChannelData(c)
      for (let i = 0; i < a.length; i++)
        pcm[i * channels + c] = Math.max(-32768, Math.min(32767, Math.round(data[i] * 32768)))
    }
    return { rate: a.sampleRate, frames: a.length, channels, pcm }
  } finally {
    await ctx.close()
  }
}
export async function hash(bytes) {
  const h = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(h), (v) => v.toString(16).padStart(2, '0')).join('')
}
// A bank has one rate/layout and one payload. Keep the original file
// identities in the project and map every appended sample onto that timeline.
async function appendAudio(base, file, expected) {
  check(
    file && /\.(adx|wav)$/i.test(file.name),
    'Include the additional ADX or WAV source ' + (expected?.name || ''),
  )
  const { audio, project } = await openFiles([file])
  check(!expected || expected.sha256 === project.sourceSha256, 'Source file changed: ' + file.name)
  const part = convert(audio, base.rate, base.channels)
  const frames = base.frames + part.frames
  check(frames * base.channels * 2 <= 256 * 1024 * 1024, 'Combined audio exceeds 256 MiB')
  const pcm = new Int16Array(frames * base.channels)
  pcm.set(base.pcm)
  pcm.set(part.pcm, base.pcm.length)
  const loop = audio.loop && {
    start: base.frames + Math.round((audio.loop.start * base.rate) / audio.rate),
    end: base.frames + Math.round((audio.loop.end * base.rate) / audio.rate),
  }
  return {
    audio: { rate: base.rate, channels: base.channels, frames, pcm },
    loop,
    source: { name: file.name, sha256: project.sourceSha256 },
  }
}

export async function addSource(doc, file) {
  const project = structuredClone(doc.project)
  const sources = (project.sources ??= [])
  check(
    ![project.source, ...sources.map((s) => s.name)].some((n) => n.toLowerCase() === file.name.toLowerCase()),
    'Use a distinct source filename',
  )
  check(sources.length < 32, 'An Echo project can add up to 32 sources')
  const { audio, loop, source } = await appendAudio(doc.audio, file)
  sources.push(source)
  const sample = {
    id: uid(),
    name: unique(cleanName(file.name), project.samples),
    kind: 'range',
    start: project.frames,
    end: audio.frames,
  }
  project.samples.push(sample)
  if (loop) {
    sample.loopId = uid()
    project.samples.push({
      id: sample.loopId,
      kind: 'loop',
      name: unique(sample.name + ' loop', project.samples),
      ...loop,
    })
  }
  project.frames = audio.frames
  project.version = 2
  checkDraft(project)
  return { audio, project }
}

export async function openFiles(files, options = {}) {
  const codec = await moduleReady,
    create = () => engine(codec)
  const config = files.find((f) => isProject(f.name))
  const saved = config && JSON.parse(await config.text())
  if (config) checkDraft(saved)
  const find = (name) => files.find((f) => f.name.toLowerCase() === name?.toLowerCase())
  const file = saved
    ? find(saved.source)
    : files.find((f) => !/\.(aw|awb|sbb|json|txt)$/i.test(f.name)) || files[0]
  check(file, 'Open the project together with its source ' + (saved?.source || 'audio'))
  const name = file.name,
    ext = extension(name),
    settings = saved?.input || options
  const bytes = new Uint8Array(await file.arrayBuffer()),
    sig = decodeText(bytes, 0, 4)
  check(bytes.length > 0 && bytes.length <= 256 * 1024 * 1024, 'Choose a nonempty file under 256 MiB')
  const sha = await hash(bytes)
  if (saved?.sourceSha256)
    check(sha === saved.sourceSha256, 'Source file has changed since the project was saved')
  const pairExt =
    ext === 'acb'
      ? 'awb'
      : ['wsys', 'aaf'].includes(ext)
        ? 'aw'
        : ['rit', 'shd', 'sbh'].includes(ext)
          ? 'sbb'
          : null
  const candidates = files.filter((f) => extension(f.name) === pairExt)
  const pair =
    pairExt &&
    (find(settings.companion) ||
      find(name.replace(/\.[^.]+$/, '.' + pairExt)) ||
      (candidates.length === 1 && candidates[0]))
  const body = pair ? new Uint8Array(await pair.arrayBuffer()) : null
  if (pairExt && ext !== 'acb') check(body, 'Open the header and its .' + pairExt + ' file together')
  if (settings.companionSha256)
    check(body && (await hash(body)) === settings.companionSha256, 'Companion file missing or changed')
  let audio, project
  if (sig === 'DNB1' || sig === 'DNB2') ({ audio, project } = readBank(bytes, create(), name))
  else if (['AFS', 'AFS2', '@UTF'].includes(sig))
    ({ audio, project } = importArchive(name, bytes, body, create))
  else if (sig === 'ATM1' || sig === 'ATM2') audio = readAtm(bytes)
  else if (settings.raw) {
    const { raw, rate, channels, frames } = settings
    check(
      Number.isInteger(rate) && rate >= 5000 && rate <= 48000 && Number.isInteger(frames) && frames >= 0,
      'Check the sample rate and frame count',
    )
    if (raw === 'Stereo DSP ADPCM')
      audio = rawStereoDsp(bytes, rate, frames || Math.floor(bytes.length / 16) * 14)
    else if (raw === 'PCM16 BE') audio = readPcm(bytes, rate, channels)
    else
      audio = {
        pcm: Int16Array.from(bytes, (v) => (raw === 'Signed PCM8' ? (v << 24) >> 16 : (v - 128) * 256)),
        frames: bytes.length,
        channels: 1,
        rate,
      }
  } else if (formats[ext] || (bytes[0] === 128 && bytes[1] === 0)) {
    check(
      settings.entry == null ||
        (Number.isInteger(settings.entry) && settings.entry >= 0 && settings.entry < 65536),
      'Invalid bank entry',
    )
    audio = create().decode(bytes, formats[ext] || 2, settings.entry || 0, body)
  } else {
    if (sig === 'RIFF') audio = readWave(bytes)
    if (!audio) audio = await browserAudio(bytes)
  }
  if (saved) {
    for (const source of saved.sources || [])
      audio = (await appendAudio(audio, find(source.name), source)).audio
    check(
      saved.frames === audio.frames && saved.sampleRate === audio.rate,
      'Project duration or sample rate differs from source',
    )
    project = saved
  } else if (!project) {
    const side =
      find(name + '.loops.json') ||
      find(cleanName(name) + '.loops.json') ||
      files.find((f) => /\.txt$/i.test(f.name))
    let markers = audio.markers || [],
      active = null
    if (side)
      try {
        if (extension(side.name) === 'txt') {
          for (const row of (await side.text()).split(/\r?\n/)) {
            const [s, e, n] = row.split('\t')
            if (+e > +s)
              markers.push({ start: Math.round(s * audio.rate), end: Math.round(e * audio.rate), name: n })
          }
        } else {
          const [regions, selected] = markersFromJSON(await side.text(), audio)
          markers = markers.concat(regions)
          active = selected
        }
      } catch (e) {
        audio.warning = e.message + ' • Loaded embedded data only.'
      }
    project = imported(name, audio, markers, active)
  }
  if (!saved) validate(project)
  project.sourceSha256 = sha
  project.input = {
    ...settings,
    ...(body ? { companion: pair.name, companionSha256: await hash(body) } : {}),
  }
  return { project, audio }
}
export const exportTypes = {
  'SDK bank (.dndsound)': 'dndsound',
  'CRI ADX': 'adx',
  'Nintendo DSP mono': 'dsp',
  'PCM16 WAV': 'wav',
  'PCM8 WAV': 'wav',
  'ARAM PCM16 BE': 'pcm',
  'ARAM stereo DSP': 'adpcm',
  'ATM2 direct': 'atm',
  'ATM2 buffered': 'atm',
}
export function exportFile(project, source, options) {
  const { format, rate, layout, codec, marker } = options
  const ext = exportTypes[format]
  const channels =
    ext === 'dsp'
      ? 1
      : ext === 'adpcm' || format === 'ATM2 buffered'
        ? 2
        : layout === 'Mono'
          ? 1
          : layout === 'Stereo'
            ? 2
            : source.channels
  const audio = convert(source, rate, channels)
  const scale = (n) => Math.round((n * rate) / project.sampleRate)
  const p = {
    ...project,
    sampleRate: rate,
    frames: audio.frames,
    arrangements: project.arrangements.map((a) => ({
      ...a,
      grid: a.grid && { ...a.grid, origin: scale(a.grid.origin) },
      nodes: a.nodes.map((n) => {
        if (!n.music) return n
        const m = n.music
        return {
          ...n,
          music: {
            ...m,
            entry: scale(m.entry),
            loopStart: scale(m.loopStart),
            loopEnd: m.loopEnd == null ? undefined : scale(m.loopEnd),
            fade: m.fade ? Math.max(1, scale(m.fade)) : 0,
            cues: m.cues.map((c) => ({ ...c, frame: scale(c.frame) })),
          },
        }
      }),
    })),
    samples: project.samples.map((s) => ({ ...s, start: scale(s.start), end: scale(s.end) })),
  }
  const loop = p.samples.find((s) => s.id === marker && s.kind === 'loop')
  check(!loop || loop.start < loop.end, 'Loop is too short at this rate')
  if (ext === 'dndsound') return compileBank(p, audio, codec)
  check(rate >= 8000, 'Choose 8 kHz or higher for SDK playback')
  if (ext === 'wav') return waveBytes(audio, loop, format.includes('PCM8') ? 8 : 16)
  if (ext === 'adx') {
    if (audio.originalAdx && audio.loop?.start === loop?.start && audio.loop?.end === loop?.end)
      return audio.originalAdx
    return adxBytes(audio, loop)
  }
  if (ext === 'dsp') return dspBytes(audio, loop)
  if (ext === 'atm') return atmBytes(audio, loop, format.includes('buffered'))
  const data = ext === 'adpcm' ? dspBytes(audio, null, true) : pcmBytes(audio)
  const padded = new Uint8Array(Math.ceil(data.length / 32) * 32)
  padded.set(data)
  return padded
}
export function sidecar(p, options) {
  const scale = (n) => Math.round((n * options.rate) / p.sampleRate)
  const loops = p.samples
    .filter((s) => s.kind === 'loop')
    .map((s) => ({ name: sampleName(s), startSample: scale(s.start), endSample: scale(s.end) }))
  const marker = p.samples.find((s) => s.id === options.marker)
  return JSON.stringify(
    {
      version: 1,
      sampleRate: options.rate,
      sampleCount: scale(p.frames),
      defaultLoop: marker ? sampleName(marker) : null,
      loops,
    },
    null,
    2,
  )
}
export function saveFile(name, data) {
  const blob = new Blob([data], { type: 'application/octet-stream' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
