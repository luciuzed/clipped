export type Viewer = { id: string; username: string; role: 'admin' | 'member' }
export type Workspace = {
  needsSetup: boolean
  allowSignups: boolean
  publicUrl: string
  user: Viewer | null
}
