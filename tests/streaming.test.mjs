import test from "node:test"
import assert from "node:assert/strict"
import * as mod from "../gateway.middleware.js"
import {
  createSession,
  expectedShortName,
  tool,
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

test("T08: streaming tool_use starts restore the original tool name", () => {
  const session = primedSession([LONG_A])
  const shortA = expectedShortName(LONG_A)
  const event = {
    type: "content_block_start",
    index: 0,
    content_block: {
      type: "tool_use",
      id: "toolu_1",
      name: shortA,
      input: {},
    },
  }
  const out = session.event(event)
  assert.equal(out.content_block.name, LONG_A)
  assert.equal(out.content_block.id, "toolu_1")
  assert.deepEqual(session.event(event, ""), out)
})

test("streaming parallel tool starts restore each name", () => {
  const session = primedSession([LONG_A, LONG_B])
  const events = [
    {
      type: "content_block_start",
      index: 0,
      content_block: { type: "tool_use", id: "toolu_1", name: expectedShortName(LONG_A), input: {} },
    },
    {
      type: "content_block_start",
      index: 1,
      content_block: { type: "tool_use", id: "toolu_2", name: expectedShortName(LONG_B), input: {} },
    },
  ]
  assert.deepEqual(session.event(events[0]).content_block.name, LONG_A)
  assert.deepEqual(session.event(events[1]).content_block.name, LONG_B)
})

test("streaming tool_reference and tool_search_tool_result blocks are restored", () => {
  const session = primedSession([LONG_A, LONG_B])
  const direct = session.event({
    type: "content_block_start",
    index: 0,
    content_block: {
      type: "tool_reference",
      tool_name: expectedShortName(LONG_A),
    },
  })
  assert.equal(direct.content_block.tool_name, LONG_A)

  const search = session.event({
    type: "content_block_start",
    index: 1,
    content_block: {
      type: "tool_search_tool_result",
      tool_use_id: "srvtoolu_1",
      content: {
        type: "tool_search_tool_search_result",
        tool_references: [
          { type: "tool_reference", tool_name: expectedShortName(LONG_A) },
          { type: "tool_reference", tool_name: expectedShortName(LONG_B) },
        ],
      },
    },
  })
  const refs = search.content_block.content.tool_references
  assert.equal(refs[0].tool_name, LONG_A)
  assert.equal(refs[1].tool_name, LONG_B)
})

test("events not subscribed by the middleware pass through unchanged", () => {
  const session = primedSession([LONG_A])
  const delta = {
    type: "content_block_delta",
    index: 0,
    delta: { type: "input_json_delta", partial_json: "{\"name\":\"" + expectedShortName(LONG_A) + "\"}" },
  }
  assert.deepEqual(session.event(delta), delta)

  const textStart = {
    type: "content_block_start",
    index: 0,
    content_block: { type: "text", text: "hello" },
  }
  assert.deepEqual(session.event(textStart), textStart)

  const stop = { type: "message_stop" }
  assert.deepEqual(session.event(stop), stop)
})

test("streaming events without an active request mapping are unchanged", () => {
  const session = createSession(mod)
  const event = {
    type: "content_block_start",
    index: 0,
    content_block: { type: "tool_use", id: "toolu_1", name: "some_short_name", input: {} },
  }
  assert.deepEqual(session.event(event), event)
})
