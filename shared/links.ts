export function clipShareUrl(publicUrl: string, slug: string, version: number) {
  const url = new URL('/v/' + encodeURIComponent(slug), publicUrl)
  if (version > 1) url.searchParams.set('v', String(version))
  return url.toString()
}

export function needsPublicHttps(address: string) {
  const url = URL.parse(address)
  if (!url || url.protocol !== 'https:') return true
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(host)
}
