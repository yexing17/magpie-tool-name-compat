(() => {
  const byId = id => document.getElementById(id)
  const all = selector => document.querySelectorAll(selector)
  const api = globalThis.nameCompat
  const bridge = window.magpie
  const examples = [
    "mcp__plugin_example-development_example-tools-lsp__code_diagnostics",
    "mcp__plugin_example-development_example-tools-lsp__code_documentSymbol",
    "mcp__plugin_documentation-suite_reference-search__find_documents_by_topic",
    "mcp__plugin_example-development_example-tools-lsp__validate_code",
    "Read",
  ]
  const words = {
    title: ["Tool Name Routing", "工具名称路由"],
    preview: ["Preview", "映射预览"], records: ["Trace replay", "追踪回放"], settings: ["Settings", "设置"],
    sim: ["Mapping preview", "模拟转换"], limit: ["Name limit", "长度上限"], semantic: ["Semantic", "语义优先"], legacy: ["Legacy", "保留前缀"],
    original: ["Original", "客户端原名"], upstream: ["Upstream", "上游别名"], return: ["Restored", "响应还原"],
    names: ["Tool names", "工具名称"], example: ["Load examples", "载入示例"], table: ["Mapping table", "映射表"],
    help: ["One name per line, up to 250 unique names. Click a row to inspect. Preview changes never affect the gateway.",
      "每行一个，最多 250 个不同名称。点击映射行查看路径。预览不会修改网关设置。"],
    filter: ["Filter names", "筛选工具名"], empty: ["No matching names", "没有匹配的工具名"],
    count: ["unique", "个不同名称"], mapped: ["shortened", "个缩短"], passed: ["unchanged", "个透传"],
    collision: ["conflicts resolved", "个冲突已处理"],
    clear: ["Clear", "清除"], load: ["Replay events", "回放事件"], imported: ["events imported", "条已导入事件"],
    intro: ["Enable trace in Settings, make a request, then run this filter locally. Paste only the TNC1 lines, never the full log.",
      "在设置中开启追踪，发起请求后在本机运行下方过滤命令。请只粘贴 TNC1 行，不要粘贴整份日志。"],
    paste: ["Filtered events", "已过滤事件"],
    partial: ["Not live. The last 500 valid events are kept in this view only. A mapping need not result in a call. Log sampling or rotation can leave gaps. Correlation IDs are local, not provider routes.",
      "非实时。仅在本页保留最近 500 条有效事件。工具声明不一定触发调用，限流和日志轮转可能造成缺失。临时关联号不是上游路由 ID。"],
    map: ["Request", "请求缩短"], restore: ["Reply", "响应还原"], invalid: ["No valid events found.", "没有识别到有效事件。"],
    more: ["More pairs omitted", "其余长度对已省略"],
    agents: ["Agents", "适用 Agent"], rules: ["Mapping rules", "映射规则"],
    selectAll: ["Select all", "全选"], selectNone: ["Clear", "清空"], refresh: ["Refresh", "刷新"],
    unverified: ["Status unknown", "状态未知"], missing: ["CLI not found", "未找到 CLI"], unknown: ["Not detected", "未检测到"],
    notSet: ["Unconfigured", "未配置"], loading: ["Reading agents from Magpie…", "正在读取 Magpie 的 Agent 列表…"],
    unavailable: ["Could not load agents. Refresh or reopen Magpie. Saved selections are unchanged.", "无法读取列表，请刷新或重新打开 Magpie。已保存的选择不受影响。"],
    emptyList: ["Magpie detected no agents.", "Magpie 尚未检测到 Agent。"],
    impact: ["Shorten long tool names on new requests from the selected agents. Clear the selection to turn mapping off.", "仅处理所选 Agent 的新请求。清空并保存即可停用工具名映射。"],
    strategy: ["Alias strategy", "别名策略"], legacyHint: ["Keep the start of the original name.", "优先保留原名开头的字符。"],
    semanticHint: ["Keep the action and server names when possible.", "优先保留操作名和服务名。"],
    logging: ["Log redacted events", "记录脱敏事件"],
    safety: ["Log timing, request IDs, strategy, stage, counts and lengths only.", "仅记录时间、临时关联号、策略、阶段、数量和长度。"],
    save: ["Save", "保存"], reset: ["Revert", "撤销更改"], saved: ["Settings saved", "设置已保存"], dirty: ["Unsaved changes", "有未保存的更改"],
    error: ["Could not read or save settings. Reopen the page and retry.", "设置读取或保存失败，请重新打开页面后重试。"],
    changed: ["Options changed elsewhere. Review the refreshed form before saving.", "设置已在其他位置更改。请核对刷新后的表单再保存。"],
    range: ["Use an integer from 16 to 256.", "请输入 16 至 256 的整数。"],
    offline: ["Preview only. Open this page in Magpie to choose agents.", "当前为独立预览，请在 Magpie 中选择 Agent。"],
    limits: ["Use at most 250 tool names, each up to 1024 characters.", "最多 250 个不同名称，每个不超过 1024 字符。"],
  }
  let chinese = navigator.language.startsWith("zh")
  let languageOverride = false
  let selected = examples[0]
  let strategy = "semantic"
  let records = []
  let rawOptions = {}
  let saved = null
  const text = key => words[key][chinese ? 1 : 0]
  function node(tag, value) {
    const element = document.createElement(tag)
    element.textContent = value
    return element
  }

  function renderPreview() {
    const names = [...new Set(byId("names").value.split(/\r?\n/).map(line => line.trim()).filter(Boolean))]
    const limit = byId("limit").valueAsNumber
    const error = !byId("limit").validity.valid ? "range" :
      names.length > 250 || names.some(name => name.length > 1024) ? "limits" : ""
    const holder = byId("mappings")
    holder.replaceChildren()
    for (const button of all("[data-strategy]")) {
      button.setAttribute("aria-pressed", String(button.dataset.strategy === strategy))
    }
    if (error) names.length = 0
    const config = api.settings({ max_length: limit, strategy })
    const mapped = api.allocate(names, config)
    const reverse = new Map()
    let conflicts = 0
    for (const [original, alias] of mapped) {
      reverse.set(alias, original)
      if (alias !== api.allocate([original], config).get(original)) conflicts++
    }
    const query = byId("filter").value.trim().toLowerCase()
    const visible = names.filter(name => (name + " " + (mapped.get(name) || "")).toLowerCase().includes(query))
    if (!visible.includes(selected)) selected = visible[0] || ""
    const alias = mapped.get(selected) || selected
    const restored = reverse.get(alias) || alias
    for (const [field, key, value] of [["original", "before", selected], ["alias", "after", alias], ["restored", "back", restored]]) {
      byId(field).textContent = value || "—"
      byId(key).textContent = value ? value.length : "—"
    }
    byId("summary").textContent = error ? text(error) : [
      `${names.length} ${text("count")}`, `${mapped.size} ${text("mapped")}`,
      `${names.length - mapped.size} ${text("passed")}`, `${conflicts} ${text("collision")}`,
    ].join("   ·   ")
    if (!visible.length) holder.append(node("p", text("empty")))
    for (const name of visible) {
      const short = mapped.get(name)
      const button = document.createElement("button")
      button.className = "mapping"
      button.setAttribute("aria-pressed", String(name === selected))
      button.append(node("code", name), node("span", short ? `${name.length} → ${short.length}` : `${name.length} =`))
      button.append(node("code", short || text("passed").replace(/^个/, "")))
      button.addEventListener("click", () => {
        selected = name
        const scroll = holder.scrollTop
        renderPreview()
        holder.scrollTop = scroll
        holder.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
      })
      holder.append(button)
    }
  }

  function renderRecords() {
    const timeline = byId("timeline")
    timeline.replaceChildren()
    byId("total").textContent = records.length ? `${records.length} ${text("imported")}` : ""
    const groups = new Map()
    for (const entry of records) {
      if (!groups.has(entry.id)) groups.set(entry.id, [])
      groups.get(entry.id).push(entry)
    }
    for (const [id, entries] of Array.from(groups).reverse()) {
      const details = document.createElement("details")
      const time = new Date(entries[0].at).toLocaleString(chinese ? "zh-CN" : "en-GB")
      const count = stage => entries.reduce((sum, event) => sum + (event.stage === stage ? event.count : 0), 0)
      details.append(node("summary", `${time}  ·  ${text(entries[0].strategy)}  ·  ${text("map")} ${count("map")}  /  ${text("restore")} ${count("restore")}`))
      details.append(node("small", id))
      for (const entry of entries) {
        const pairs = entry.sizes.map(([before, after]) => entry.stage === "map" ? `${before} → ${after}` : `${after} → ${before}`)
        if (entry.count > pairs.length) pairs.push(text("more"))
        details.append(node("p", text(entry.stage) + " · " + pairs.join("  /  ")))
      }
      timeline.append(details)
    }
  }

  let agents = []
  let selectedIds = new Set()
  let listState = 'loading'
  let busy = false
  let message = ''

  function updateControls() {
    const dirty = saved && (saved.strategy !== byId('strategy').value ||
      saved.max_length !== byId('maximum').valueAsNumber || saved.trace !== byId('logging').checked ||
      selectedIds.size !== saved.agents.length || saved.agents.some(id => !selectedIds.has(id)))
    const locked = busy || !saved || listState !== 'ready'
    const count = selectedIds.size
    byId('count').textContent = saved ? (chinese ? `已选 ${count} 个` : `${count} selected`) : ''
    byId('feedback').textContent = message ? text(message) : dirty ? text('dirty') : ''
    byId('strategyHint').textContent = text(byId('strategy').value + 'Hint')
    byId('refresh').disabled = busy || !saved || listState === 'loading'
    byId('selectAll').disabled = locked || !agents.some(a => !a.missing && !selectedIds.has(a.id))
    byId('selectNone').disabled = locked || !count
    byId('save').disabled = locked || !dirty
    byId('reset').disabled = busy || !dirty
    for (const input of all('.fields input, .fields select')) input.disabled = busy || !saved
    for (const box of all('#agents input')) {
      box.checked = selectedIds.has(box.value)
      box.disabled = locked || (box.dataset.missing === 'true' && !box.checked)
    }
  }

  function renderAgents() {
    const holder = byId('agents')
    holder.replaceChildren()
    byId('agentStatus').textContent = listState !== 'ready' ? text(listState) : agents.length ? '' : text('emptyList')
    const rows = agents.slice()
    for (const id of new Set([...(saved?.agents || []), ...selectedIds])) {
      if (!agents.some(agent => agent.id === id)) rows.push({ name: id, id, unknown: true })
    }
    for (const agent of rows) {
      const label = document.createElement('label')
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.value = agent.id
      checkbox.dataset.missing = String(!!(agent.missing || agent.unknown))
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) selectedIds.add(agent.id)
        else selectedIds.delete(agent.id)
        message = ''
        updateControls()
      })
      label.append(checkbox, node('strong', agent.name))
      const status = agent.unknown ? (listState === 'ready' ? 'unknown' : 'unverified') : agent.missing ? 'missing' : !agent.configured ? 'notSet' : ''
      if (status) label.append(node('small', text(status)))
      holder.append(label)
    }
    updateControls()
  }

  async function refresh() {
    if (!saved || busy) return
    listState = 'loading'
    renderAgents()
    try {
      const response = await fetch(new URL('agents', location.href), { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(12000) })
      if (!response.ok) throw new Error('list')
      const result = await response.json()
      if (!Array.isArray(result) || !result.every(a => a && typeof a.id === 'string' && a.id && typeof a.name === 'string')) throw new Error('agents')
      agents = result
      listState = 'ready'
    } catch {
      listState = 'unavailable'
    }
    renderAgents()
  }

  function resetForm() {
    const config = api.settings(rawOptions)
    byId('strategy').value = config.strategy
    byId('maximum').value = config.max_length
    byId('logging').checked = config.trace
    selectedIds = new Set(config.agents)
    message = ''
    renderAgents()
  }

  function translate() {
    document.documentElement.lang = chinese ? 'zh' : 'en'
    document.title = text('title')
    byId('language').textContent = chinese ? 'English' : '中文'
    for (const element of all('[data-label]')) element.textContent = text(element.dataset.label)
    byId('filter').placeholder = text('filter')
    byId('filter').setAttribute('aria-label', text('filter'))
    renderAgents()
    renderPreview()
    renderRecords()
  }

  async function save() {
    if (!saved || busy || listState !== 'ready' || !byId('maximum').reportValidity()) return
    const config = {
      strategy: byId('strategy').value, max_length: byId('maximum').valueAsNumber,
      agents: [...selectedIds], trace: byId('logging').checked,
    }
    busy = true
    updateControls()
    try {
      const latest = await bridge.options.get() || {}
      const stale = JSON.stringify(api.settings(latest)) !== JSON.stringify(saved)
      rawOptions = stale ? latest : await bridge.options.set({ ...latest, ...config })
      saved = api.settings(rawOptions)
      resetForm()
      message = stale ? 'changed' : 'saved'
    } catch {
      message = 'error'
    } finally {
      busy = false
      updateControls()
    }
  }

  for (const input of all('.fields input, .fields select')) input.oninput = () => { message = ''; updateControls() }
  byId('refresh').onclick = refresh
  byId('selectAll').onclick = () => {
    for (const agent of agents) if (!agent.missing) selectedIds.add(agent.id)
    message = ''
    updateControls()
  }
  byId('selectNone').onclick = () => { selectedIds.clear(); message = ''; updateControls() }

  for (const tab of all("[data-view]")) {
    tab.onclick = () => {
      for (const item of all("[data-view]")) {
        item.setAttribute("aria-pressed", String(item === tab))
        byId(item.dataset.view).hidden = item !== tab
      }
    }
  }
  for (const button of all("[data-strategy]")) {
    button.onclick = () => { strategy = button.dataset.strategy; renderPreview() }
  }
  for (const field of ["filter", "limit", "names"]) byId(field).oninput = renderPreview
  byId("example").onclick = () => {
    byId("names").value = examples.join("\n")
    byId("filter").value = ""
    selected = examples[0]
    renderPreview()
  }
  byId("language").onclick = () => { languageOverride = true; chinese = !chinese; translate() }
  byId("load").onclick = () => {
    records = api.parseTrace(byId("trace").value)
    byId("trace").value = ""
    renderRecords()
    if (!records.length) byId("total").textContent = text("invalid")
  }
  byId("clear").onclick = () => { records = []; byId("trace").value = ""; renderRecords() }
  byId("save").onclick = save
  byId("reset").onclick = resetForm
  byId("names").value = examples.join("\n")
  translate()
  if (bridge) {
    bridge.ready.then(async theme => {
      chinese = (theme?.lang || navigator.language).startsWith("zh")
      translate()
      rawOptions = await bridge.options.get() || {}
      saved = api.settings(rawOptions)
      resetForm()
      bridge.onTheme?.(theme => { if (!languageOverride) chinese = theme.lang?.startsWith('zh'); translate() })
      bridge.onVisibility?.(visible => { if (visible && listState !== 'loading') refresh() })
      await refresh()
    }).catch(() => {
      listState = 'error'
      renderAgents()
    })
  } else {
    listState = 'offline'
    renderAgents()
    byId('notice').hidden = false
    byId('notice').textContent = text('offline')
    document.querySelector('[data-view="preview"]').click()
  }
})()
