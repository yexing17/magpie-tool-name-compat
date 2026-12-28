import test from "node:test"
import assert from "node:assert/strict"
import * as mod from "../gateway.middleware.js"
import {
  createSession,
  expectedShortName,
  tool,
  LONG_A,
  LONG_B,
  EXACT_64,
} from "./helpers.mjs"

function baseRequest(extra = {}) {
  return {
    model: "test-model",
    max_tokens: 1024,
    ...extra,
  }
}

test("T06: tools, tool_choice, historical tool_use and tool_result references are all mapped", () => {
  const session = createSession(mod)
  const input = baseRequest({
    system: "System text mentions " + LONG_A,
    tools: [
      tool(LONG_A, { defer_loading: true }),
      tool(LONG_B),
      tool(EXACT_64),
    ],
    tool_choice: { type: "tool", name: LONG_A, disable_parallel_tool_use: true },
    messages: [
      {
        role: "user",
        content: [{ type: "text", text: "Please run " + LONG_A }],
      },
      {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "toolu_1",
            name: LONG_A,
            input: { name: LONG_A, nested: { tool_name: LONG_A } },
          },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "toolu_1",
            content: [
              { type: "text", text: "result text " + LONG_A },
              { type: "tool_reference", tool_name: LONG_A },
            ],
          },
          {
            type: "tool_search_tool_result",
            tool_use_id: "srvtoolu_1",
            content: {
              type: "tool_search_tool_search_result",
              tool_references: [
                { type: "tool_reference", tool_name: LONG_A },
                { type: "tool_reference", tool_name: LONG_B },
              ],
            },
          },
        ],
      },
    ],
  })
  const body = session.request(input)
  const shortA = expectedShortName(LONG_A)
  const shortB = expectedShortName(LONG_B)

  assert.equal(body.tools[0].name, shortA)
  assert.equal(body.tools[0].defer_loading, true)
  assert.equal(body.tools[1].name, shortB)
  assert.equal(body.tools[2].name, EXACT_64)
  assert.equal(body.tool_choice.name, shortA)
  assert.equal(body.tool_choice.disable_parallel_tool_use, true)
  assert.equal(body.system, input.system)

  assert.deepEqual(body.messages[0].content[0].text, input.messages[0].content[0].text)
  const toolUse = body.messages[1].content[0]
  assert.equal(toolUse.name, shortA)
  assert.deepEqual(toolUse.input, input.messages[1].content[0].input)
  assert.equal(toolUse.id, "toolu_1")

  const resultText = body.messages[2].content[0].content[0]
  assert.equal(resultText.text, "result text " + LONG_A)
  const directRef = body.messages[2].content[0].content[1]
  assert.equal(directRef.tool_name, shortA)

  const searchRefs = body.messages[2].content[1].content.tool_references
  assert.equal(searchRefs[0].tool_name, shortA)
  assert.equal(searchRefs[1].tool_name, shortB)
})

test("T07: deferred ToolSearch declarations and references are mapped", () => {
  const session = createSession(mod)
  const body = session.request(baseRequest({
    tools: [
      {
        type: "tool_search_tool_20251119",
        name: "tool_search_tool",
      },
      tool(LONG_A, { defer_loading: true }),
    ],
    messages: [
      {
        role: "user",
        content: [
          {
            type: "tool_search_tool_result",
            tool_use_id: "srvtoolu_1",
            content: {
              type: "tool_search_tool_search_result",
              tool_references: [{ type: "tool_reference", tool_name: LONG_A }],
            },
          },
        ],
      },
    ],
  }))
  assert.equal(body.tools[0].name, "tool_search_tool")
  assert.equal(body.tools[1].name, expectedShortName(LONG_A))
  assert.equal(body.tools[1].defer_loading, true)
  assert.equal(
    body.messages[0].content[0].content.tool_references[0].tool_name,
    expectedShortName(LONG_A)
  )
})

test("T12/T13: user text, system text, tool descriptions, and tool arguments are never rewritten", () => {
  const session = createSession(mod)
  const input = baseRequest({
    system: [{ type: "text", text: "Mention " + LONG_A }],
    tools: [
      tool(LONG_A, {
        description: "Describe " + LONG_A,
        input_schema: {
          type: "object",
          properties: { name: { type: "string", description: LONG_A } },
        },
      }),
    ],
    messages: [
      { role: "user", content: [{ type: "text", text: "Use " + LONG_A }] },
      {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "toolu_1",
            name: LONG_A,
            input: {
              name: LONG_A,
              nested: { tool_name: LONG_A, tool_use: { type: "tool_use", name: LONG_A } },
            },
          },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "toolu_1",
            content: "output contains " + LONG_A,
          },
        ],
      },
    ],
  })
  const body = session.request(input)
  assert.equal(body.tools[0].name, expectedShortName(LONG_A))
  assert.equal(body.tools[0].description, input.tools[0].description)
  assert.deepEqual(body.tools[0].input_schema, input.tools[0].input_schema)
  assert.deepEqual(body.system, input.system)
  assert.equal(body.messages[0].content[0].text, "Use " + LONG_A)
  assert.deepEqual(body.messages[1].content[0].input, input.messages[1].content[0].input)
  assert.equal(body.messages[2].content[0].content, "output contains " + LONG_A)
})

test("T14: requests without long tool names are passed through unchanged", () => {
  const session = createSession(mod)
  const input = baseRequest({
    tools: [tool("Read"), tool(EXACT_64)],
    messages: [{ role: "user", content: "hello" }],
  })
  const body = session.request(input)
  assert.deepEqual(body, input)
  assert.equal(session.ctx.state.toolNameCompat, undefined)
})

test("T15: non-target agents and protocols are passed through unchanged", () => {
  const input = baseRequest({ tools: [tool(LONG_A)] })

  const codex = createSession(mod, {}, { agent: "codex" })
  assert.deepEqual(codex.request(input), input)
  assert.equal(codex.ctx.state.toolNameCompat, undefined)

  const responses = createSession(mod, {}, { protocol: "responses" })
  assert.deepEqual(responses.request(input), input)
  assert.equal(responses.ctx.state.toolNameCompat, undefined)

  const disabled = createSession(mod, { agents: [] })
  assert.deepEqual(disabled.request(input), input)

  const other = createSession(mod, { agents: ["claude-desktop"] })
  assert.deepEqual(other.request(input), input)
})

test("agents option can opt another agent in explicitly", () => {
  const input = baseRequest({ tools: [tool(LONG_A)] })
  const desktop = createSession(mod, { agents: ["claude", "claude-desktop"] }, { agent: "claude-desktop" })
  const body = desktop.request(input)
  assert.equal(body.tools[0].name, expectedShortName(LONG_A))
})

test("tool_choice of other types and string content are preserved", () => {
  const session = createSession(mod)
  const input = baseRequest({
    tools: [tool(LONG_A)],
    tool_choice: { type: "auto" },
    messages: [{ role: "user", content: "plain string" }],
  })
  const body = session.request(input)
  assert.equal(body.tool_choice.type, "auto")
  assert.equal(body.tool_choice.name, undefined)
  assert.equal(body.messages[0].content, "plain string")
})
