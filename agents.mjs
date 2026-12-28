import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'

const assets = new Map([
  ['/', 'text/html'], ['/style.css', 'text/css'], ['/window.js', 'text/javascript'],
  ['/digest.js', 'text/javascript'], ['/aliases.js', 'text/javascript'], ['/app.js', 'text/javascript'],
])

const execute = promisify(execFile)
const loopback = '127.0.0.1'
const ids = new Map()

async function cli(...args) {
  try {
    const { stdout } = await execute(process.env.MAGPIE_EXE || 'magpie', args, {
      timeout: 5000, windowsHide: true, env: { ...process.env, NO_COLOR: '1' },
    })
    return stdout
  } catch (error) {
    if (args[0] === 'ls' && /no agents on this computer/i.test(error.stderr)) return ''
    throw error
  }
}

// `ls` is a padded table, even with --json. Ignore wrapped settings and paths.
export async function discover(run = cli, cache = new Map()) {
  const output = await run('ls')
  const rows = []
  for (const line of output.split(/\r?\n/)) {
    const match = /^  (\S.*?) {2,}(.*)$/.exec(line)
    if (!match) continue
    const name = match[1].replace(/ hidden$/, '')
    if (name.startsWith('-') || name.length > 128) continue
    const value = match[2].split(/\s{2,}/)[0].trim()
    rows.push({ name, missing: value === 'CLI not found', configured: Boolean(value && !value.includes('—') && value !== 'CLI not found') })
  }
  if (output.trim() && !rows.length) throw new Error('Unknown agent listing format')
  // Resolve display names through Magpie itself, including plugin-provided agents.
  for (const row of rows) {
    if (!cache.has(row.name)) {
      const help = await run(row.name, '--help')
      const id = /^\s*magpie ([a-z0-9][a-z0-9._-]*)\s{2,}/im.exec(help)?.[1]
      if (!id || help.split(/\r?\n/)[0].trim() !== row.name) throw new Error('Unrecognized agent help')
      cache.set(row.name, id)
    }
    row.id = cache.get(row.name)
  }
  return [...new Map(rows.map(row => [row.id, row])).values()]
}

export function agentService(port, read = () => discover(cli, ids)) {
  let pending, expires = 0
  return createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Content-Type', 'application/json')
    const { host, origin } = request.headers
    if (host !== `${loopback}:${port}` || (origin && origin !== 'null')) {
      response.writeHead(403).end()
      return
    }
    if (request.method === 'GET' && assets.has(request.url)) {
      response.setHeader('Content-Type', assets.get(request.url) + '; charset=utf-8')
      response.setHeader('X-Content-Type-Options', 'nosniff')
      response.setHeader('Referrer-Policy', 'no-referrer')
      // WebKit needs the explicit loopback origin for sandboxed desktop frames.
      const self = `'self' http://${loopback}:${port}`
      response.setHeader('Content-Security-Policy', `default-src 'none'; style-src ${self} 'unsafe-inline'; script-src ${self}; connect-src ${self}; base-uri 'none'; form-action 'none'`)
      const file = request.url === '/' ? '/index.html' : request.url
      try {
        response.end(await readFile(new URL('./page' + file, import.meta.url)))
      } catch {
        response.writeHead(503).end()
      }
      return
    }
    if (request.method !== 'GET' || request.url !== '/agents') {
      response.writeHead(404).end()
      return
    }
    // The Magpie iframe is sandboxed (opaque origin). Never expose paths or settings.
    response.setHeader('Access-Control-Allow-Origin', 'null')
    try {
      if (!pending || Date.now() >= expires) {
        expires = Infinity
        pending = read().finally(() => { expires = Date.now() + 1000 })
      }
      response.end(JSON.stringify(await pending))
    } catch {
      response.writeHead(503).end('[]')
    }
  })
}

export function listenRetrying(server, port, { retry = 200, maxRetry = 2000, onError = console.warn } = {}) {
  let timer, delay = retry, warned = false
  const listen = () => server.listen(port, loopback)
  server.on('listening', () => {
    if (warned) onError(`Tool Name Routing: port ${port} is free again.`)
    warned = false
    delay = retry
  })
  server.on('error', error => {
    if (error.code === 'EADDRINUSE') {
      // During a Magpie update the previous host may still hold the port for a moment.
      if (!warned) onError(`Tool Name Routing: port ${port} is in use; retrying. Set a distinct agentPort for each Magpie instance.`)
      warned = true
      clearTimeout(timer)
      timer = setTimeout(listen, delay)
      delay = Math.min(delay * 2, maxRetry)
      return
    }
    onError(`Tool Name Routing: agent list unavailable (${error.code || error.message})`)
  })
  listen()
  return server
}

export default { server: start }

async function start(_input, options) {
  const port = Number(options?.agentPort || 37541)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid agentPort')
  listenRetrying(agentService(port), port)
  return {}
}
