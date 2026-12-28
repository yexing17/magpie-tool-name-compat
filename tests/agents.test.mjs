import test from 'node:test'
import assert from 'node:assert/strict'
import { discover } from '../agents.mjs'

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
