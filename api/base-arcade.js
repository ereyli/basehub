import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { decodePaymentResponseHeader, decodePaymentSignatureHeader } from '@x402/core/http'
import { Hono } from 'hono'
import { createPublicClient, http } from 'viem'
import { base } from 'viem/chains'
import { ARCADE_GAMES, ARCADE_XP, evaluateRun } from '../src/features/arcade/game.js'
import { arcadeJoinMessage } from '../src/features/arcade/invite.js'
import { createX402PaymentMiddleware, createX402Route } from './_x402BuilderCode.js'
import { isEarlyAccessPassHolder } from './_agentAccess.js'

const UUID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i
const ADDRESS = /^0x[\da-f]{40}$/i
const HASH = /^0x[\da-f]{64}$/i
const BASE_NETWORK = 'eip155:8453'
const addressOf = (value) => typeof value === 'string' && ADDRESS.test(value) ? value.toLowerCase() : null
const sourceOf = (value) => ['base_app', 'farcaster'].includes(value) ? value : 'web'
const isGame = (game) => Object.hasOwn(ARCADE_GAMES, game)
const serviceKey = () => process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY

class ArcadeError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function check({ data, error }) {
  if (error) throw error
  return data
}

async function ownsPass(wallet) {
  try {
    return await isEarlyAccessPassHolder(wallet, { throwOnFailure: true })
  } catch {
    throw new ArcadeError(503, 'Could not verify your NFT Pass. Try again shortly.')
  }
}

async function requirePass(wallet) {
  if (!await ownsPass(wallet)) throw new ArcadeError(403, 'An Early Access NFT Pass is required to play.')
}

function checkEntryLimit(remaining) {
  if (remaining === 0) throw new ArcadeError(409, 'Daily Arcade entry limit reached. Entries reset at 00:00 UTC.')
}

function storage() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = serviceKey()
  if (!url || !key) throw new ArcadeError(503, 'Arcade storage is unavailable.')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

function signRecovery(payload) {
  return createHmac('sha256', serviceKey()).update(`basehub-arcade-v1:${payload}`).digest()
}

function recoveryToken(args) {
  const payload = Buffer.from(JSON.stringify(args)).toString('base64url')
  return `${payload}.${signRecovery(payload).toString('base64url')}`
}

async function recover(db, body) {
  const { accessKey, recovery } = body
  if (!UUID.test(accessKey ?? '') || typeof recovery !== 'string' || !/^[\w-]{1,450}\.[\w-]{43}$/.test(recovery)) {
    throw new ArcadeError(400, 'Invalid payment recovery request.')
  }
  const [payload, signature] = recovery.split('.')
  const provided = Buffer.from(signature, 'base64url')
  if (provided.length !== 32 || !timingSafeEqual(provided, signRecovery(payload))) throw new ArcadeError(401, 'Invalid payment receipt.')
  const args = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  if (args.p_checkout !== accessKey) throw new ArcadeError(401, 'This receipt belongs to a different checkout.')
  check(await db.rpc('arcade_settle', args))
  return report(await readSeat(db, accessKey))
}

let billing
function paymentApp() {
  if (billing) return billing
  const recipient = process.env.X402_RECEIVING_ADDRESS || '0x7d2Ceb7a0e0C39A3d0f7B5b491659fDE4bb7BCFe'
  if (!process.env.CDP_API_KEY_ID || !process.env.CDP_API_KEY_SECRET) {
    throw new ArcadeError(503, 'Arcade payments are unavailable.')
  }
  const app = new Hono()
  const routes = Object.fromEntries(Object.entries(ARCADE_GAMES).map(([mode, game]) => [
    `POST /${mode}`,
    createX402Route({
      price: `$${game.price}`, network: BASE_NETWORK, payTo: recipient,
      description: `BaseHub ${game.title} · ${mode === 'duel' ? 'one private room' : 'one game'}`,
    }),
  ]))
  app.use(createX402PaymentMiddleware(routes))
  for (const mode of Object.keys(ARCADE_GAMES)) app.post(`/${mode}`, (c) => c.json({ success: true }))
  billing = app
  return billing
}

