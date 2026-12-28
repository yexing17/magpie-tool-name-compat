import test from 'node:test'
import assert from 'node:assert/strict'
import * as middleware from '../gateway.middleware.js'
import { createSession, LONG_A, LONG_B, expectedShortName } from './helpers.mjs'

const alias = expectedShortName(LONG_A)
const other = expectedShortName(LONG_B)
const session = (protocol, agent) => createSession(middleware, { agents: [agent] }, { agent, protocol })

test('Responses maps function and custom tools, selection and history without touching inputs', () => {
  const s = session('responses', 'codex')
  const fn = { type: 'function', name: LONG_A, parameters: { name: LONG_A } }
  const call = { type: 'function_call', name: LONG_A, call_id: LONG_A, arguments: LONG_A }
  const custom = { type: 'custom', name: LONG_B }
  const body = s.request({ tools: [fn, custom, { type: 'namespace', name: 'ns', tools: [fn] }],
    tool_choice: { type: 'allowed_tools', tools: [fn, custom] },
    input: [call, { type: 'custom_tool_call', name: LONG_B, input: LONG_B }, { role: 'user', content: LONG_A }] })
  assert.deepEqual(body.tools[0], { ...fn, name: alias })
  assert.equal(body.tools[2].tools[0].name, alias)
  assert.equal(body.tool_choice.tools[1].name, other)
  assert.deepEqual(body.input[0], { ...call, name: alias })
  assert.equal(body.input[1].input, LONG_B)
  assert.equal(body.input[2].content, LONG_A)
  const result = { output: body.input, tools: body.tools, tool_choice: body.tool_choice }
  assert.deepEqual(s.response(result).output[0], call)
  assert.deepEqual(s.response(result).tools[0], fn)
  for (const type of ['response.output_item.added', 'response.output_item.done']) {
    assert.deepEqual(s.event({ type, item: body.input[0] }).item, call)
  }
  assert.equal(s.event({ type: 'response.completed', response: result }, '').response.output[1].name, LONG_B)
  assert.equal(s.event({ type: 'response.function_call_arguments.done', name: alias }).name, LONG_A)
  assert.deepEqual(s.response(result, 400), result)
})

test('Chat handles nested declarations, tool choice, legacy calls and history', () => {
  const s = session('chat', 'pi')
  const fn = { name: LONG_A, arguments: LONG_A }
  const tool = { type: 'function', function: fn }
  const message = { tool_calls: [tool], function_call: fn, content: LONG_A }
  const result = s.request({ tools: [tool], tool_choice: tool, messages: [message, { role: 'tool', name: LONG_A }], functions: [fn], function_call: fn })
  assert.equal(result.tools[0].function.name, alias)
  assert.equal(result.tool_choice.function.name, alias)
  assert.equal(result.messages[1].name, alias)
  assert.equal(result.functions[0].name, alias)
  assert.equal(result.function_call.name, alias)
  assert.deepEqual(s.response({ choices: [{ message: result.messages[0] }] }).choices[0].message, message)
})

test('interleaved Chat name fragments are isolated by choice and tool index', () => {
  const s = session('chat', 'opencode')
  s.request({ tools: [LONG_A, LONG_B, 'mcp'].map(name => ({ type: 'function', function: { name } })) })
  function chunk(name, index, i = 0) {
    const fn = { name, arguments: 'partial' }
    const delta = { tool_calls: [{ index, function: fn }] }
    const result = s.event({ choices: [{ index: i, delta }] }, '').choices[0].delta.tool_calls[0].function
    assert.equal(result.arguments, 'partial')
    return result.name
  }
  assert.equal(chunk('mcp', 0), 'mcp')
  assert.equal(chunk(alias.slice(0, 15), 1), '')
  assert.equal(chunk(other.slice(0, 24), 1, 1), '')
  assert.equal(chunk('unrelated', 2), 'unrelated')
  assert.equal(chunk(alias.slice(15), 1), LONG_A)
  assert.equal(chunk(other.slice(24), 1, 1), LONG_B)
})

test('Gemini declarations, allow-list and function parts round-trip with opaque arguments', () => {
  const s = session('gemini', 'gemini')
  const content = { parts: [{ functionCall: { name: LONG_A, args: { name: LONG_A } } },
    { functionResponse: { name: LONG_A, response: { name: LONG_A } } }, { text: LONG_A }] }
  const result = s.request({ tools: [{ functionDeclarations: [{ name: LONG_A }] }],
    toolConfig: { functionCallingConfig: { allowedFunctionNames: [LONG_A] } }, contents: [content] })
  assert.equal(result.tools[0].functionDeclarations[0].name, alias)
  assert.equal(result.toolConfig.functionCallingConfig.allowedFunctionNames[0], alias)
  assert.equal(result.contents[0].parts[0].functionCall.name, alias)
  assert.equal(result.contents[0].parts[1].functionResponse.name, alias)
  const reply = { candidates: [{ content: result.contents[0] }] }
  assert.deepEqual(s.response(reply).candidates[0].content, content)
  assert.deepEqual(s.event(reply, '').candidates[0].content, content)
})

test('Codex is opt-in and other protocols are unchanged', () => {
  const body = { tools: [{ type: 'function', name: LONG_A }] }
  assert.deepEqual(createSession(middleware, { agents: ['claude'] }, { agent: 'codex', protocol: 'responses' }).request(body), body)
  assert.deepEqual(session('unrecognized', 'codex').request(body), body)
})
