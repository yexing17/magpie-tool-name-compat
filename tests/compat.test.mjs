import test from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import * as middleware from "../gateway.middleware.js"
import { LONG_A, LONG_B, tool, toolUseResponse, createSession, expectedShortName } from "./helpers.mjs"

const semantic = { strategy: "semantic" }

function send(names, options) {
  const session = createSession(middleware, options)
  const sent = session.request({ tools: names.map(name => tool(name)) })
  return { session, aliases: sent.tools.map(entry => entry.name) }
}

test("semantic preserves the action and server, legacy is stable on upgrade", () => {
  const names = [LONG_A, LONG_B, "Read"]
  const { aliases, session } = send(names, semantic)
  assert.equal(aliases[0], "mcp__example-tools-lsp__code_diagnostics_" + expectedShortName(LONG_A).slice(-12))
  assert.match(aliases[1], /code_documentSymbol_[a-f0-9]{12}$/)
  assert.equal(aliases[2], "Read")
  assert.deepEqual(session.response(toolUseResponse(aliases)), toolUseResponse(names))
  for (const strategy of [undefined, "legacy", "unknown"]) {
    assert.equal(send(names, { strategy }).aliases[0], expectedShortName(LONG_A))
  }
})

test("semantic supports non-plugin servers, long actions and tiny budgets", () => {
  const names = ["mcp__" + "service".repeat(10) + "__get_report", "namespace_".repeat(12) + "run_report", LONG_A]
  assert.match(send(names, semantic).aliases[0], /__get_report_/)
  assert.match(send(names, semantic).aliases[1], /run_report_/)
  for (const max_length of [16, 18, 24, 35, 45, 64]) {
    const { aliases } = send(names, { ...semantic, max_length })
    assert.ok(aliases.every(alias => /^[a-zA-Z0-9_-]+$/.test(alias) && alias.length <= max_length))
    assert.deepEqual(send([...names].reverse(), { ...semantic, max_length }).aliases.reverse(), aliases)
  }
})

test("collision escalation reaches the salted alias and respects existing names", () => {
  const reserved = [12, 13, 14].map(size => expectedShortName(LONG_A, 16, size))
  const names = [LONG_A, ...reserved]
  const { session, aliases } = send(names, { max_length: 16 })
  assert.match(aliases[0], /_2$/)
  assert.ok(aliases[0].length <= 16)
  assert.deepEqual(aliases.slice(1), reserved)
  assert.deepEqual(session.response(toolUseResponse(aliases)), toolUseResponse(names))
})

test("history only, select queries, text, and opaque input remain distinct", () => {
  const session = createSession(middleware, semantic)
  const query = { query: "select:" + LONG_A }
  const history = session.request({ messages: [{ role: "assistant", content: [
    { type: "tool_use", name: "ToolSearch", input: query },
    { type: "tool_use", name: LONG_A, input: { name: LONG_A } },
  ] }] })
  const [search, call] = history.messages[0].content
  assert.deepEqual(search.input, query)
  assert.deepEqual(call.input, { name: LONG_A })
  assert.notEqual(call.name, LONG_A)
  assert.equal(session.response(toolUseResponse([call.name])).content[0].name, LONG_A)
})

test("digest matches standard vectors, boundary blocks and Unicode", () => {
  for (const text of ["", "abc", "x".repeat(55), "x".repeat(56), "x".repeat(64), "é名称🌸", "\ud800"]) {
    assert.equal(globalThis.nameCompatDigest(text), createHash("sha256").update(text).digest("hex"))
  }
})

test("traces are opt-in, redacted, and correlate only actual restores", () => {
  const lines = []
  const original = console.log
  try {
    console.log = line => lines.push(line)
    send([LONG_A], semantic)
    assert.equal(lines.length, 0)
    const { session, aliases } = send([LONG_A, "Read"], { ...semantic, trace: true })
    session.response(toolUseResponse([aliases[0], "Read", "other"]))
    assert.equal(lines.length, 2)
    assert.doesNotMatch(lines.join(""), /mcp__|Read|example|test-model|toolu_|input|diagnostics/)
    const [request, reply] = globalThis.nameCompat.parseTrace(lines.join("\n"))
    assert.equal(request.id, reply.id)
    assert.equal(request.stage, "map")
    assert.equal(reply.stage, "restore")
    assert.deepEqual(reply.sizes, [[67, aliases[0].length]])
    assert.deepEqual(globalThis.nameCompat.parseTrace("not a trace\nTNC1 {bad}"), [])
    console.log = () => { throw new Error("unavailable") }
    assert.equal(send([LONG_A], { trace: true }).aliases[0], expectedShortName(LONG_A))
  } finally {
    console.log = original
  }
})

test("trace import drops extraneous data, rejects invalid records and bounds replay", () => {
  const event = { id: "example-123", at: 1760000000000, stage: "map", strategy: "semantic", count: 1, sizes: [[67, 53]] }
  const parse = globalThis.nameCompat.parseTrace
  const line = "TNC1 " + JSON.stringify({ ...event, extra: "not displayed" })
  assert.deepEqual(parse("middleware demo [info]: " + line), [event])
  assert.deepEqual(parse(line.replace("example-123", "<script>")), [])
  assert.deepEqual(parse(line.replace("[67,53]", "[3,53]")), [])
  assert.equal(parse((line + "\n").repeat(520)).length, 500)
})