async function readSeat(db, accessKey) {
  if (!UUID.test(accessKey ?? '')) throw new ArcadeError(400, 'Invalid game access key.')
  // One database snapshot for the score, opponent status and the XP credited by their finish transaction.
  const row = check(await db.from('arcade_runs')
    .select('*, room:arcade_rooms!inner(*, seats:arcade_runs(wallet,seat,started_at,score,finished_at))')
    .eq('access_key', accessKey).maybeSingle())
  if (!row) return null
  const { room: { seats, ...room }, ...run } = row
  const opponent = room.game === 'duel' ? seats.find((seat) => seat.seat !== run.seat) : null
  return { room, run, opponent }
}

function report(seat) {
  if (!seat) return null
  const { room, run, opponent } = seat
  return {
    game: room.game, wallet: run.wallet, role: run.seat,
    invite: room.game === 'duel' && run.seat === 'host' ? room.invite_id : null,
    startedAt: run.started_at, serverTime: Date.now(),
    seed: run.started_at ? room.seed : null,
    score: run.score, xp: run.xp, finished: Boolean(run.finished_at),
    openRoom: room.game === 'duel' && run.seat === 'host' && Boolean(room.lobby_open),
    opponentJoined: Boolean(opponent),
    opponentStarted: Boolean(opponent?.started_at),
    opponentFinished: Boolean(opponent?.finished_at),
    opponentScore: run.finished_at ? opponent?.score ?? null : null,
    expiresAt: room.expires_at,
  }
}

async function checkout(req, res, body) {
  const { mode, accessKey } = body
  const wallet = addressOf(body.wallet)
  if (!wallet || !UUID.test(accessKey ?? '') || !isGame(mode)) throw new ArcadeError(400, 'Invalid checkout.')
  await requirePass(wallet)
  const db = storage()
  check(await db.from('arcade_rooms').upsert({
    checkout_id: accessKey, game: mode, host_wallet: wallet, seed: randomBytes(4).readUInt32LE(),
  }, { onConflict: 'checkout_id', ignoreDuplicates: true }))
  const order = check(await db.from('arcade_rooms').select('*').eq('checkout_id', accessKey).single())
  if (order.game !== mode || order.host_wallet !== wallet) throw new ArcadeError(409, 'This checkout belongs to a different game or wallet.')
  if (order.paid_at) return res.status(200).json({ session: report(await readSeat(db, accessKey)) })
  if (Date.parse(order.payment_locked_until) > Date.now()) throw new ArcadeError(409, 'Payment is being processed. Check this checkout before paying again.')
  checkEntryLimit(check(await db.rpc('arcade_entries_left', { p_wallet: wallet })))

  const app = paymentApp()
  const paymentHeader = req.headers['payment-signature']
  let lock
  if (paymentHeader) {
    let payload
    try { payload = decodePaymentSignatureHeader(paymentHeader) } catch {
      throw new ArcadeError(400, 'Invalid payment signature.')
    }
    if (addressOf(payload.payload?.authorization?.from) !== wallet) throw new ArcadeError(400, 'Payment must come from the selected wallet.')
    lock = new Date(Date.now() + 90_000).toISOString()
    const reserved = check(await db.rpc('arcade_lock_checkout', { p_checkout: accessKey, p_wallet: wallet, p_until: lock }))
    if (reserved === 'paid') return res.status(200).json({ session: report(await readSeat(db, accessKey)) })
    if (reserved === 'limit') checkEntryLimit(0)
    if (reserved !== 'locked') throw new ArcadeError(409, 'Payment is being processed. Check this checkout before paying again.')
  }

  // The URL path selects a fixed amount. The facilitator response supplies the
  // payer and transaction; browser-provided transaction hashes are never used.
  const protocol = req.headers['x-forwarded-proto'] === 'http' ? 'http' : 'https'
  const host = req.headers.host || 'localhost'
  const headers = new Headers(req.headers)
  headers.delete('content-length')
  const response = await app.fetch(new Request(`${protocol}://${host}/${mode}`, {
    method: 'POST', headers, body: JSON.stringify(body),
  }))
  if (!response.ok) {
    if (lock && response.status < 500) await db.from('arcade_rooms').update({ payment_locked_until: null }).eq('id', order.id).eq('payment_locked_until', lock)
    response.headers.forEach((value, key) => res.setHeader(key, value))
    return res.status(response.status).json(await response.json())
  }

  const settlementHeader = response.headers.get('payment-response')
  if (!settlementHeader) throw new ArcadeError(503, 'Payment is awaiting verification.')
  const settlement = decodePaymentResponseHeader(settlementHeader)
  if (!settlement.success || settlement.network !== BASE_NETWORK || addressOf(settlement.payer) !== wallet ||
    !HASH.test(settlement.transaction ?? '')) throw new ArcadeError(503, 'Payment is awaiting verification.')
  const args = { p_checkout: accessKey, p_payer: wallet, p_hash: settlement.transaction.toLowerCase(), p_source: sourceOf(body.source) }
  let stored = await db.rpc('arcade_settle', args)
  if (stored.error) stored = await db.rpc('arcade_settle', args)
  if (stored.error) {
    return res.status(503).json({ error: 'Payment received. Recover your session without paying again.', recovery: recoveryToken(args) })
  }
  res.setHeader('PAYMENT-RESPONSE', settlementHeader)
  return res.status(200).json({ session: report(await readSeat(db, accessKey)) })
}

