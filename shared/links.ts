export function clipShareUrl(publicUrl: string, slug: string, version: number) {
  const url = new URL('/v/' + encodeURIComponent(slug), publicUrl)
  if (version > 1) url.searchParams.set('v', String(version))
  return url.toString()
}

export function needsPublicHttps(address: string) {
  const url = URL.parse(address)
  if (!url || url.protocol !== 'https:') return true

  let host = url.hostname.toLowerCase()
  if (host.endsWith('.')) host = host.slice(0, -1)
  if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]') return true

  // URL normalizes numeric IPv4 addresses before we check the loopback range.
  const parts = host.split('.')
  return (
    parts.length === 4 && parts[0] === '127' && parts.every((part) => Number.isInteger(Number(part)))
  )
}
