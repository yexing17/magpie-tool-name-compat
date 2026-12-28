// The service document keeps the same sandboxed frame. Use Magpie's window messages
// for this plugin's own options and for live theme/visibility changes.
;(() => {
  if (window.parent === window || window.magpie) return
  const pending = new Map()
  let id = 100, themeChanged, visibilityChanged
  function call(method, params) {
    const key = ++id
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { pending.delete(key); reject(new Error('timeout')) }, 12000)
      pending.set(key, { resolve, reject, timeout })
      parent.postMessage({ magpie: 1, id: key, method, params }, '*')
    })
  }
  function paint(theme) {
    const root = document.documentElement
    root.style.colorScheme = root.dataset.theme = theme.dark ? 'dark' : 'light'
    root.lang = theme.lang || 'en'
    root.toggleAttribute('data-magpie-wall', !!theme.wall)
    for (const [name, value] of Object.entries(theme.tokens || {})) root.style.setProperty('--magpie-' + name, value)
    return theme
  }
  window.addEventListener('message', ({ source, data }) => {
    if (source !== parent || data?.magpie !== 1) return
    if (data.event === 'theme') { paint(data.data); themeChanged?.(data.data); return }
    if (data.event === 'visibility') { visibilityChanged?.(data.data?.visible); return }
    const request = pending.get(data.id)
    if (!request) return
    pending.delete(data.id)
    clearTimeout(request.timeout)
    if (data.error) request.reject(new Error(data.error))
    else request.resolve(data.result)
  })
  window.magpie = {
    ready: call('hello').then(paint),
    onTheme(fn) { themeChanged = fn },
    onVisibility(fn) { visibilityChanged = fn },
    options: { get: () => call('options.get'), set: options => call('options.set', { options }) },
  }
})()
