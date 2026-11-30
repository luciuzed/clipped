export function acceptsWriteOrigin(
  origin: string,
  protocol: string,
  host: string,
  fetchSite: string | undefined,
  publicUrl?: string,
) {
  const from = URL.parse(origin)
  if (!from || from.origin !== origin || (fetchSite && fetchSite !== 'same-origin')) return false
  const direct = URL.parse(protocol + '://' + host)
  if (from.origin === direct?.origin) return true
  if (protocol !== 'http' || from.protocol !== 'https:') return false

  const httpsHost = URL.parse('https://' + host)
  return (
    (origin === publicUrl && (from.host === httpsHost?.host || fetchSite === 'same-origin')) ||
    (fetchSite === 'same-origin' && from.host === httpsHost?.host)
  )
}
