import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAccount, useWalletClient } from 'wagmi'
import { ArrowLeft, CheckCircle, Clock, Coins, Copy, Gamepad2, Lock, RotateCw, Ticket } from 'lucide-react'
import Confetti from '../components/Confetti'
import EmbedMeta from '../components/EmbedMeta'
import WalletConnect from '../components/WalletConnect'
import { useRainbowKitSwitchChain } from '../hooks/useRainbowKitSwitchChain'
import { createX402FetchWithBuilderCode } from '../utils/x402BuilderCode'
import { getNFTCount, isLikelyBaseApp, isMiniappDomain, notifyXPRefresh } from '../utils/xpUtils'
import { ARCADE_ENTRY_LIMIT, ARCADE_GAMES, ARCADE_XP, evaluateRun } from '../features/arcade/game'
import { arcadeJoinMessage } from '../features/arcade/invite'
import { ArcadePreview, PinballPlay, PuzzlePlay } from '../features/arcade/ArcadePlay'
import './BaseArcade.css'

const GAME_PATHS = { pinball: '/base-pinball', puzzle: '/base-puzzle-rush', duel: '/friend-duel' }
const DESCRIPTIONS = {
  pinball: 'Time your flippers, hit bumpers and keep all three balls in play.',
  puzzle: 'Slide the numbered tiles into order before the 60-second clock runs out.',
  duel: 'Invite a friend or join an open room. Both players get the same timed puzzle.',
}

function readKey(key) {
  try { return localStorage.getItem(key) } catch { return null }
}

function storeKey(key, value) {
  try { localStorage.setItem(key, value) } catch { /* The active tab can still complete the round. */ }
}

async function postArcade(body, fetcher = fetch) {
  const response = await fetcher('/api/base-arcade', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    const error = new Error(result?.error || 'Arcade is temporarily unavailable. Try again shortly.')
    error.recovery = result?.recovery
    throw error
  }
  return result
}

const abbreviated = (wallet) => `${wallet.slice(0, 6)}…${wallet.slice(-4)}`

function resetClock() {
  const now = new Date()
  const reset = new Date(now)
  reset.setUTCHours(24, 0, 0, 0)
  return { day: now.toISOString().slice(0, 10), time: new Date(reset - now).toISOString().slice(11, 19) }
}

function ArcadeStat({ icon: Icon, label, value, tone }) {
  return (
    <div className="arcade-stat" data-tone={tone}>
      <span><Icon size={18} aria-hidden="true" /></span>
      <div><strong>{value}</strong><small>{label}</small></div>
    </div>
  )
}

