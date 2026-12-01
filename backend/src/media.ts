import { z } from 'zod'
import { spawn } from 'node:child_process'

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
