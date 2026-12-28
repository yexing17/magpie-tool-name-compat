import test from "node:test"
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout as delay } from "node:timers/promises"
import { LONG_A, tool, toolUseResponse } from "./helpers.mjs"
import "../page/aliases.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const loopback = "127.0.0.1"

async function listen(server) {
  server.listen(0, loopback)
  await once(server, "listening")
  return loopback + ":" + server.address().port
}

test("strict local upstream: control, JSON and named/unnamed SSE through Magpie", async context => {
  const home = mkdtempSync(join(tmpdir(), "tool-name-test-"))
  const received = []
  const upstream = createServer(async (request, response) => {
    response.setHeader("Content-Type", "application/json")
    if (request.method !== "POST") return response.end('{"data":[]}')
    let raw = ""
    for await (const chunk of request) raw += chunk
    const body = JSON.parse(raw)
    const name = body.tools?.[0]?.name || body.tools?.[0]?.function?.name
    received.push(name)
    if (!name || name.length > 64) {
      response.statusCode = 400
      return response.end('{"type":"error","error":{"type":"invalid_request_error","message":"tool exceeds 64 characters"}}')
    }
    if (request.url.endsWith('/responses') || request.url.endsWith('/chat/completions')) {
      const responses = request.url.endsWith('/responses')
      const item = { id: 'fc_1', type: 'function_call', call_id: 'call_1', name, arguments: '{}' }
      const call = { id: 'call_1', type: 'function', function: { name, arguments: '{}' } }
      const message = { role: 'assistant', tool_calls: [call] }
      const result = responses ? { id: 'resp_1', object: 'response', status: 'completed', output: [item] } :
        { id: 'chatcmpl-1', object: 'chat.completion', choices: [{ index: 0, message, finish_reason: 'tool_calls' }] }
      if (!body.stream) return response.end(JSON.stringify(result))
      response.setHeader('Content-Type', 'text/event-stream')
      const chunks = responses ? [
        { type: 'response.output_item.added', output_index: 0, item },
        { type: 'response.output_item.done', output_index: 0, item },
        { type: 'response.completed', response: result },
      ] : [{ object: 'chat.completion.chunk', choices: [{ index: 0, delta: message, finish_reason: 'tool_calls' }] }]
      for (const chunk of chunks) {
        if (responses) response.write(`event: ${chunk.type}\n`)
        response.write(`data: ${JSON.stringify(chunk)}\n\n`)
      }
      return response.end(responses ? '' : 'data: [DONE]\n\n')
    }
    const reply = toolUseResponse([name])
    if (!body.stream) return response.end(JSON.stringify(reply))
    response.setHeader("Content-Type", "text/event-stream")
    const events = [
      { type: "message_start", message: { ...reply, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 0 } } },
      { type: "content_block_start", index: 0, content_block: reply.content[0] },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 5 } },
      { type: "message_stop" },
    ]
    for (const event of events) {
      if (body.messages[0].content !== "unnamed") response.write(`event: ${event.type}\n`)
      response.write(`data: ${JSON.stringify(event)}\n\n`)
    }
    response.end()
  })
  let gateway
  let logs = ""
  context.after(async () => {
    if (gateway?.exitCode === null && gateway.signalCode === null) {
      const closed = once(gateway, "close")
      gateway.kill()
      const timer = setTimeout(() => gateway.kill("SIGKILL"), 4000)
      await closed
      clearTimeout(timer)
    }
    upstream.close()
    rmSync(home, { recursive: true, force: true })
  })
  const target = await listen(upstream)
  const reservation = createServer()
  const address = await listen(reservation)
  reservation.close()
  const env = {
    PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: join(home, ".config"), XDG_CACHE_HOME: join(home, ".cache"),
    MAGPIE_ADDR: address, MAGPIE_NO_ACCOUNTS: "1", MAGPIE_PLUGIN_MARKET: "off", DO_NOT_TRACK: "1",
  }
  // Reuse installed executables in the isolated home without copying any user settings.
  const bun = join(process.env.XDG_CONFIG_HOME || join(process.env.HOME, '.config'), 'magpie/runtimes/bun')
  if (existsSync(bun)) for (const version of readdirSync(bun)) {
    const file = join(version, 'magpie-bun')
    if (/^\d+\.\d+\.\d+$/.test(version) && existsSync(join(bun, file))) {
      cpSync(join(bun, file), join(env.XDG_CONFIG_HOME, 'magpie/runtimes/bun', file))
    }
  }
  const run = (...args) => execFileSync("magpie", args, { cwd: home, env, timeout: 20000, stdio: ["ignore", "pipe", "pipe"] })
  run("provider", "add", "teststrict", "anthropic=http://" + target, "key=local-dummy", "models=probe", "list=off")
  run('provider', 'add', 'testopen', 'url=http://' + target + '/v1', 'responses=http://' + target + '/v1', 'key=local-dummy', 'models=probe', 'list=off')
  gateway = spawn("magpie", ["serve"], { env, cwd: home, stdio: ["ignore", "pipe", "pipe"] })
  gateway.stdout.on("data", chunk => { logs += chunk })
  gateway.stderr.on("data", chunk => { logs += chunk })
  const endpoint = "http://" + address
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await fetch(endpoint + "/v1/models").catch(() => null)) break
    await delay(100)
  }
  async function ask(mode) {
    return fetch(endpoint + "/v1/messages", {
      method: "POST", signal: AbortSignal.timeout(8000),
      headers: { "content-type": "application/json", "user-agent": "claude-cli/2.1.0 (external, cli)", "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: "teststrict/probe", max_tokens: 64, tools: [tool(LONG_A)],
        messages: [{ role: "user", content: mode }], stream: mode !== "json",
      }),
    })
  }
  const control = await ask("json")
  assert.equal(control.status, 400, await control.text())
  assert.equal(received.at(-1), LONG_A)
  const pageReservation = createServer()
  const agentPort = Number((await listen(pageReservation)).split(':')[1])
  pageReservation.close()
  const plugin = root.replace(/\/$/, "")
  run("plugin", "add", plugin)
  run("plugin", "options", plugin, JSON.stringify({ agentPort, strategy: 'semantic', trace: true, agents: ['claude', 'codex', 'opencode'] }))
  await delay(1500)
  for (const mode of ["json", "named", "unnamed"]) {
    const before = received.length
    const response = await ask(mode)
    const text = await response.text()
    assert.equal(response.status, 200, text.slice(0, 240) + logs.split("\n").filter(line => line.includes("middleware")).slice(-3))
    assert.ok(received.length > before)
    const alias = received.at(-1)
    assert.match(alias, /^mcp__example-tools-lsp__code_diagnostics_[0-9a-f]{12}$/)
    assert.ok(alias.length <= 64)
    const block = mode === "json" ? JSON.parse(text).content[0] :
      text.split(/\r?\n/).filter(line => line.startsWith("data: {")).map(line => JSON.parse(line.slice(6)))
        .find(event => event.type === "content_block_start")?.content_block
    assert.equal(block?.name, LONG_A)
    assert.ok(!text.includes(alias))
    context.diagnostic(`${mode}: ${LONG_A.length} → ${alias.length} → ${block.name.length}`)
  }
  await delay(200)
  const traces = globalThis.nameCompat.parseTrace(logs)
  assert.equal(traces.length, 6, "Expected one mapping and one restore trace per successful request")
  assert.equal(new Set(traces.map(entry => entry.id)).size, 3)
  for (const entry of traces) {
    assert.deepEqual(entry.sizes, [[67, 53]])
    assert.ok(traces.some(other => other.id === entry.id && other.stage !== entry.stage))
  }
  assert.equal(logs.split("\n").filter(line => line.includes("[info]: TNC1 ")).length, 6)
  const fn = { name: LONG_A, parameters: { type: 'object', properties: {} } }
  for (const [path, agent, input] of [
    ['responses', 'codex_cli_rs/0.170.0', { input: 'test', tools: [{ type: 'function', ...fn }] }],
    ['chat/completions', 'opencode/1.2.3', { messages: [{ role: 'user', content: 'test' }], tools: [{ type: 'function', function: fn }] }],
  ]) for (const stream of [false, true]) {
    const response = await fetch(`${endpoint}/v1/${path}`, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'content-type': 'application/json', 'user-agent': agent },
      body: JSON.stringify({ model: 'testopen/probe', ...input, stream }),
    })
    const text = await response.text()
    assert.equal(response.status, 200, `${path}: ${text.slice(0, 300)}`)
    const alias = received.at(-1)
    assert.match(alias, /^mcp__example-tools-lsp__code_diagnostics_[0-9a-f]{12}$/)
    assert.ok(text.includes(LONG_A) && !text.includes(alias), text.slice(0, 500))
    context.diagnostic(`${agent} ${path} ${stream ? 'SSE' : 'JSON'}: ${LONG_A.length} → ${alias.length} → ${LONG_A.length}`)
  }
})
