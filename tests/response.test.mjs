import test from "node:test"
import assert from "node:assert/strict"
import * as mod from "../gateway.middleware.js"
import {
  createSession,
  expectedShortName,
  tool,
  toolUseResponse,
  LONG_A,
  LONG_B,
} from "./helpers.mjs"

function primedSession(names = [LONG_A, LONG_B]) {
  const session = createSession(mod)
  session.request({
    model: "test-model",
    max_tokens: 16,
    tools: names.map((name) => tool(name)),
  })
  return session
}

test("T09: non-streaming tool_use blocks get their original names back", () => {
  const session = primedSession()
  const shortA = expectedShortName(LONG_A)
  const shortB = expectedShortName(LONG_B)
  const response = toolUseResponse([shortA, shortB])
  response.content.splice(1, 0, { type: "text", text: "Calling tools" })
  const out = session.response(response)
  assert.equal(out.content[0].name, LONG_A)
  assert.equal(out.content[1].type, "text")
  assert.equal(out.content[1].text, "Calling tools")
  assert.equal(out.content[2].name, LONG_B)
  assert.equal(out.content[0].id, "toolu_0")
  assert.deepEqual(out.content[0].input, { index: 0 })
})

test("T10: parallel calls restore each tool to its own original name", () => {
  const session = primedSession([LONG_A, LONG_B, LONG_A])
  const response = toolUseResponse([
    expectedShortName(LONG_A),
    expectedShortName(LONG_B),
    expectedShortName(LONG_A),
  ])
  const out = session.response(response)
  assert.deepEqual(out.content.map((item) => item.name), [LONG_A, LONG_B, LONG_A])
})

test("tool_search_tool_result references are restored in non-streaming replies", () => {
  const session = primedSession()
  const shortA = expectedShortName(LONG_A)
  const shortB = expectedShortName(LONG_B)
  const response = {
    type: "message",
    role: "assistant",
    content: [
      {
        type: "tool_search_tool_result",
        tool_use_id: "srvtoolu_1",
        content: {
          type: "tool_search_tool_search_result",
          tool_references: [
            { type: "tool_reference", tool_name: shortA },
            { type: "tool_reference", tool_name: shortB },
          ],
        },
      },
    ],
  }
  const out = session.response(response)
  assert.equal(out.content[0].content.tool_references[0].tool_name, LONG_A)
  assert.equal(out.content[0].content.tool_references[1].tool_name, LONG_B)
})

test("unknown names, already original names, and unprimed sessions stay unchanged", () => {
  const session = primedSession([LONG_A])
  const shortA = expectedShortName(LONG_A)
  const response = toolUseResponse(["unknown_tool", LONG_A, shortA])
  const out = session.response(response)
  assert.deepEqual(out.content.map((item) => item.name), ["unknown_tool", LONG_A, LONG_A])

  const unprimed = createSession(mod)
  const raw = toolUseResponse(["unknown_tool", shortA])
  assert.deepEqual(unprimed.response(raw), raw)
})

test("error responses are not modified", () => {
  const session = primedSession([LONG_A])
  const shortA = expectedShortName(LONG_A)
  const errorBody = {
    type: "error",
    error: { type: "invalid_request_error", message: "bad " + shortA },
    content: [{ type: "tool_use", id: "toolu_0", name: shortA, input: {} }],
  }
  assert.deepEqual(session.response(errorBody, 400), errorBody)
})

test("responses without content arrays are passed through", () => {
  const session = primedSession([LONG_A])
  const body = { type: "message", content: "not an array" }
  assert.deepEqual(session.response(body), body)
})
