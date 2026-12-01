import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  PINBALL_FRAME, PINBALL_HEIGHT, PINBALL_TICKS, PINBALL_WIDTH, PUZZLE_MOVE_LIMIT,
  createPinball, createPuzzle, isSolved, puzzleMove, stepPinball,
} from './game'
import { paintPinball } from './pinballArt'

function loadInputs(storageKey) {
  try {
    const inputs = JSON.parse(sessionStorage.getItem(storageKey))
    return Array.isArray(inputs) ? inputs : []
  } catch {
    return []
  }
}

function saveInputs(storageKey, inputs) {
  try { sessionStorage.setItem(storageKey, JSON.stringify(inputs)) } catch { /* Browser storage can be unavailable. */ }
}

function elapsedFromServer(session) {
  const offset = Math.max(0, session.serverTime - Date.parse(session.startedAt))
  const openedAt = performance.now()
  return () => offset + performance.now() - openedAt
}

function ArcadeHud({ items, urgent = false }) {
  return (
    <dl className="arcade-hud">
      {items.map(([label, value]) => (
        <div key={label} className={urgent && label === 'Time' ? 'is-urgent' : undefined}>
          <dt>{label}</dt><dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function PinballCanvas({ canvas }) {
  return <canvas ref={canvas} width={PINBALL_WIDTH * 2} height={PINBALL_HEIGHT * 2} aria-label="Base Pinball playfield" />
}

function PuzzleBoard({ board, onMove, ended }) {
  const tray = useRef(null)
  const previousPositions = useRef(new Map())
  useLayoutEffect(() => {
    if (!onMove || !tray.current) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const positions = new Map()
    for (const tile of tray.current.querySelectorAll('[data-tile]')) {
      const x = tile.offsetLeft
      const y = tile.offsetTop
      const previous = previousPositions.current.get(tile.dataset.tile)
      positions.set(tile.dataset.tile, { x, y })
      if (!reducedMotion && previous && (previous.x !== x || previous.y !== y)) {
        tile.getAnimations().forEach((animation) => animation.cancel())
        tile.animate([
          { transform: `translate(${previous.x - x}px, ${previous.y - y}px)`, zIndex: 1 },
          { transform: 'translate(0, 0)', zIndex: 1 },
        ], { duration: 145, easing: 'ease-out' })
      }
    }
    previousPositions.current = positions
  }, [board, onMove])

  return (
    <div className="arcade-puzzle" ref={tray} aria-label="Sliding puzzle">
      {board.map((tile, index) => {
        const className = tile ? (tile === index + 1 ? 'is-placed' : '') : 'is-empty'
        if (!tile || !onMove) return <span key={tile} className={className} aria-hidden="true">{tile || ''}</span>
        return <button type="button" key={tile} data-tile={tile} className={className}
          aria-label={`Tile ${tile}, row ${Math.floor(index / 3) + 1}, column ${index % 3 + 1}`}
          disabled={ended || !puzzleMove(board, tile)} onClick={() => onMove(tile)}>{tile}</button>
      })}
    </div>
  )
}

export function ArcadePreview({ mode }) {
  const canvas = useRef(null)
  useEffect(() => {
    if (mode === 'pinball' && canvas.current) paintPinball(canvas.current, createPinball(3))
  }, [mode])
  const puzzle = [1, 3, 6, 5, 2, 0, 4, 7, 8]
  return (
    <div className="arcade-play arcade-preview" aria-label="Game preview">
      {mode === 'pinball' ? (
        <>
          <ArcadeHud items={[[ 'Score', '0000' ], ['Balls', 3], ['Time', '35s']]} />
          <PinballCanvas canvas={canvas} />
          <div className="arcade-preview-controls"><kbd>←</kbd><span>Left flipper</span><kbd>→</kbd><span>Right flipper</span></div>
        </>
      ) : (
        <>
          <ArcadeHud items={[[ 'Moves', '00' ], ['Time', '60s']]} />
          <PuzzleBoard board={puzzle} />
          <p className="arcade-note">Arrange the tiles from 1 to 8.</p>
        </>
      )}
    </div>
  )
}

export function PinballPlay({ session, storageKey, onComplete }) {
  const canvas = useRef(null)
  const held = useRef(new Map())
  const bufferedPresses = useRef(0)

  function setFlipper(source, bit, pressed) {
    if (pressed && !held.current.has(source)) {
      held.current.set(source, bit)
      bufferedPresses.current |= bit
    } else if (!pressed) {
      held.current.delete(source)
    }
  }
  const [hud, setHud] = useState({ score: 0, balls: 3, seconds: 35 })
  const [sent, setSent] = useState(false)
  const finish = useRef(onComplete)
  finish.current = onComplete

  useEffect(() => {
    const inputs = loadInputs(storageKey)
    const ball = createPinball(session.seed)
    const elapsed = elapsedFromServer(session)
    let mask = 0
    let offset = 0
    let frame
    function animate() {
      const target = Math.min(PINBALL_TICKS, Math.floor(elapsed() / PINBALL_FRAME))
      while (ball.tick < target && ball.balls) {
        if (inputs[offset]?.[0] === ball.tick) {
          mask = inputs[offset++][1]
        } else if (offset === inputs.length && ball.tick === target - 1) {
          let nextMask = bufferedPresses.current
          bufferedPresses.current = 0
          for (const bit of held.current.values()) nextMask |= bit
          if (nextMask !== mask) {
            mask = nextMask
            inputs.push([ball.tick, mask])
            offset += 1
            saveInputs(storageKey, inputs)
          }
        }
        stepPinball(ball, mask)
      }
      if (canvas.current) paintPinball(canvas.current, ball)
      const seconds = Math.max(0, Math.ceil((PINBALL_TICKS - ball.tick) / 60))
      setHud((current) => current.score === ball.score && current.balls === ball.balls && current.seconds === seconds
        ? current : { score: ball.score, balls: ball.balls, seconds })
      if (ball.balls && ball.tick < PINBALL_TICKS) frame = requestAnimationFrame(animate)
      else {
        setSent(true)
        finish.current(inputs)
      }
    }

    const keys = { ArrowLeft: 1, KeyA: 1, ArrowRight: 2, KeyD: 2 }
    const down = (event) => {
      const bit = keys[event.code]
      if (!bit || event.altKey || event.metaKey || event.ctrlKey || event.target?.matches?.('input,textarea')) return
      event.preventDefault()
      setFlipper(event.code, bit, true)
    }
    const up = (event) => setFlipper(event.code, keys[event.code], false)
    const release = () => {
      held.current.clear()
      bufferedPresses.current = 0
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', release)
    frame = requestAnimationFrame(animate)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', release)
    }
  }, [session, storageKey])

  return (
    <div className="arcade-play">
      <ArcadeHud items={[['Score', String(hud.score).padStart(4, '0')], ['Balls', hud.balls], ['Time', `${hud.seconds}s`]]} urgent={hud.seconds <= 10} />
      <PinballCanvas canvas={canvas} />
      <div className="arcade-flippers">
        {[[1, 'Left flipper', ChevronLeft], [2, 'Right flipper', ChevronRight]].map(([bit, label, Icon]) => (
          <button key={bit} type="button" disabled={sent} onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId)
            setFlipper(event.pointerId, bit, true)
          }} onLostPointerCapture={(event) => setFlipper(event.pointerId, bit, false)}
          onPointerUp={(event) => setFlipper(event.pointerId, bit, false)}
          onPointerCancel={(event) => setFlipper(event.pointerId, bit, false)}
          onBlur={() => {
            setFlipper(`flipper-${bit}-Space`, bit, false)
            setFlipper(`flipper-${bit}-Enter`, bit, false)
          }}
          onKeyDown={(event) => {
            if (event.code === 'Space' || event.code === 'Enter') setFlipper(`flipper-${bit}-${event.code}`, bit, true)
          }}
          onKeyUp={(event) => {
            if (event.code === 'Space' || event.code === 'Enter') setFlipper(`flipper-${bit}-${event.code}`, bit, false)
          }}>
            <Icon size={17} />{label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function PuzzlePlay({ session, storageKey, onComplete }) {
  const [board, setBoard] = useState(() => loadInputs(storageKey).reduce((tiles, [, tile]) => puzzleMove(tiles, tile) ?? tiles, createPuzzle(session.seed)))
  const boardRef = useRef(board)
  const [initialInputs] = useState(() => loadInputs(storageKey))
  const inputs = useRef(initialInputs)
  const [elapsed] = useState(() => elapsedFromServer(session))
  const [seconds, setSeconds] = useState(60)
  const [moves, setMoves] = useState(inputs.current.length)
  const ended = useRef(false)
  const finish = useRef(onComplete)
  finish.current = onComplete

  useEffect(() => {
    function update() {
      if (ended.current) return
      const remaining = Math.max(0, Math.ceil((60_000 - elapsed()) / 1000))
      setSeconds(remaining)
      if (remaining === 0 || isSolved(boardRef.current)) {
        ended.current = true
        finish.current(inputs.current)
      }
    }
    const timer = setInterval(update, 100)
    update()
    return () => clearInterval(timer)
  }, [elapsed])

  function move(tile) {
    if (ended.current || inputs.current.length >= PUZZLE_MOVE_LIMIT) return
    const time = Math.max(Math.floor(elapsed()), (inputs.current.at(-1)?.[0] ?? -1) + 1)
    if (time >= 60_000) return
    const next = puzzleMove(boardRef.current, tile)
    if (!next) return
    inputs.current.push([time, tile])
    saveInputs(storageKey, inputs.current)
    boardRef.current = next
    setBoard(next)
    setMoves(inputs.current.length)
    if (isSolved(next)) {
      ended.current = true
      finish.current(inputs.current)
    }
  }

  return (
    <div className="arcade-play">
      <ArcadeHud items={[['Moves', String(moves).padStart(2, '0')], ['Time', `${seconds}s`]]} urgent={seconds <= 10} />
      <PuzzleBoard board={board} onMove={move} ended={ended.current || seconds === 0 || moves >= PUZZLE_MOVE_LIMIT} />
      <p className="arcade-note">{moves >= PUZZLE_MOVE_LIMIT && !ended.current ? 'Move limit reached.' : 'Arrange 1–8 from left to right, with the empty square last.'}</p>
    </div>
  )
}
