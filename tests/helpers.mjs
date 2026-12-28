import { createHash } from "node:crypto"

export const LONG_A = "mcp__plugin_example-development_example-tools-lsp__code_diagnostics"
export const LONG_B = "mcp__plugin_example-development_example-tools-lsp__code_documentSymbol"
export const EXACT_64 = "mcp__plugin_example-development_example-tools-lsp__validate_code"

export function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

export function expectedShortName(name, maxLength = 64, hashLength = 12) {
  const prefixBudget = maxLength - 1 - hashLength
  const prefix = name.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, prefixBudget)
  const digest = createHash("sha256").update(name, "utf8").digest("hex")
  return prefix + "_" + digest.slice(0, hashLength)
}

export function tool(name, extra = {}) {
  return {
    name,
    description: "Test tool",
    input_schema: { type: "object", properties: {} },
    ...extra,
  }
}

export function createSession(mod, options = {}, overrides = {}) {
  let rejected = null
  const ctx = {
    protocol: "anthropic",
    agent: "claude",
    model: "test-model",
    stream: false,
    path: "/v1/messages",
    options,
    state: {},
    reject(status, message) {
      rejected = { status, message }
    },
    ...overrides,
  }
  return {
    ctx,
    get rejected() {
      return rejected
    },
    request(body) {
      const input = clone(body)
      const returned = mod.onRequest ? mod.onRequest(clone(body), ctx) : undefined
      return returned === undefined ? input : returned
    },
    event(event, wireName = event.type) {
      const input = clone(event)
      const wanted = !mod.events || mod.events.includes(wireName)
      if (!wanted || !mod.onEvent) return input
      const returned = mod.onEvent(clone(event), ctx)
      return returned === undefined ? input : returned
    },
    response(body, status = 200) {
      const input = clone(body)
      if (!mod.onResponse) return input
      ctx.status = status
      const returned = mod.onResponse(clone(body), ctx)
      return returned === undefined ? input : returned
    },
  }
}

export function toolUseResponse(names) {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "test-model",
    content: names.map((name, index) => ({
      type: "tool_use",
      id: "toolu_" + index,
      name,
      input: { index },
    })),
    stop_reason: "tool_use",
  }
}
