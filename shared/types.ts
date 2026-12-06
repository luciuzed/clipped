export type Viewer = { id: string; username: string; role: 'admin' | 'member' }
export type Workspace = { needsSetup: boolean; allowSignups: boolean; publicUrl: string; user: Viewer | null }

export type Clip = {
  id: string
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