const baseClient = createPublicClient({ chain: base, transport: http(process.env.BASE_RPC_URL || 'https://mainnet.base.org', { timeout: 5000 }) })

async function join(db, body) {
  const { invite, openRoom, accessKey, signature, timestamp } = body
  const target = openRoom ?? invite
  const wallet = addressOf(body.wallet)
  if (!wallet || (invite != null && openRoom != null) || !UUID.test(target ?? '') || !UUID.test(accessKey ?? '') ||
    !Number.isSafeInteger(timestamp) || Math.abs(Date.now() - timestamp) > 5 * 60_000 ||
    typeof signature !== 'string' || !/^0x(?:[\da-f]{2}){1,4096}$/i.test(signature)) {
    throw new ArcadeError(400, 'Invalid duel invitation or signature.')
  }
  const room = check(await db.from('arcade_rooms').select('*')
    .eq(openRoom ? 'id' : 'invite_id', target).eq('game', 'duel').not('paid_at', 'is', null).maybeSingle())
  if (!room || Date.parse(room.expires_at) <= Date.now() || (openRoom && !room.lobby_open)) {
    throw new ArcadeError(404, 'This duel room is no longer available.')
  }
  if (room.host_wallet === wallet) throw new ArcadeError(409, 'Join with a different wallet than the host.')
  await requirePass(wallet)
  const valid = await baseClient.verifyMessage({
    address: wallet, message: arcadeJoinMessage(target, accessKey, wallet, timestamp, Boolean(openRoom)), signature,
  })
  if (!valid) throw new ArcadeError(401, 'The wallet signature could not be verified.')
  const admission = check(await db.rpc(openRoom ? 'arcade_admit_open_duel' : 'arcade_admit_guest', {
    p_room: room.id, p_wallet: wallet, p_access_key: accessKey, p_source: sourceOf(body.source),
  }))
  if (admission === 'limit') checkEntryLimit(0)
  if (admission !== 'joined') throw new ArcadeError(409, admission === 'occupied' ? 'The guest seat has already been taken.' : 'This room is no longer available.')
  return report(await readSeat(db, accessKey))
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Use POST for Arcade requests.' })
  }
  try {
    if (Number(req.headers['content-length']) > 32_000) throw new ArcadeError(413, 'The game request is too large.')
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    if (!body || typeof body !== 'object') throw new ArcadeError(400, 'Invalid game request.')
    const { action, accessKey } = body
    if (action === 'pass') {
      const wallet = addressOf(body.wallet)
      if (!wallet) throw new ArcadeError(400, 'Invalid wallet address.')
      return res.status(200).json({ holder: await ownsPass(wallet) })
    }
    if (action === 'checkout') return await checkout(req, res, body)
    const db = storage()
    if (action === 'entries') {
      const wallet = addressOf(body.wallet)
      if (!wallet) throw new ArcadeError(400, 'Invalid wallet address.')
      const { data, error } = await db.rpc('arcade_entries_left', { p_wallet: wallet })
      if (error) {
        console.error('Arcade entry limit lookup failed', error.code)
        throw new ArcadeError(503, 'Arcade entries are temporarily unavailable. No payment is required to retry.')
      }
      return res.status(200).json({ remaining: data })
    }
    if (action === 'duel-lobby') {
      const wallet = addressOf(body.wallet)
      if (!wallet) throw new ArcadeError(400, 'Invalid wallet address.')
      const rooms = check(await db.rpc('arcade_open_duels', { p_wallet: wallet }))
      return res.status(200).json({ rooms })
    }
    if (action === 'duel-visibility') {
      if (!UUID.test(accessKey ?? '') || typeof body.open !== 'boolean') throw new ArcadeError(400, 'Invalid lobby request.')
      const updated = check(await db.rpc('arcade_set_duel_lobby', { p_access_key: accessKey, p_open: body.open }))
      if (!updated) throw new ArcadeError(409, 'The room is no longer waiting for a guest.')
      return res.status(200).json({ session: report(await readSeat(db, accessKey)) })
    }
    if (action === 'recover') return res.status(200).json({ session: await recover(db, body) })
    if (action === 'join') return res.status(200).json({ session: await join(db, body) })
    if (action === 'leaderboard' && body.mode === 'pinball') {
      const leaders = check(await db.rpc('arcade_leaderboard', { p_game: 'pinball' }))
      return res.status(200).json({ leaders })
    }
    const seat = await readSeat(db, accessKey)
    if (action === 'status') return res.status(200).json({ session: report(seat) })
    if (!seat) throw new ArcadeError(404, 'Game session not found.')
    const { room, run, opponent } = seat
    if (run.finished_at) return res.status(200).json({ session: report(seat) })
    if (Date.parse(room.expires_at) <= Date.now()) throw new ArcadeError(410, 'This game session has expired.')
    if (action === 'start') {
      if (!run.started_at) await requirePass(run.wallet)
      if (room.game === 'duel' && !opponent) throw new ArcadeError(409, 'Waiting for your friend to join.')
      if (!run.started_at) check(await db.from('arcade_runs').update({ started_at: new Date().toISOString() }).eq('access_key', accessKey).is('started_at', null))
    } else if (action === 'finish' && run.started_at) {
      let result
      try {
        result = evaluateRun(room.game, room.seed, body.actions, Date.now() - Date.parse(run.started_at))
      } catch (err) {
        throw new ArcadeError(422, err.message)
      }
      const xp = result.xp > 0 && randomInt(100) < ARCADE_XP.jackpotPercent ? ARCADE_XP.jackpot : result.xp
      check(await db.rpc('arcade_finish', { p_access_key: accessKey, p_score: result.score, p_xp: xp }))
    } else {
      throw new ArcadeError(400, 'Invalid game action.')
    }
    return res.status(200).json({ session: report(await readSeat(db, accessKey)) })
  } catch (error) {
    if (error instanceof ArcadeError) return res.status(error.status).json({ error: error.message })
    if (error instanceof SyntaxError) return res.status(400).json({ error: 'Invalid game request.' })
    console.error('Base Arcade request failed', error.code || error.name)
    return res.status(503).json({ error: 'Arcade is temporarily unavailable. Retry your current session before paying again.' })
  }
}
