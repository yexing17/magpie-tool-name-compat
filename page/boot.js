// Magpie's static page cannot fetch. Navigate the frame to the declared page service.
;(async () => {
  try {
    await magpie.ready
    const options = await magpie.options.get()
    const port = Number(options?.agentPort || 37541)
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('port')
    const target = magpie.service || `http://127.0.0.1:${port}/`
    // WebKit keeps this document when a navigation is refused; retry until the host is listening.
    const navigate = () => { location.replace(target); setTimeout(navigate, 1500) }
    navigate()
  } catch {
    document.getElementById('status').textContent = document.documentElement.lang.startsWith('zh') ?
      '无法加载设置，请重新打开插件。' : 'Could not load settings. Reopen the plugin.'
  }
})()
