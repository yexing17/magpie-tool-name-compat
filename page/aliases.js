(() => {
  function settings(options = {}) {
    const limit = Number(options.max_length)
    return {
      max_length: Number.isInteger(limit) && limit >= 16 && limit <= 256 ? limit : 64,
      strategy: options.strategy === "semantic" ? "semantic" : "legacy",
      agents: Array.isArray(options.agents) ? options.agents.filter(agent => typeof agent === "string" && agent) : ["claude"],
      trace: options.trace === true,
    }
  }

  function prefix(name, budget, strategy) {
    const safe = name.replace(/[^A-Za-z0-9_-]/g, "_")
    if (strategy === "legacy") return safe.slice(0, budget)
    const match = /^mcp__(.+?)__(.+)$/.exec(safe)
    if (!match) return safe.slice(-budget)
    const action = match[2]
    const server = match[1].replace(/^plugin_[^_]+_/, "")
    const space = budget - 7 - action.length
    if (space > 0) return "mcp__" + server.slice(-space) + "__" + action
    return budget > 8 ? "mcp__" + action.slice(5 - budget) : action.slice(-budget)
  }

  function allocate(names, config) {
    const reserved = new Set(names)
    const aliases = new Map()
    const limit = config.max_length
    const oversized = Array.from(reserved).filter(name => name.length > limit).sort()
    for (const name of oversized) {
      const digest = globalThis.nameCompatDigest(name)
      let alias
      for (let size = 12; size <= Math.min(64, limit - 2); size++) {
        alias = prefix(name, limit - size - 1, config.strategy) + "_" + digest.slice(0, size)
        if (!reserved.has(alias)) break
      }
      for (let attempt = 2; reserved.has(alias); attempt++) {
        const suffix = "_" + attempt
        const size = Math.min(64, limit - suffix.length - 2)
        const salted = globalThis.nameCompatDigest(name + "\0" + attempt)
        alias = prefix(name, limit - suffix.length - size - 1, config.strategy) + "_" + salted.slice(0, size) + suffix
      }
      reserved.add(alias)
      aliases.set(name, alias)
    }
    return aliases
  }

  function parseTrace(text) {
    const records = []
    for (const line of text.slice(-500000).split(/\r?\n/)) {
      const start = line.indexOf("TNC1 ")
      if (start < 0 || line.length - start > 2000) continue
      try {
        const { id, at, stage, strategy, count, sizes } = JSON.parse(line.slice(start + 5))
        if (typeof id !== "string" || !/^[a-z0-9-]{8,40}$/.test(id) ||
            !Number.isSafeInteger(at) || at <= 0 || at > 8640000000000000 ||
            !["map", "restore"].includes(stage) || !["legacy", "semantic"].includes(strategy) ||
            !Number.isSafeInteger(count) || count <= 0 || count > 1000000 ||
            !Array.isArray(sizes) || sizes.length !== Math.min(24, count) ||
            !sizes.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isSafeInteger) &&
              pair[0] > pair[1] && pair[1] >= 1 && pair[1] <= 256)) continue
        records.push({ id, at, stage, strategy, count, sizes })
      } catch {
        continue
      }
    }
    return records.slice(-500)
  }

  globalThis.nameCompat = { settings, allocate, parseTrace }
})()
