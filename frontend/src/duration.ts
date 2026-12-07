export function durationLabel(milliseconds: number) {
  const totalSeconds = Math.floor(milliseconds / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor(totalSeconds / 60) % 60
  const seconds = String(totalSeconds % 60).padStart(2, '0')
  if (!hours) return minutes + ':' + seconds
  return hours + ':' + String(minutes).padStart(2, '0') + ':' + seconds
}
