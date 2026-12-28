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

test("T11: concurrent sessions keep independent request mappings", () => {
  const first = createSession(mod)
  const second = createSession(mod)
  const bodyA = first.request({
    model: "test-model",
    max_tokens: 16,
    tools: [tool(LONG_A)],
  })
  const bodyB = second.request({
    model: "test-model",
    max_tokens: 16,
    tools: [tool(LONG_B)],
  })
  const shortA = bodyA.tools[0].name
  const shortB = bodyB.tools[0].name
  assert.equal(shortA, expectedShortName(LONG_A))
  assert.equal(shortB, expectedShortName(LONG_B))
  assert.notEqual(shortA, shortB)

  const responseA = first.response(toolUseResponse([shortA, shortB]))
  const responseB = second.response(toolUseResponse([shortB, shortA]))
  assert.equal(responseA.content[0].name, LONG_A)
  assert.equal(responseA.content[1].name, shortB)
  assert.equal(responseB.content[0].name, LONG_B)
  assert.equal(responseB.content[1].name, shortA)
})

test("interleaved streaming events only restore names from their own session", () => {
  const first = createSession(mod)
  const second = createSession(mod)
  first.request({ model: "test-model", max_tokens: 16, tools: [tool(LONG_A)] })
  second.request({ model: "test-model", max_tokens: 16, tools: [tool(LONG_B)] })
  const shortA = expectedShortName(LONG_A)
  const shortB = expectedShortName(LONG_B)

  const eventB = {
    type: "content_block_start",
    index: 0,
    content_block: { type: "tool_use", id: "toolu_b", name: shortB, input: {} },
  }
  const eventA = {
    type: "content_block_start",
    index: 0,
    content_block: { type: "tool_use", id: "toolu_a", name: shortA, input: {} },
  }
  assert.equal(first.event(eventB).content_block.name, shortB)
  assert.equal(second.event(eventA).content_block.name, shortA)
  assert.equal(first.event(eventA).content_block.name, LONG_A)
  assert.equal(second.event(eventB).content_block.name, LONG_B)
})

test("T16: a large request maps and restores efficiently", { timeout: 10000 }, () => {
  const prefix = "mcp__plugin_very-long-example-organization_example-service__diagnostic_operation_"
  const names = []
  for (let i = 0; i < 250; i++) names.push(prefix + String(i).padStart(4, "0"))
  for (const name of names) assert.ok(name.length > 64)

  const messages = []
  for (let i = 0; i < 400; i++) {
    const name = names[i % names.length]
    if (i % 2 === 0) {
      messages.push({
        role: "user",
        content: [{ type: "text", text: "Call " + name }],
      })
    } else {
      messages.push({
        role: "assistant",
        content: [{ type: "tool_use", id: "toolu_" + i, name, input: { i } }],
      })
    }
  }

  const started = performance.now()
  const session = createSession(mod)
  const body = session.request({
    model: "test-model",
    max_tokens: 4096,
    tools: names.map((name) => tool(name)),
    messages,
  })
  const shorts = body.tools.map((item) => item.name)
  for (const name of shorts) {
    assert.ok(name.length <= 64)
    assert.match(name, /^[A-Za-z0-9_-]{1,64}$/)
  }
  assert.equal(new Set(shorts).size, names.length)
  for (let i = 0; i < body.messages.length; i++) {
    const expected = shorts[i % names.length]
    if (i % 2 === 0) {
      assert.equal(body.messages[i].content[0].text, "Call " + names[i % names.length])
    } else {
      assert.equal(body.messages[i].content[0].name, expected)
    }
  }

  const restored = session.response(toolUseResponse(shorts.slice(0, 50)))
  assert.deepEqual(restored.content.map((item) => item.name), names.slice(0, 50))
  const elapsed = performance.now() - started
  assert.ok(elapsed < 5000, `mapping and restoring took ${elapsed.toFixed(1)}ms`)
})
