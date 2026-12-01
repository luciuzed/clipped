import { queryOptions } from '@tanstack/react-query'
import type { Workspace } from '@clipped/shared/types'

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api/' + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('The server is unreachable. Check the connection and try again.')
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new RequestError(data?.error || 'The request failed. Try again.', response.status)
  }
  return response.status === 204 ? (undefined as T) : response.json()
}
export const workspace = queryOptions({
  queryKey: ['workspace'],
  queryFn: () => request<Workspace>('workspace'),
  retry: 1,
})
