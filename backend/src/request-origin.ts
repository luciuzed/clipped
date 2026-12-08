export function acceptsWriteOrigin(
  origin: string,
  protocol: string,
  host: string,
  fetchSite: string | undefined,
  publicUrl?: string,
) {
  const from = URL.parse(origin)
  if (!from || from.origin !== origin) return false
  if (fetchSite && fetchSite !== 'same-origin') return false

  const direct = URL.parse(protocol + '://' + host)
  if (from.origin === direct?.origin) return true
  if (protocol !== 'http' || from.protocol !== 'https:') return false

  // A tunnel may terminate HTTPS and forward a different Host header.
  const httpsHost = URL.parse('https://' + host)
  const sameHost = from.host === httpsHost?.host
  const sameOrigin = fetchSite === 'same-origin'
  if (origin === publicUrl) return sameHost || sameOrigin
  return sameHost && sameOrigin
}
