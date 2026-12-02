export type Viewer = { id: string; username: string; role: 'admin' | 'member' }
export type Workspace = {
  needsSetup: boolean
  allowSignups: boolean
  publicUrl: string
  user: Viewer | null
}

export type Clip = {
  id: string
  slug: string
  version: number
  access: 'link' | 'private'
  groupId: string | null
  editStatus: 'idle' | 'rendering' | 'failed'
  title: string
  description: string
  sourceFilename: string
  sourceSize: number
  sourceModified: number
  uploadedBytes: number
  status: 'uploading' | 'processing' | 'ready' | 'failed'
  progress: number
  error: string | null
  durationMs: number | null
  sizeBytes: number | null
  width: number | null
  height: number | null
  discordFallback: boolean
  createdAt: string
}

export type WatchClip = {
  slug: string
  title: string
  description: string
  uploader: string
  createdAt: string
  status: Clip['status']
  shareUrl: string | null
  videoUrl: string | null
  thumbnailUrl: string | null
  durationMs: number | null
  width: number | null
  height: number | null
  group?: { slug: string; name: string; clips: GroupClip[] }
}

export type GroupSummary = {
  id: string
  slug: string
  name: string
  access: 'private' | 'public'
  clipCount: number
  hiddenCount: number
  createdAt: string
}

export type GroupClip = Pick<
  Clip,
  'id' | 'slug' | 'title' | 'status' | 'access' | 'version' | 'durationMs'
> & {
  thumbnailUrl: string | null
  watchUrl: string | null
}
export type GroupDetail = GroupSummary & { clips: GroupClip[] }
export type PublicGroup = { slug: string; name: string; uploader: string; clips: GroupClip[] }

export type VideoEdit = {
  segments: { startMs: number; endMs: number; muted: boolean }[]
  crop: { x: number; y: number; width: number; height: number } | null
  audio: { assetId: string; startMs: number; volume: number; replace: boolean } | null
  muteOriginal: boolean
}

export type AudioAsset = { id: string; filename: string; durationMs: number }
export type EditorClip = {
  id: string
  title: string
  outputVersion: number
  sourceDurationMs: number
  sourceWidth: number
  sourceHeight: number
  status: Clip['editStatus']
  progress: number
  error: string | null
  edit: VideoEdit | null
  pending: VideoEdit | null
  audioAssets: AudioAsset[]
}
