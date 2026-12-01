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
