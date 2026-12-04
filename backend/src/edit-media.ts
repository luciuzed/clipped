import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { VideoEdit } from '@clipped/shared/types'
import {
  clipPaths,
  encodeTimeout,
  ffmpegOptions,
  finishVideo,
  inputOptions,
  MediaError,
  normalizedPicture,
  probe,
  run,
} from './media.js'
import type { Limits } from './media.js'

const audioInputOptions = ['-protocol_whitelist', 'file', '-format_whitelist', 'mp3,wav,mov,ogg']
const audioTypes = new Map([
  ['mp3', 'audio/mpeg'],
  ['wav', 'audio/wav'],
  ['mov', 'audio/mp4'],
  ['ogg', 'audio/ogg'],
])
const stereo = 'aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo'
const seconds = (number: number) => number.toFixed(6)

export function editMediaPaths(id: string, renderId: string) {
  clipPaths(id)
  clipPaths(renderId)
  return {
    outputPath: `videos/${id}/${renderId}.mp4`,
    thumbPath: `thumbs/${id}/${renderId}.jpg`,
    discordPath: `videos/${id}/${renderId}-discord.mp4`,
  }
}

export async function probeAudio(path: string, signal: AbortSignal) {
  try {
    const data = await run(
      'ffprobe',
      [
        '-v',
        'error',
        ...audioInputOptions,
        '-of',
        'json',
        '-show_entries',
        'format=duration,format_name:stream=codec_type:stream_disposition=attached_pic',
        path,
      ],
      signal,
      45_000,
    )
    const result = JSON.parse(data) as {
      format: { duration?: string; format_name?: string }
      streams: { codec_type: string; disposition?: { attached_pic?: number } }[]
    }
    const duration = Number(result.format.duration)
    const contentType = audioTypes.get(result.format.format_name?.split(',')[0] ?? '')
    if (
      contentType &&
      Number.isFinite(duration) &&
      duration > 0 &&
      result.streams.some((stream) => stream.codec_type === 'audio') &&
      !result.streams.some(
        (stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic,
      )
    ) {
      return { durationMs: Math.max(1, Math.round(duration * 1000)), contentType }
    }
  } catch {
    signal.throwIfAborted()
  }
  throw new MediaError('Choose a readable MP3, WAV, M4A, or Ogg audio file.')
}

function frameRate(value?: string) {
  const [numerator, denominator] = (value ?? '').split('/').map(Number)
  if (!(numerator > 0 && denominator > 0)) return { value: 30, filter: '30' }
  const rate = numerator / denominator
  if (rate > 60) return { value: 60, filter: '60' }
  if (rate < 24) return { value: 24, filter: '24' }
  return { value: rate, filter: `${numerator}/${denominator}` }
}

function cropFilter(picture: ReturnType<typeof normalizedPicture>, crop: VideoEdit['crop']) {
  if (!crop) return picture.filter
  const { x: left, y: top, width, height } = crop
  if (
    ![left, top, width, height].every(Number.isFinite) ||
    left < 0 ||
    top < 0 ||
    width <= 0 ||
    height <= 0 ||
    left + width > 1.000001 ||
    top + height > 1.000001
  ) {
    throw new MediaError('Select a crop inside the video frame.')
  }
  const even = (number: number) => Math.floor(number / 2) * 2
  const x = even(crop.x * picture.width)
  const y = even(crop.y * picture.height)
  const right = Math.min(picture.width, even((crop.x + crop.width) * picture.width))
  const bottom = Math.min(picture.height, even((crop.y + crop.height) * picture.height))
  if (x < 0 || y < 0 || right - x < 2 || bottom - y < 2) {
    throw new MediaError('Choose a crop that leaves at least two pixels in each direction.')
  }
  return `${picture.filter},crop=${right - x}:${bottom - y}:${x}:${y}`
}

type RenderInput = { id: string; renderId: string; edit: VideoEdit; audioPath: string | null }
type SegmentPlan = {
  start: number
  sourceLength: number
  duration: number
  frames: number
  muted: boolean
}

async function renderSegment(
  sourcePath: string,
  target: string,
  source: Awaited<ReturnType<typeof probe>>,
  segment: SegmentPlan,
  filter: string,
  rate: string,
  keepOriginalAudio: boolean,
  signal: AbortSignal,
  timeout: number,
  onLine: (line: string) => void,
) {
  const duration = seconds(segment.duration)
  const filters = [
    `[0:${source.video.index}]${filter},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop=3,fps=${rate},trim=end_frame=${segment.frames}[picture]`,
  ]
  if (keepOriginalAudio) {
    const audio = segment.muted ? 'anullsrc=r=48000:cl=stereo' : `[0:a:0]${stereo},apad`
    filters.push(`${audio},atrim=duration=${duration},asetpts=PTS-STARTPTS[sound]`)
  }
  await run(
    'ffmpeg',
    [
      ...ffmpegOptions,
      '-filter_complex_threads',
      '2',
      ...inputOptions,
      '-threads',
      '2',
      '-ss',
      seconds(segment.start),
      '-t',
      seconds(segment.sourceLength),
      '-i',
      sourcePath,
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[picture]',
      ...(keepOriginalAudio ? ['-map', '[sound]'] : []),
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-threads',
      '2',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-c:a',
      'pcm_s16le',
      '-t',
      duration,
      '-progress',
      'pipe:1',
      '-nostats',
      target,
    ],
    signal,
    timeout,
    onLine,
  )
}

async function assemble(
  manifest: string,
  target: string,
  duration: number,
  keepOriginalAudio: boolean,
  audio: VideoEdit['audio'],
  audioFile: string | null,
  signal: AbortSignal,
  timeout: number,
) {
  const filters: string[] = []
  if (keepOriginalAudio) {
    filters.push(`[0:a:0]${stereo},apad,atrim=duration=${seconds(duration)}[clipSound]`)
  }
  if (audio && audioFile) {
    filters.push(
      `[1:a:0]${stereo},volume=${audio.volume},adelay=${audio.startMs}:all=1,apad,atrim=duration=${seconds(duration)}[addedSound]`,
    )
  }
  if (filters.length === 2) {
    filters.push(
      '[clipSound][addedSound]amix=inputs=2:duration=first:normalize=0,alimiter=level=false:latency=true[mix]',
    )
  }
  let stream = '[addedSound]'
  if (filters.length > 2) stream = '[mix]'
  else if (keepOriginalAudio) stream = '[clipSound]'
  await run(
    'ffmpeg',
    [
      ...ffmpegOptions,
      '-filter_complex_threads',
      '2',
      '-protocol_whitelist',
      'file',
      '-format_whitelist',
      'concat,matroska',
      '-f',
      'concat',
      '-safe',
      '1',
      '-i',
      manifest,
      ...(audioFile ? [...audioInputOptions, '-threads', '2', '-i', audioFile] : []),
      '-map',
      '0:v:0',
      '-c:v',
      'copy',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      ...(filters.length > 0
        ? [
            '-filter_complex',
            filters.join(';'),
            '-map',
            stream,
            '-c:a',
            'aac',
            '-ac',
            '2',
            '-b:a',
            '128k',
          ]
        : []),
      '-t',
      seconds(duration),
      '-movflags',
      '+faststart',
      target,
    ],
    signal,
    timeout,
  )
}

export async function renderVideoEdit(
  dataDir: string,
  limits: Limits,
  input: RenderInput,
  signal: AbortSignal,
  onProgress: (percent: number) => Promise<unknown>,
) {
  const { id, renderId, edit, audioPath } = input
  const paths = editMediaPaths(id, renderId)
  const scratch = resolve(dataDir, 'tmp', id, renderId)
  const output = resolve(dataDir, paths.outputPath)
  const original = resolve(dataDir, clipPaths(id).originalPath)
  const deadline = Date.now() + encodeTimeout
  function timeRemaining() {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw new MediaError('Rendering took too long. Try a shorter edit.')
    return remaining
  }

  const source = await probe(original, signal)
  const rate = frameRate(source.video.avg_frame_rate)
  if (
    edit.segments.length < 1 ||
    edit.segments.length > 100 ||
    edit.segments.some(
      (segment) =>
        !Number.isSafeInteger(segment.startMs) ||
        !Number.isSafeInteger(segment.endMs) ||
        segment.startMs < 0 ||
        segment.startMs >= segment.endMs ||
        segment.endMs > source.duration * 1000 + 150,
    )
  ) {
    throw new MediaError('Choose up to 100 nonempty segments within the source video.')
  }
  const segments = edit.segments.map((segment) => {
    const sourceLength = (segment.endMs - segment.startMs) / 1000
    const frames = Math.max(1, Math.round(sourceLength * rate.value))
    return {
      start: segment.startMs / 1000,
      sourceLength,
      duration: frames / rate.value,
      frames,
      muted: segment.muted,
    }
  })
  const total = segments.reduce((sum, segment) => sum + segment.duration, 0)
  if (total > limits.durationSeconds + 1 / rate.value)
    throw new MediaError('The edit exceeds the workspace duration limit.')
  const audio = edit.audio
  if (audio && (!audioPath || audioPath !== `audio/${id}-${audio.assetId}`)) {
    throw new MediaError('Choose an audio track uploaded for this clip.')
  }
  if (audio) clipPaths(audio.assetId)
  const audioFile = audio && audioPath ? resolve(dataDir, audioPath) : null
  if (
    audio &&
    (!Number.isSafeInteger(audio.startMs) ||
      audio.startMs < 0 ||
      audio.startMs >= total * 1000 ||
      !Number.isFinite(audio.volume) ||
      audio.volume < 0 ||
      audio.volume > 2)
  ) {
    throw new MediaError('Choose an audio start time within the edit and volume between 0% and 200%.')
  }
  const keepAudio =
    source.audio && !edit.muteOriginal && !audio?.replace && segments.some((segment) => !segment.muted)
  const filter = cropFilter(normalizedPicture(source.video), edit.crop)
  let elapsed = 0
  let percent = 0
  let reports = Promise.resolve()
  let reportError: unknown
  function report(current: number) {
    if (!Number.isFinite(current) || current <= percent) return
    percent = current
    reports = reports
      .then(async () => {
        await onProgress(current)
      })
      .catch((error) => {
        reportError = error
      })
  }
  function progressLine(line: string) {
    const key = 'out_time_us='
    if (!line.startsWith(key)) return
    const rendered = Number(line.slice(key.length)) / 1_000_000
    report(Math.min(89, Math.round(((elapsed + rendered) / total) * 89)))
  }

  try {
    await Promise.all(
      [scratch, dirname(output), dirname(resolve(dataDir, paths.thumbPath))].map((dir) =>
        mkdir(dir, { recursive: true }),
      ),
    )
    report(1)
    const files: string[] = []
    // Decode one interval at a time so reordering cannot buffer the source video.
    for (const [index, segment] of segments.entries()) {
      const file = `segment-${index + 1}.mkv`
      await renderSegment(
        original,
        resolve(scratch, file),
        source,
        segment,
        filter,
        rate.filter,
        keepAudio,
        signal,
        timeRemaining(),
        progressLine,
      ).finally(() => reports)
      if (reportError) throw reportError
      elapsed += segment.duration
      files.push(`file '${file}'`, `duration ${seconds(segment.duration)}`)
    }
    const manifest = resolve(scratch, 'segments.ffconcat')
    await writeFile(manifest, ['ffconcat version 1.0', ...files, ''].join('\n'))
    await assemble(manifest, output, total, keepAudio, audio, audioFile, signal, timeRemaining())
    return {
      outputPath: paths.outputPath,
      ...(await finishVideo(
        dataDir,
        paths.outputPath,
        paths.thumbPath,
        paths.discordPath,
        limits,
        signal,
        onProgress,
      )),
    }
  } catch (error) {
    await Promise.allSettled(
      Object.values(paths).map((path) => rm(resolve(dataDir, path), { force: true })),
    )
    throw error
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}
