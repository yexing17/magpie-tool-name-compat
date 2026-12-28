import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { agentService, discover, listenRetrying } from '../agents.mjs'

const help = (name, id) => `${name}\n\n  magpie ${id}                  show its current settings\n`

test('ls drives the list, help resolves IDs, and settings and paths stay private', async () => {
  let output = '  DeepSeek Harness  private/model  ·  effort high  ~/.private\nwrapped/setting  ·  other\n  OpenCode          CLI not found     ~/.config/file\n  Pi                —   ·  small —\n'
  const calls = []
  const run = async (...args) => {
    calls.push(args)
    if (args[0] === 'ls') return output
    assert.equal(args[1], '--help')
    return help(args[0], args[0] === 'DeepSeek Harness' ? 'dsh' : args[0].toLowerCase())
  }
  const cache = new Map()
  assert.deepEqual(await discover(run, cache), [
    { id: 'dsh', name: 'DeepSeek Harness', missing: false, configured: true },
    { id: 'opencode', name: 'OpenCode', missing: true, configured: false },
    { id: 'pi', name: 'Pi', missing: false, configured: false },
  ])
  output = '  Pi      magpie/group/m   ~/.pi/settings.json\n  Codex   group/test\n'
  assert.deepEqual((await discover(run, cache)).map(r => r.id), ['pi', 'codex'])
  assert.deepEqual(calls.slice(4), [['ls'], ['Codex', '--help']])
})

test('empty list and a changed CLI format are distinct', async () => {
  assert.deepEqual(await discover(async () => ''), [])
  await assert.rejects(discover(async () => 'no table here'), /format/)
  await assert.rejects(discover(async cmd => cmd === 'ls' ? '  Example     —' : help('Different', 'id')), /help/)
})

test('page service binds once a previous host releases its port', async () => {
  const blocker = createServer()
  blocker.listen(0, '127.0.0.1')
  await once(blocker, 'listening')
  const port = blocker.address().port
  const warnings = []
  const server = listenRetrying(agentService(port, async () => []), port, {
    retry: 25, maxRetry: 50, onError: message => warnings.push(message),
  })
  await delay(120)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /in use; retrying/)
  blocker.close()
  await once(blocker, 'close')
  if (!server.listening) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('service did not retry')), 2000)
      server.once('listening', () => { clearTimeout(timer); resolve() })
    })
  }
  const response = await fetch(`http://127.0.0.1:${port}/agents`)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), [])
  assert.equal(warnings.length, 2)
  server.close()
})
