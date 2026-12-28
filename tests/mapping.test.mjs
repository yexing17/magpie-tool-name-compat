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

function mapNames(options, names, overrides) {
  const session = createSession(mod, options, overrides)
  const body = { model: "test-model", max_tokens: 16, tools: names.map((name) => tool(name)) }
  return { session, body: session.request(body) }
}

test("T01: names of 63 and 64 characters are left unchanged", () => {
  const names = ["a".repeat(63), "b".repeat(64), EXACT_64]
  assert.equal(names[2].length, 64)
  const { session, body } = mapNames({}, names)
  assert.equal(session.ctx.state.toolNameCompat, undefined)
  assert.deepEqual(body.tools.map((item) => item.name), names)
})

test("T02: names over 64 characters are shortened deterministically and validly", () => {
  const names = ["a".repeat(65), LONG_A, "c".repeat(73), "d".repeat(128)]
  assert.deepEqual(names.map((name) => name.length), [65, 67, 73, 128])
  const { body } = mapNames({}, names)
  const mapped = body.tools.map((item) => item.name)
  assert.equal(new Set(mapped).size, names.length)
  for (let i = 0; i < names.length; i++) {
    assert.ok(mapped[i].length <= 64)
    assert.match(mapped[i], /^[A-Za-z0-9_-]{1,64}$/)
    assert.equal(mapped[i], expectedShortName(names[i]))
  }
})

test("T03: 67- and 70-character plugin names are shortened and 64 is kept", () => {
  assert.equal(LONG_A.length, 67)
  assert.equal(LONG_B.length, 70)
  const { body } = mapNames({}, [LONG_A, LONG_B, EXACT_64])
  assert.equal(body.tools[0].name, expectedShortName(LONG_A))
  assert.equal(body.tools[1].name, expectedShortName(LONG_B))
  assert.equal(body.tools[2].name, EXACT_64)
  assert.ok(body.tools[0].name.length <= 64)
  assert.ok(body.tools[1].name.length <= 64)
})

test("T04: many tools sharing a long prefix get distinct names", () => {
  const names = Array.from({ length: 80 }, (_, index) => LONG_A + "_operation_" + index)
  assert.ok(names.every(name => name.length > 64))
  const { body } = mapNames({}, names)
  const mapped = body.tools.map((item) => item.name)
  assert.equal(new Set(mapped).size, names.length)
  assert.deepEqual(mapped, names.map(name => expectedShortName(name)))
})

test("T05: repeated requests produce identical names", () => {
  const names = [LONG_A, LONG_B, "x".repeat(80)]
  const first = mapNames({}, names).body.tools.map((item) => item.name)
  const second = mapNames({}, names).body.tools.map((item) => item.name)
  assert.deepEqual(first, second)
})

test("a shortened name never collides with an existing short tool name", () => {
  const first = mapNames({}, [LONG_A]).body.tools[0].name
  assert.equal(first, expectedShortName(LONG_A))
  const second = mapNames({}, [LONG_A, first]).body
  const replacement = second.tools[0].name
  assert.notEqual(replacement, first)
  assert.equal(second.tools[1].name, first)
  assert.ok(replacement.length <= 64)

  const { session } = mapNames({}, [LONG_A, first])
  const body = session.request({
    model: "test-model",
    max_tokens: 16,
    tools: [tool(LONG_A), tool(first)],
  })
  const realShort = body.tools[0].name
  const event = session.event({
    type: "content_block_start",
    index: 0,
    content_block: { type: "tool_use", id: "toolu_1", name: realShort, input: {} },
  })
  assert.equal(event.content_block.name, LONG_A)

  const untouched = session.event({
    type: "content_block_start",
    index: 1,
    content_block: { type: "tool_use", id: "toolu_2", name: first, input: {} },
  })
  assert.equal(untouched.content_block.name, first)
})

test("max_length can be configured and invalid values fall back to 64", () => {
  const names = ["m".repeat(17), "m".repeat(73), "m".repeat(81)]

  const at16 = mapNames({ max_length: 16 }, names).body.tools.map((item) => item.name)
  assert.ok(at16[0].length <= 16)
  assert.ok(at16[1].length <= 16)
  assert.ok(at16[2].length <= 16)
  assert.equal(new Set(at16).size, 3)

  const at80 = mapNames({ max_length: 80 }, names).body.tools.map((item) => item.name)
  assert.equal(at80[0], names[0])
  assert.equal(at80[1], names[1])
  assert.ok(at80[2].length <= 80)
  assert.notEqual(at80[2], names[2])

  const fallback = mapNames({ max_length: 10 }, ["f".repeat(65)]).body.tools[0].name
  assert.equal(fallback, expectedShortName("f".repeat(65)))
})

test("duplicate long tool declarations share one mapping", () => {
  const { body } = mapNames({}, [LONG_A, LONG_A])
  assert.equal(body.tools[0].name, body.tools[1].name)
  assert.equal(body.tools[0].name, expectedShortName(LONG_A))
})
