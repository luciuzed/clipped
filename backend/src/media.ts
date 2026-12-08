import { z } from 'zod'
import { spawn } from 'node:child_process'
import { rename, rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'

export class MediaError extends Error {}

export type Limits = { durationSeconds: number; discordBytes: number }
type Stream = {
  index: number
  codec_type: string
  width?: number
  height?: number
  sample_aspect_ratio?: string
  color_transfer?: string
  color_primaries?: string
  color_space?: string
  avg_frame_rate?: string
  side_data_list?: { rotation?: number }[]
  disposition?: { attached_pic?: number }
}
type Dimensions = { width: number; height: number }

const formats = 'mov,matroska,webm,avi,mpegts,mpeg,asf,flv,ogg,ivf,rm,mxf,nut'
export const inputOptions = [
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  formats,
  '-max_pixels',
  '67108864',
]
export const ffmpegOptions = [
  '-hide_banner',
  '-loglevel',
  'error',
  '-nostdin',
  '-y',
  '-xerror',
  '-filter_threads',
  '2',
]
export const encodeTimeout = 45 * 60_000

export function clipPaths(id: string) {
  if (!z.guid().safeParse(id).success || id !== id.toLowerCase()) throw new Error('Invalid clip ID.')
  return {
    tmp: `tmp/${id}`,
    sidecar: `tmp/${id}.json`,
    originalPath: `originals/${id}`,
    basePath: `videos/${id}.mp4`,
    discordPath: `videos/${id}-discord.mp4`,
    thumbPath: `thumbs/${id}.jpg`,
  }
}

export function run(
  command: 'ffmpeg' | 'ffprobe',
  args: string[],
  signal: AbortSignal,
  timeout: number,
  onLine?: (line: string) => void,
) {
  signal.throwIfAborted()
  return new Promise<string>((resolve, reject) => {
    const child = spawn(command, args, {
      signal,
      killSignal: 'SIGKILL',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let error: Error | undefined
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      error = new MediaError('Video processing took too long. Try uploading a shorter clip.')
      child.kill('SIGKILL')
    }, timeout)
    if (onLine) createInterface({ input: child.stdout }).on('line', onLine)
    else
      child.stdout.setEncoding('utf8').on('data', (data) => {
        stdout = (stdout + data).slice(-512 * 1024)
      })
    child.stderr.setEncoding('utf8').on('data', (data) => {
      stderr = (stderr + data).slice(-8192)
    })
    child.on('error', (cause) => {
      error ??= cause
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (signal.aborted) reject(signal.reason)
      else if (error) reject(error)
      else if (code !== 0) reject(new Error(`${command} exited with code ${code}. ${stderr.trim()}`))
      else resolve(stdout)
    })
  })
}

export async function probe(path: string, signal: AbortSignal) {
  const data = await run(
    'ffprobe',
    [
      '-v',
      'error',
      ...inputOptions,
      '-of',
      'json',
      '-show_entries',
      'format=duration:stream=index,codec_type,width,height,avg_frame_rate,sample_aspect_ratio,color_transfer,color_primaries,color_space:stream_disposition=attached_pic:stream_side_data=rotation',
      path,
    ],
    signal,
    45_000,
  )
  const result = JSON.parse(data) as { streams: Stream[]; format: { duration?: string } }
  const video = result.streams.find(
    (stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic,
  )
  const duration = Number(result.format.duration)
  if (!video?.width || !video.height || !Number.isFinite(duration) || duration <= 0) {
    throw new MediaError('Choose a video file with a readable video track and duration.')
  }
  return {
    video: { ...video, width: video.width, height: video.height },
    duration,
    audio: result.streams.some((stream) => stream.codec_type === 'audio'),
  }
}

function fit({ width, height }: Dimensions, longestSide: number): Dimensions {
  const scale = Math.min(1, longestSide / Math.max(width, height))
  const even = (pixels: number) => Math.max(2, Math.floor((pixels * scale) / 2) * 2)
  return { width: even(width), height: even(height) }
}

export async function readDiscordDimensions(dataDir: string, id: string, signal: AbortSignal) {
  const {
    video: { width, height },
  } = await probe(resolve(dataDir, clipPaths(id).discordPath), signal)
  return { width, height }
}

function displaySize(video: Stream & Dimensions) {
  const [numerator, denominator] = (video.sample_aspect_ratio ?? '').split(':').map(Number)
  const sar = numerator > 0 && denominator > 0 ? numerator / denominator : 1
  const rotation = video.side_data_list?.find((data) => typeof data.rotation === 'number')?.rotation ?? 0
  const angle = (rotation * Math.PI) / 180
  const width = video.width * sar
  const sine = Math.abs(Math.sin(angle))
  const cosine = Math.abs(Math.cos(angle))
  return { width: width * cosine + video.height * sine, height: width * sine + video.height * cosine }
}

function videoFilter(video: Stream, { width, height }: Dimensions) {
  const scale = `scale=${width}:${height},setsar=1`
  if (!['smpte2084', 'arib-std-b67'].includes(video.color_transfer ?? '')) return scale
  const primaries = new Set([
    'bt709',
    'bt470bg',
    'smpte170m',
    'bt2020',
    'smpte428',
    'smpte431',
    'smpte432',
  ])
  const matrices = new Set(['bt709', 'bt470bg', 'smpte170m', 'bt2020nc', 'bt2020c', 'ictcp'])
  let inputPrimaries = 'bt2020'
  let inputMatrix = 'bt2020nc'
  if (video.color_primaries && primaries.has(video.color_primaries))
    inputPrimaries = video.color_primaries
  if (video.color_space && matrices.has(video.color_space)) inputMatrix = video.color_space

  return (
    `${scale},zscale=pin=${inputPrimaries}:min=${inputMatrix}:t=linear:npl=100,format=gbrpf32le,` +
    'zscale=p=bt709,tonemap=tonemap=hable:desat=2,zscale=t=bt709:m=bt709:r=limited,format=yuv420p'
  )
}

export function normalizedPicture(video: Stream & Dimensions) {
  const size = fit(displaySize(video), 1920)
  return { ...size, filter: videoFilter(video, size) }
}

type EncodeOptions = {
  video: Stream
  filter: string
  audioRate: string
  frameRate: number
  rate: string[]
  maxDuration: number
  onProgressLine?: (line: string) => void
}

async function encode(input: string, output: string, signal: AbortSignal, options: EncodeOptions) {
  const { video, filter, audioRate, frameRate, rate, maxDuration, onProgressLine } = options
  await run(
    'ffmpeg',
    [
      ...ffmpegOptions,
      ...inputOptions,
      '-threads',
      '2',
      '-i',
      input,
      '-map',
      `0:${video.index}`,
      '-map',
      '0:a:0?',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-vf',
      filter,
      '-fpsmax',
      String(frameRate),
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-threads',
      '2',
      '-preset',
      'veryfast',
      ...rate,
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-b:a',
      audioRate,
      '-t',
      String(maxDuration + 1),
      '-movflags',
      '+faststart',
      ...(onProgressLine ? ['-progress', 'pipe:1', '-nostats'] : []),
      output,
    ],
    signal,
    encodeTimeout,
    onProgressLine,
  )
}

async function makeDiscordCopy(
  input: string,
  output: string,
  base: Awaited<ReturnType<typeof probe>>,
  limit: number,
  signal: AbortSignal,
) {
  const audioRate = base.audio ? 64_000 : 0
  const rate = Math.floor(((limit * 0.93 - 16_384) * 8) / base.duration - audioRate)
  if (rate < 220_000) return null
  let longestSide = 1280
  if (rate < 400_000) longestSide = 480
  else if (rate < 850_000) longestSide = 720
  const { width, height } = fit(base.video, longestSide)
  try {
    await encode(input, output, signal, {
      video: base.video,
      filter: `scale=${width}:${height},setsar=1`,
      audioRate: '64k',
      frameRate: 30,
      rate: ['-b:v', String(rate), '-maxrate', String(rate), '-bufsize', String(rate * 2)],
      maxDuration: base.duration,
    })
    return (await stat(output)).size <= limit ? { width, height } : null
  } catch {
    signal.throwIfAborted()
    return null
  }
}

export async function finishVideo(
  dataDir: string,
  convertedPath: string,
  thumbPath: string,
  discordPath: string,
  limits: Limits,
  signal: AbortSignal,
  onProgress: (percent: number) => Promise<unknown>,
) {
  const converted = resolve(dataDir, convertedPath)
  const thumbnail = resolve(dataDir, thumbPath)
  const discord = resolve(dataDir, discordPath)
  const base = await probe(converted, signal)
  if (base.duration > limits.durationSeconds + 0.15)
    throw new MediaError('This video exceeds the workspace duration limit.')
  await onProgress(92)
  await run(
    'ffmpeg',
    [
      ...ffmpegOptions,
      ...inputOptions,
      '-threads',
      '2',
      '-i',
      converted,
      '-map',
      `0:${base.video.index}`,
      '-frames:v',
      '1',
      '-c:v',
      'mjpeg',
      '-threads',
      '2',
      '-q:v',
      '3',
      '-f',
      'image2',
      '-update',
      '1',
      thumbnail,
    ],
    signal,
    60_000,
  )
  await onProgress(95)
  const { size: sizeBytes } = await stat(converted)
  const needsDiscordCopy = sizeBytes > limits.discordBytes
  let discordSize = null
  if (needsDiscordCopy) {
    discordSize = await makeDiscordCopy(converted, discord, base, limits.discordBytes, signal)
  }
  if (!discordSize) await rm(discord, { force: true })
  return {
    thumbPath,
    discordPath: discordSize ? discordPath : null,
    discordWidth: discordSize?.width ?? null,
    discordHeight: discordSize?.height ?? null,
    discordFallback: needsDiscordCopy && !discordSize,
    durationMs: Math.round(base.duration * 1000),
    sizeBytes,
    width: base.video.width,
    height: base.video.height,
  }
}

export async function processVideo(
  dataDir: string,
  limits: Limits,
  video: { id: string },
  signal: AbortSignal,
  onProgress: (percent: number) => Promise<unknown>,
) {
  signal.throwIfAborted()
  const paths = clipPaths(video.id)
  const original = resolve(dataDir, paths.originalPath)
  const converted = resolve(dataDir, paths.basePath)
  const thumbnail = resolve(dataDir, paths.thumbPath)
  const discord = resolve(dataDir, paths.discordPath)
  try {
    await stat(original)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    await rename(resolve(dataDir, paths.tmp), original)
  }
  await rm(resolve(dataDir, paths.sidecar), { force: true })
  const source = await probe(original, signal).catch((error) => {
    signal.throwIfAborted()
    if (error instanceof MediaError) throw error
    throw new MediaError('This file could not be read as a supported video.')
  })
  if (source.duration > limits.durationSeconds)
    throw new MediaError('This video exceeds the workspace duration limit.')

  let progress = 1
  let report = Promise.resolve<unknown>(undefined)
  let reportError: unknown
  await onProgress(progress)
  try {
    await encode(original, converted, signal, {
      video: source.video,
      filter: normalizedPicture(source.video).filter,
      audioRate: '128k',
      frameRate: 60,
      rate: ['-crf', '23'],
      maxDuration: limits.durationSeconds,
      onProgressLine: (line) => {
        const key = 'out_time_us='
        if (!line.startsWith(key)) return
        const percent = Math.min(
          90,
          Math.round((Number(line.slice(key.length)) / 1_000_000 / source.duration) * 90),
        )
        if (!Number.isFinite(percent) || percent <= progress) return
        progress = percent
        report = report
          .then(() => onProgress(percent))
          .catch((error) => {
            reportError = error
          })
      },
    }).finally(() => report)
    if (reportError) throw reportError
    return {
      originalPath: paths.originalPath,
      basePath: paths.basePath,
      ...(await finishVideo(
        dataDir,
        paths.basePath,
        paths.thumbPath,
        paths.discordPath,
        limits,
        signal,
        onProgress,
      )),
    }
  } catch (error) {
    await Promise.allSettled([converted, thumbnail, discord].map((file) => rm(file, { force: true })))
    throw error
  }
}
