try {
  if (localStorage.getItem('clipped-theme') === 'light') document.documentElement.dataset.theme = 'light'
} catch {
  // Storage may be unavailable in a private browser session.
}