export default function BaseArcade({ mode }) {
  const [params] = useSearchParams()
  const invite = mode === 'duel' ? params.get('room') : null
  const { address, chainId, isConnected } = useAccount()
  const { data: walletClient } = useWalletClient({ chainId: 8453 })
  const { switchChain } = useRainbowKitSwitchChain()
  const wallet = address?.toLowerCase()
  const game = ARCADE_GAMES[mode]
  const storage = `basehub:arcade:${mode}:${invite || 'host'}:${wallet || 'anonymous'}`
  const [accessKey, setAccessKey] = useState(null)
  const [session, setSession] = useState(null)
  const [leaders, setLeaders] = useState(null)
  const [duelLobby, setDuelLobby] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [pendingInputs, setPendingInputs] = useState(null)
  const [recovery, setRecovery] = useState(null)
  const [passStatus, setPassStatus] = useState(null)
  const [passRefresh, setPassRefresh] = useState(0)
  const [entryStatus, setEntryStatus] = useState(null)
  const [clock, setClock] = useState(resetClock)
  const [showConfetti, setShowConfetti] = useState(false)
  const liveAttempt = useRef(null)
  const selectedOpenRoom = useRef(null)
  const pass = passStatus?.wallet === wallet && passStatus?.refresh === passRefresh ? passStatus : null
  const entries = entryStatus?.wallet === wallet && entryStatus?.day === clock.day ? entryStatus : null

  useEffect(() => {
    if (!wallet) return
    let current = true
    getNFTCount(wallet, { fresh: true, throwOnFailure: true })
      .then((count) => ({ holder: count > 0 }))
      .catch(() => postArcade({ action: 'pass', wallet }))
      .then((access) => { if (current) setPassStatus({ wallet, refresh: passRefresh, ...access }) })
      .catch(() => { if (current) setPassStatus({ wallet, refresh: passRefresh, unavailable: true }) })
    return () => { current = false }
  }, [wallet, passRefresh])

  useEffect(() => {
    if (!pass?.holder) return
    const timer = setInterval(() => setClock(resetClock()), 1000)
    return () => clearInterval(timer)
  }, [pass?.holder])

  const admitted = Boolean(session && !session.practice)
  useEffect(() => {
    if (!pass?.holder) return
    let current = true
    setEntryStatus(null)
    postArcade({ action: 'entries', wallet })
      .then(({ remaining }) => { if (current) setEntryStatus({ wallet, day: clock.day, remaining }) })
      .catch(() => { if (current) setEntryStatus({ wallet, day: clock.day, unavailable: true }) })
    return () => { current = false }
  }, [wallet, pass, clock.day, admitted])

  useEffect(() => {
    if (session?.finished && session.xp === ARCADE_XP.jackpot) setShowConfetti(true)
  }, [session?.finished, session?.xp])

  useEffect(() => {
    let current = true
    selectedOpenRoom.current = null
    setSession(null)
    setPendingInputs(null)
    setError('')
    setBusy('')
    setCopied(false)
    setShowConfetti(false)
    const saved = wallet ? readKey(storage) : null
    setAccessKey(saved)
    setRecovery(saved ? readKey(`${storage}:receipt:${saved}`) : null)
    if (saved) {
      setBusy('Checking saved game…')
      postArcade({ action: 'status', accessKey: saved })
        .then(({ session }) => { if (current) setSession(session) })
        .catch((err) => { if (current) setError(err.message) })
        .finally(() => { if (current) setBusy('') })
    }
    return () => {
      current = false
      liveAttempt.current = null
    }
  }, [storage, wallet])

  useEffect(() => {
    if (mode !== 'pinball') return
    let current = true
    postArcade({ action: 'leaderboard', mode })
      .then(({ leaders }) => { if (current) setLeaders(leaders) })
      .catch(() => { if (current) setLeaders(null) })
    return () => { current = false }
  }, [mode, session?.finished])

  const showDuelLobby = mode === 'duel' && !invite && !session && !recovery && Boolean(pass?.holder)
  useEffect(() => {
    if (!showDuelLobby) return
    setDuelLobby(null)
    let current = true
    let pending = false
    async function refresh() {
      if (pending) return
      pending = true
      try {
        const { rooms } = await postArcade({ action: 'duel-lobby', wallet })
        if (current) setDuelLobby({ rooms })
      } catch {
        if (current) setDuelLobby({ unavailable: true })
      } finally {
        pending = false
      }
    }
    void refresh()
    const timer = setInterval(refresh, 6000)
    return () => { current = false; clearInterval(timer) }
  }, [showDuelLobby, wallet])

  const roomExpired = Boolean(session && Date.parse(session.expiresAt) <= Date.now())
  const waiting = mode === 'duel' && session && !session.opponentFinished && !roomExpired
  useEffect(() => {
    if (!waiting || !accessKey) return
    let current = true
    let loading = false
    const timer = setInterval(async () => {
      if (loading) return
      loading = true
      try {
        const { session } = await postArcade({ action: 'status', accessKey })
        if (current && session) {
          setSession((previous) => {
            if (!previous || (previous.startedAt && !session.startedAt) || (previous.finished && !session.finished)) return previous
            return session
          })
          if (session.finished && session.opponentFinished) notifyXPRefresh()
        }
      } catch { /* Poll again while the friend plays. */ }
      finally { loading = false }
    }, 4000)
    return () => { current = false; clearInterval(timer) }
  }, [waiting, accessKey])

  const runAction = useCallback(async (label, execute, startKey) => {
    if (liveAttempt.current) return
    const attempt = Symbol()
    liveAttempt.current = attempt
    setBusy(label)
    setError('')
    try {
      let { session } = await execute()
      if (liveAttempt.current !== attempt) return
      setSession(session)
      if (startKey && session && !session.startedAt && !session.finished && Date.parse(session.expiresAt) > Date.now()) {
        setBusy('Starting round…')
        const started = await postArcade({ action: 'start', accessKey: startKey })
        session = started.session
      }
      if (liveAttempt.current === attempt) {
        setSession(session)
        if (session?.finished) {
          setPendingInputs(null)
          notifyXPRefresh()
        }
      }
    } catch (err) {
      if (liveAttempt.current === attempt) setError(err.message)
    } finally {
      if (liveAttempt.current === attempt) {
        liveAttempt.current = null
        setBusy('')
      }
    }
  }, [])

  function enter(openRoom = null) {
    if (liveAttempt.current || busy || !walletClient || !wallet || !pass?.holder || (!recovery && !(entries?.remaining > 0))) return
    const key = (openRoom && selectedOpenRoom.current !== openRoom ? null : accessKey) || crypto.randomUUID()
    selectedOpenRoom.current = openRoom
    storeKey(storage, key)
    setAccessKey(key)
    const source = isLikelyBaseApp() ? 'base_app' : isMiniappDomain() ? 'farcaster' : 'web'
    if (invite || openRoom) {
      void runAction('Waiting for wallet signature…', async () => {
        if (openRoom) {
          const existing = await postArcade({ action: 'status', accessKey: key })
          if (existing.session) return existing
        }
        const timestamp = Date.now()
        const signature = await walletClient.signMessage({
          account: walletClient.account, message: arcadeJoinMessage(openRoom || invite, key, wallet, timestamp, Boolean(openRoom)),
        })
        return postArcade({ action: 'join', accessKey: key, ...(openRoom ? { openRoom } : { invite }), wallet, timestamp, signature, source })
      })
    } else {
      void runAction('Confirming x402 payment…', async () => {
        if (recovery) return postArcade({ action: 'recover', accessKey: key, recovery })
        const receipt = await postArcade({ action: 'status', accessKey: key })
        if (receipt.session) return receipt
        const limit = BigInt(Math.round(Number(game.price) * 1_000_000))
        const paidFetch = createX402FetchWithBuilderCode(fetch, walletClient, limit)
        try {
          return await postArcade({ action: 'checkout', mode, accessKey: key, wallet, source }, paidFetch)
        } catch (error) {
          if (error.recovery) {
            storeKey(`${storage}:receipt:${key}`, error.recovery)
            setRecovery(error.recovery)
          }
          throw error
        }
      }, mode !== 'duel' ? key : undefined)
    }
  }

  const practiceAvailable = import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(window.location.hostname) && mode !== 'duel'

  function startPractice() {
    if (!practiceAvailable || !pass?.holder || session || recovery || busy) return
    const now = Date.now()
    setError('')
    setSession({
      practice: true,
      key: crypto.randomUUID(),
      seed: crypto.getRandomValues(new Uint32Array(1))[0],
      startedAt: new Date(now).toISOString(),
      serverTime: now,
      expiresAt: new Date(now + (game.seconds + 90) * 1000).toISOString(),
    })
  }

  const finish = useCallback((actions) => {
    if (session?.practice) {
      try {
        const result = evaluateRun(mode, session.seed, actions, Date.now() - session.serverTime)
        setSession({ ...session, finished: true, score: result.score })
      } catch (error) {
        setSession(null)
        setError(error.message)
      }
      return
    }
    setPendingInputs(actions)
    void runAction('Verifying your score…', () => postArcade({ action: 'finish', accessKey, actions }))
  }, [accessKey, runAction, mode, session])

  async function copyInvite() {
    const link = new URL(GAME_PATHS.duel, window.location.origin)
    link.searchParams.set('room', session.invite)
    try {
      await navigator.clipboard.writeText(link.href)
      setCopied(true)
    } catch {
      setError('Copy the invitation link from the field below.')
    }
  }

  const expired = session && (roomExpired ||
    (!session.finished && session.startedAt && Date.parse(session.startedAt) + (game.seconds + 90) * 1000 <= Date.now()))
  const inviteLink = session?.invite ? `${window.location.origin}${GAME_PATHS.duel}?room=${session.invite}` : null
  const isPlaying = Boolean(session?.startedAt && !session.finished && !expired)
  const opponentLabel = session?.opponentFinished ? 'Finished' : session?.opponentStarted ? 'Playing' : session?.opponentJoined ? 'Ready' : 'Waiting for guest'
  const verified = Boolean(pass?.holder)
  const missingPass = Boolean(pass && !verified && !pass.unavailable)
  const limitReached = entries?.remaining === 0
  const newEntry = !session && !recovery
  const practiceRequested = import.meta.env.DEV && practiceAvailable && params.get('practice') === '1'
  const actionText = invite ? 'Join duel' : recovery ? 'Recover paid session' : mode === 'duel' ? 'Pay via x402 & Create Room' : 'Pay via x402 & Play'

  function resetRound() {
    const key = crypto.randomUUID()
    storeKey(storage, key)
    setAccessKey(key)
    setSession(null)
    setPendingInputs(null)
    setRecovery(null)
    setPassRefresh((count) => count + 1)
    setShowConfetti(false)
    setError('')
  }

  return (
    <main className="base-arcade" data-game={mode}>
      <EmbedMeta title={game.title} description={DESCRIPTIONS[mode]} />
      <Confetti active={showConfetti} onComplete={() => setShowConfetti(false)} />
      <Link className="arcade-home" to="/#early-access"><ArrowLeft size={20} aria-hidden="true" /> Back to NFT Pass Games</Link>
      <header className="arcade-header">
        <h1>{game.title}</h1>
        <p>{DESCRIPTIONS[mode]} <strong>{invite ? 'Free for the guest' : `${game.price} USDC via x402`}</strong></p>
      </header>
      {isConnected && (
        <div className="arcade-overview">
          {verified && <>
            <ArcadeStat icon={Gamepad2} label="Arcade entries left today" value={entries?.remaining == null ? '—' : `${entries.remaining}/${ARCADE_ENTRY_LIMIT}`} />
            <ArcadeStat icon={Clock} label="Reset (UTC)" value={clock.time} tone="clock" />
          </>}
          <ArcadeStat icon={verified ? CheckCircle : Ticket}
            label={verified ? 'NFT Holder' : abbreviated(wallet || address || '')}
            tone={verified ? 'verified' : missingPass ? 'missing' : 'check'}
            value={verified ? 'Verified' : missingPass ? 'NFT Required' : pass?.unavailable ? 'Check unavailable' : 'Checking Pass…'} />
        </div>
      )}
      <div className="arcade-layout">
        <section className="arcade-stage" aria-label={game.title + ' play area'}>
          <div className="arcade-stage-header">
            <span>{mode === 'pinball' ? 'Playfield' : 'Puzzle board'}</span>
            <span>{session?.practice ? 'Local practice' : isPlaying ? 'In play' : 'Preview'}</span>
          </div>
          {mode === 'duel' && verified && (
            <div className="arcade-seats" aria-label="Duel players">
              <div><span>{session ? (session.role === 'guest' ? 'Guest · You' : 'Host · You') : 'Host'}</span><strong>{session?.score ?? '—'}</strong></div>
              <div><span>{session?.role === 'guest' ? 'Host' : 'Guest'}</span><strong>{session?.opponentScore ?? (session ? opponentLabel : 'Waiting for guest')}</strong></div>
            </div>
          )}
          {isPlaying
            ? mode === 'pinball'
              ? <PinballPlay session={session} key={session.key ?? accessKey} storageKey={`arcade-inputs:${session.key ?? accessKey}`} onComplete={finish} />
              : <PuzzlePlay session={session} key={session.key ?? accessKey} storageKey={`arcade-inputs:${session.key ?? accessKey}`} onComplete={finish} />
            : <ArcadePreview mode={mode} />}
          {!isPlaying && (
            <div className="arcade-controls" aria-label="Round controls">
              {session?.finished && (
                <div className="arcade-result" aria-live="polite">
                  <span><strong>{session.score.toLocaleString('en-US')}</strong> Score</span>
                  {session.practice ? <p>Practice score. 0 XP awarded.</p> : <span><strong>+{session.xp.toLocaleString('en-US')}</strong> XP earned</span>}
                  {mode === 'duel' && <p>{session.opponentScore == null ? (expired ? 'The duel has ended.' : 'Your friend’s result is pending.') : `Opponent score: ${session.opponentScore}. ${session.score === session.opponentScore ? 'Draw.' : session.score > session.opponentScore ? 'You won.' : 'Your friend won.'}`}</p>}
                </div>
              )}
              {expired && !session?.finished && <p role="status">This round has expired.</p>}
              {inviteLink && !expired && !session.finished && (
                <div className="arcade-share">
                  <p>{session.opponentJoined ? 'Your friend has joined.' : 'Share the link with a friend who holds an Early Access NFT.'}</p>
                  <input readOnly aria-label="Duel invitation link" value={inviteLink} onFocus={(event) => event.target.select()} />
                  <button type="button" onClick={copyInvite}><Copy size={16} />{copied ? 'Copied' : 'Copy invite'}</button>
                  {!session.opponentJoined && <>
                    <p role="status">{session.openRoom ? 'This room is listed in Open rooms.' : 'This room is invite-only.'}</p>
                    <button type="button" disabled={Boolean(busy)} onClick={() => void runAction('Updating room visibility…',
                      () => postArcade({ action: 'duel-visibility', accessKey, open: !session.openRoom }))}>
                      {session.openRoom ? 'Hide from open rooms' : 'List in open rooms'}
                    </button>
                  </>}
                </div>
              )}
              {!isConnected ? <><h2><Lock size={20} /> Connect Your Wallet</h2><WalletConnect /></>
                : !pass ? <p role="status">Checking NFT Pass ownership…</p>
                  : pass.unavailable ? <button type="button" className="arcade-primary" onClick={() => setPassRefresh((count) => count + 1)}><RotateCw size={18} /> Retry NFT check</button>
                    : missingPass ? <>
                      <h2><Lock size={20} /> Early Access NFT required</h2>
                      <Link className="arcade-primary arcade-mint" to="/early-access"><Ticket size={18} /> Mint Early Access NFT</Link>
                      <button type="button" className="arcade-recheck" onClick={() => setPassRefresh((count) => count + 1)}>Check Pass again</button>
                    </>
                    : session?.practice ? <button type="button" className="arcade-primary" onClick={() => setSession(null)}>Back to game</button>
                      : busy ? <p role="status" className="arcade-busy"><RotateCw size={18} /> {busy}</p>
                      : practiceRequested && newEntry ? <button type="button" className="arcade-primary" onClick={startPractice}><Gamepad2 size={18} /> Play local practice</button>
                      : chainId !== 8453 ? <button type="button" className="arcade-primary" onClick={() => void switchChain({ chainId: 8453 }).catch(() => setError('Select Base mainnet in your wallet.'))}>Switch to Base</button>
                        : newEntry && entries?.unavailable ? <>
                          <p role="status">Your Pass is verified. Arcade entries are temporarily unavailable.</p>
                          <button type="button" className="arcade-primary" onClick={() => setPassRefresh((count) => count + 1)}><RotateCw size={18} /> Retry</button>
                          {import.meta.env.DEV && practiceAvailable && <button type="button" className="arcade-primary" onClick={startPractice}><Gamepad2 size={18} /> Play local practice</button>}
                        </>
                          : !session ? <button type="button" className="arcade-primary" disabled={!walletClient || (newEntry && (!entries || limitReached))} onClick={() => enter()}>
                            {newEntry && limitReached ? <><Lock size={18} /> Daily limit</> : <>{invite || recovery ? <Gamepad2 size={18} /> : <Coins size={18} />} {actionText}</>}
                          </button>
                            : !session.finished && !expired ? <button type="button" className="arcade-primary" disabled={mode === 'duel' && !session.opponentJoined} onClick={() => void runAction('Starting round…', () => postArcade({ action: 'start', accessKey }))}>{mode === 'duel' && !session.opponentJoined ? 'Waiting for friend' : 'Start round'}</button>
                              : !invite && (expired || !waiting) && <button type="button" className="arcade-primary" onClick={resetRound}>New {mode === 'duel' ? 'room' : 'round'}</button>}
            </div>
          )}
          {(error || (isPlaying && busy)) && <div className="arcade-feedback">
            {isPlaying && busy && <p className="arcade-message" role="status">{busy}</p>}
            {error && <p className="arcade-message arcade-error" role="alert">{error}</p>}
            {pendingInputs && error && !busy && !expired && <button type="button" className="arcade-submit-retry" onClick={() => finish(pendingInputs)}>Retry score submission</button>}
          </div>}
        </section>
        <aside className="arcade-info">
          {showDuelLobby && <section className="arcade-panel arcade-lobby" aria-label="Open rooms">
            <h2>Open rooms</h2>
            <p>Hosts have already paid. Joining uses one daily Arcade entry.</p>
            {limitReached && <p>Your daily entry limit has been reached.</p>}
            {!duelLobby ? <p role="status">Looking for open rooms…</p>
              : duelLobby.unavailable ? <p role="status">Open rooms are temporarily unavailable.</p>
                : duelLobby.rooms.length === 0 ? <p>No players are waiting.</p>
                  : <ul className="arcade-lobby-list">
                    {duelLobby.rooms.map((room) => <li key={room.id}>
                      <span>Host <strong>{room.host}</strong></span>
                      <button type="button" className="arcade-primary" disabled={Boolean(busy) || !walletClient || chainId !== 8453 || !(entries?.remaining > 0)}
                        onClick={() => enter(room.id)}>Accept match</button>
                    </li>)}
                  </ul>}
          </section>}
          <div className="arcade-panel">
            <h2>Round details</h2>
            <dl><div><dt>{mode === 'duel' ? 'Room price' : 'Entry'}</dt><dd>{invite ? 'Free for the guest' : `${game.price} USDC`}</dd></div>
              <div><dt>Time limit</dt><dd>{game.seconds} seconds</dd></div><div><dt>XP per player</dt><dd>{game.xp}</dd></div>
              <div><dt>Jackpot chance</dt><dd>{ARCADE_XP.jackpotPercent}% per qualifying round</dd></div>
              <div><dt>Daily Arcade entries</dt><dd>{ARCADE_ENTRY_LIMIT} shared · 00:00 UTC reset</dd></div></dl>
            <p>{mode === 'pinball' ? 'Use the arrow keys or tap the flippers. After your first flipper hit, bumpers score 100 points and flipper hits score 25.'
              : mode === 'puzzle' ? 'Finish the puzzle in fewer moves for more XP. Untimed actions and idle rounds do not earn XP.'
                : 'Fewer moves wins when both players solve the puzzle. Otherwise, more correctly placed tiles wins. Equal scores draw.'}</p>
          </div>
          {mode === 'pinball' && <div className="arcade-panel">
            <h2>Daily leaderboard</h2>
            <p>Best score per wallet. Resets at 00:00 UTC.</p>
            {leaders?.length ? <ol className="arcade-leaders">{leaders.map(({ wallet, score }) => <li key={wallet}><span>{abbreviated(wallet)}</span><strong>{score.toLocaleString('en-US')}</strong></li>)}</ol>
              : <p>{leaders ? 'No scores yet today.' : 'Leaderboard is currently unavailable.'}</p>}
          </div>}
        </aside>
      </div>
    </main>
  )
}
