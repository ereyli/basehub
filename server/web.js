import { readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'

const apiDirectory = new URL('../api/', import.meta.url)
const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const app = express()

app.disable('x-powered-by')
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  next()
})

app.get('/healthz', (req, res) => res.set('Cache-Control', 'no-store').json({ status: 'ok' }))

const apiFiles = readdirSync(apiDirectory).filter(file => /^[a-z0-9][a-z0-9-]*\.js$/.test(file))
const uploadRoutes = new Set(['ai-image-generate.js', 'nft-upload.js'])
const bodyParsers = limit => [
  express.json({ limit, strict: false, type: ['application/json', 'application/*+json'] }),
  express.urlencoded({ limit, extended: false, parameterLimit: 100 }),
  express.text({ limit, type: 'text/*' }),
  express.raw({ limit, type: 'application/octet-stream' }),
]

for (const file of apiFiles) {
  const route = `/api/${file.slice(0, -3)}`
  app.all(route, ...bodyParsers(uploadRoutes.has(file) ? '4500kb' : '256kb'), async (req, res) => {
    const { default: handler } = await import(new URL(file, apiDirectory).href)
    await handler(req, res)
  })
}

app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found' }))

app.get(['/airdrop-hub/base-simulator', '/base-airdrop-check'], (req, res) => {
  const query = new URL(req.originalUrl, 'http://localhost').search
  res.redirect(308, `/airdrop${query}`)
})

// Farcaster verifies this exact path. The rest of the static tree excludes dotfiles.
app.get('/.well-known/farcaster.json', (req, res) => {
  res.sendFile('.well-known/farcaster.json', { root: dist, dotfiles: 'allow', maxAge: 0 })
})

app.use('/assets', express.static(join(dist, 'assets'), {
  dotfiles: 'deny',
  immutable: true,
  maxAge: '1y',
  index: false,
  redirect: false,
  fallthrough: false,
}))

app.use(express.static(dist, { index: false, redirect: false, dotfiles: 'ignore' }))
app.get('/{*path}', (req, res, next) => {
  if (req.path.split('/').some(segment => segment.startsWith('.'))) return next()
  if (!req.accepts('html')) return next()
  res.setHeader('Cache-Control', 'no-cache')
  res.sendFile('index.html', { root: dist, cacheControl: false })
})
app.use((req, res) => res.status(404).json({ error: 'Not found' }))

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error)
  const status = error.status >= 400 && error.status < 500 ? error.status : 500
  if (status === 500) console.error('BaseHub request failed', { method: req.method, code: error.code })
  const message = {
    400: 'Invalid request',
    403: 'Forbidden',
    404: 'Not found',
    413: 'Request body too large',
    415: 'Unsupported media type',
  }[status] || (status === 500 ? 'Internal server error' : 'Request failed')
  res.status(status).json({ error: message })
})

const server = createServer({ headersTimeout: 15_000, requestTimeout: 60_000 }, app)
server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => {
  console.log(`BaseHub listening on port ${server.address().port}`)
})
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => server.close())
}
