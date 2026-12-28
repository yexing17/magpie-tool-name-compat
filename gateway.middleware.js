import "./page/digest.js"
import "./page/aliases.js"

export const events = ["", "content_block_start", "response.output_item.added", "response.output_item.done",
  "response.created", "response.in_progress", "response.function_call_arguments.done", "response.completed", "response.incomplete", "chat.completion.chunk", "message"]

const list = value => Array.isArray(value) ? value : []
function visitBlock(block, visit) {
  if (block?.type === "tool_use") visit(block)
  if (block?.type === "tool_reference") visit(block, "tool_name")
  const entries = block?.type === "tool_result" ? block.content :
    block?.type === "tool_search_tool_result" ? block.content?.tool_references : null
  for (const entry of list(entries)) {
    if (entry?.type === "tool_reference") visit(entry, "tool_name")
  }
}

function responseItem(item, visit) {
  if (item?.type === "function_call" || item?.type === "custom_tool_call") visit(item)
  if (item?.type === "tool_search_output") responseTools(item.tools, visit)
}

function responseTools(tools, visit) {
  for (const tool of list(tools)) {
    if (tool?.type === "function" || tool?.type === "custom") visit(tool)
    if (tool?.type === "namespace") {
      for (const inner of list(tool.tools)) if (inner?.type === "function") visit(inner)
    }
  }
}

function chatMessage(message, visit, choice) {
  if (message?.function_call) visit(message.function_call, "name", `${choice}:legacy`)
  for (const call of list(message?.tool_calls)) {
    if (call?.function) visit(call.function, "name", `${choice}:${call.index ?? 0}`)
  }
}

function geminiParts(content, visit) {
  for (const part of list(content?.parts)) {
    if (part?.functionCall) visit(part.functionCall)
    if (part?.functionResponse) visit(part.functionResponse)
  }
}

function visitRequest(protocol, body, visit) {
  const choice = body.tool_choice
  switch (protocol) {
    case "anthropic":
      for (const tool of list(body.tools)) if (tool) visit(tool)
      if (choice?.type === "tool") visit(choice)
      for (const message of list(body.messages)) {
        for (const block of list(message?.content)) visitBlock(block, visit)
      }
      break
    case "responses":
      responseTools(body.tools, visit)
      responseTools([choice], visit)
      if (choice?.type === "allowed_tools") responseTools(choice.tools, visit)
      for (const item of list(body.input)) responseItem(item, visit)
      break
    case "chat":
      for (const tool of [...list(body.tools), choice, ...list(choice?.allowed_tools?.tools)]) {
        if (tool?.function) visit(tool.function)
      }
      for (const fn of list(body.functions)) if (fn) visit(fn)
      if (body.function_call) visit(body.function_call)
      for (const message of list(body.messages)) {
        chatMessage(message, visit)
        if (message?.role === "function" || message?.role === "tool") visit(message)
      }
      break
    case "gemini": {
      for (const tool of list(body.tools)) {
        for (const fn of list(tool?.functionDeclarations)) if (fn) visit(fn)
      }
      const allowed = list(body.toolConfig?.functionCallingConfig?.allowedFunctionNames)
      for (let i = 0; i < allowed.length; i++) visit(allowed, i)
      for (const content of list(body.contents)) geminiParts(content, visit)
      break
    }
  }
}

function trace(state, stage, pairs) {
  if (!state.trace || !pairs.length) return
  try {
    const sizes = pairs.slice(0, 24).map(([original, alias]) => [original.length, alias.length])
    console.log("TNC1 " + JSON.stringify({ ...state.trace, at: Date.now(), stage, count: pairs.length, sizes }))
  } catch {
    return
  }
}

export function onRequest(body, ctx) {
  if (!ctx?.state || !body) return
  const config = globalThis.nameCompat.settings(ctx.options || {})
  if (!config.agents.includes(ctx.agent)) return
  const names = new Set()
  visitRequest(ctx.protocol, body, (target, key = "name") => {
    if (typeof target[key] === "string") names.add(target[key])
  })
  const forward = globalThis.nameCompat.allocate(names, config)
  if (!forward.size) return
  const reverse = new Map()
  for (const [name, alias] of forward) reverse.set(alias, name)
  const state = { reverse }
  if (ctx.protocol === "chat") {
    state.fragments = new Map()
    state.names = names
  }
  if (config.trace) {
    state.trace = { id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12), strategy: config.strategy }
    trace(state, "map", Array.from(forward))
  }
  ctx.state.toolNameCompat = state
  visitRequest(ctx.protocol, body, (target, key = "name") => {
    if (forward.has(target[key])) target[key] = forward.get(target[key])
  })
  return body
}

function restore(body, ctx, streaming) {
  const state = ctx?.state?.toolNameCompat
  if (!state || ctx.status >= 400 || !body || body.error) return
  const restored = []
  let changed = false
  function replace(target, key = "name", slot) {
    if (!target || typeof target[key] !== "string") return
    let alias = target[key]
    if (streaming && slot !== undefined && state.fragments) {
      // Chat may split a function name over several deltas. Never delay a declared short name.
      alias = (state.fragments.get(slot) || "") + alias
      state.fragments.delete(slot)
      if (alias && !state.reverse.has(alias) && !state.names.has(alias)) {
        for (const candidate of state.reverse.keys()) {
          if (candidate.startsWith(alias)) {
            state.fragments.set(slot, alias)
            alias = ""
            break
          }
        }
      }
    }
    const original = state.reverse.get(alias)
    if (original) restored.push([original, alias])
    const value = original || alias
    if (value !== target[key]) {
      changed = true
      target[key] = value
    }
  }
  switch (ctx.protocol) {
    case "anthropic":
      if (!streaming) for (const block of list(body.content)) visitBlock(block, replace)
      if (streaming && body.type === "content_block_start") visitBlock(body.content_block, replace)
      break
    case "responses": {
      const response = streaming ? body.response : body
      if (response) {
        for (const item of list(response.output)) responseItem(item, replace)
        responseTools(response.tools, replace)
        responseTools([response.tool_choice], replace)
        if (response.tool_choice?.type === "allowed_tools") responseTools(response.tool_choice.tools, replace)
      }
      if (streaming) {
        responseItem(body.item, replace)
        if (body.type === "response.function_call_arguments.done") replace(body)
      }
      break
    }
    case "chat":
      for (const choice of list(body.choices)) chatMessage(choice?.delta || choice?.message, replace, choice?.index ?? 0)
      break
    case "gemini":
      for (const candidate of list(body.candidates)) geminiParts(candidate?.content, replace)
      break
  }
  trace(state, "restore", restored)
  if (changed) return body
}

export function onEvent(event, ctx) { return restore(event, ctx, true) }
export function onResponse(body, ctx) { return restore(body, ctx, false) }
