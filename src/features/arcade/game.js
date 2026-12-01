export const ARCADE_XP = { participation: 3500, good: 7000, excellent: 14000, expert: 28000, jackpot: 224000, jackpotPercent: 2 }
export const ARCADE_XP_LABEL = '3.5K–224K XP'
export const ARCADE_ENTRY_LIMIT = 3

export const ARCADE_GAMES = {
  pinball: { title: 'Base Pinball', seconds: 35, price: '0.05', xp: ARCADE_XP_LABEL },
  puzzle: { title: 'Base Puzzle Rush', seconds: 60, price: '0.05', xp: ARCADE_XP_LABEL },
  duel: { title: 'Friend Duel', seconds: 60, price: '0.10', xp: ARCADE_XP_LABEL },
}

export const PINBALL_WIDTH = 320
export const PINBALL_HEIGHT = 450
export const PINBALL_BUMPERS = [[104, 114], [213, 141], [157, 228]]
export const PINBALL_TICKS = ARCADE_GAMES.pinball.seconds * 60
export const PINBALL_FRAME = 1000 / 60
export const PUZZLE_MOVE_LIMIT = 240

function generator(seed) {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 0x100000000
  }
}

const solved = [1, 2, 3, 4, 5, 6, 7, 8, 0]
const adjacent = (a, b) => Math.abs(a % 3 - b % 3) + Math.abs(Math.floor(a / 3) - Math.floor(b / 3)) === 1
export function puzzleMove(board, tile) {
  const from = board.indexOf(tile)
  const empty = board.indexOf(0)
  if (!Number.isInteger(tile) || tile <= 0 || from < 0 || !adjacent(from, empty)) return null
  const next = [...board]
  next[empty] = tile
  next[from] = 0
  return next
}

export function createPuzzle(seed) {
  const random = generator(seed)
  let board = [...solved]
  let previous = -1
  for (let i = 0; i < 18; i += 1) {
    const empty = board.indexOf(0)
    const neighbors = board.map((value, index) => ({ value, index })).filter(({ index }) => index !== previous && adjacent(index, empty))
    const pick = neighbors[Math.floor(random() * neighbors.length)]
    board = puzzleMove(board, pick.value)
    previous = empty
  }
  return isSolved(board) ? puzzleMove(board, 8) : board
}

export const isSolved = (board) => board.every((tile, index) => tile === solved[index])

export function createPinball(seed) {
  return { x: 260 + seed % 7, y: 367, vx: -2.5 - (seed % 4) / 6, vy: -10.7, score: 0, balls: 3, tick: 0, cooldown: 0, flips: 0, input: 0, leftUntil: 0, rightUntil: 0 }
}

export function stepPinball(ball, flippers) {
  if (ball.balls === 0 || ball.tick >= PINBALL_TICKS) return
  ball.tick += 1
  const pressed = flippers & ~ball.input
  if (pressed & 1) ball.leftUntil = ball.tick + 13
  if (pressed & 2) ball.rightUntil = ball.tick + 13
  ball.input = flippers
  ball.cooldown = Math.max(0, ball.cooldown - 1)
  ball.vy = Math.min(ball.vy + 0.16, 11)
  ball.x += ball.vx
  ball.y += ball.vy
  if (ball.x < 11 || ball.x > 309) {
    ball.x = Math.max(11, Math.min(309, ball.x))
    ball.vx *= -0.94
  }
  if (ball.y < 12) {
    ball.y = 12
    ball.vy = Math.abs(ball.vy) * 0.9
  }
  for (const [x, y] of PINBALL_BUMPERS) {
    const dx = ball.x - x
    const dy = ball.y - y
    const distance = Math.hypot(dx, dy)
    if (distance < 29 && distance > 0) {
      ball.x = x + (dx / distance) * 29
      ball.y = y + (dy / distance) * 29
      ball.vx = (dx / distance) * 5.6
      ball.vy = (dy / distance) * 6.7
      if (ball.flips && !ball.cooldown) {
        ball.score += 100
        ball.cooldown = 12
      }
    }
  }
  if (ball.vy > 0 && ball.y >= 372 && ball.y <= 395) {
    const left = ball.x >= 48 && ball.x <= 158 && ball.tick < ball.leftUntil
    const right = ball.x >= 162 && ball.x <= 272 && ball.tick < ball.rightUntil
    if (left || right) {
      ball.vx = left ? 2.7 : -2.7
      ball.vy = -9.5
      ball.flips += 1
      ball.score += 25
    }
  }
  if (ball.y > PINBALL_HEIGHT) {
    const remaining = ball.balls - 1
    Object.assign(ball, { x: remaining % 2 ? 244 : 76, y: 361, vx: remaining % 2 ? -3.5 : 3.5, vy: -10.5, balls: remaining })
  }
}

export function evaluateRun(mode, seed, actions, elapsed) {
  const game = ARCADE_GAMES[mode]
  if (!game || !Array.isArray(actions) || !Number.isFinite(elapsed) || elapsed < 0 || elapsed > (game.seconds + 90) * 1000) {
    throw new Error('This run has expired.')
  }
  if (mode === 'pinball') {
    if (actions.length > PINBALL_TICKS) throw new Error('Too many input changes.')
    let previous = -1
    for (const action of actions) {
      if (!Array.isArray(action) || action.length !== 2) throw new Error('Invalid flipper input.')
      const [tick, states] = action
      if (!Number.isInteger(tick) || tick <= previous || tick >= PINBALL_TICKS || !Number.isInteger(states) || states < 0 || states > 3) throw new Error('Invalid flipper input.')
      previous = tick
    }
    const ball = createPinball(seed)
    let offset = 0
    let flippers = 0
    while (ball.balls && ball.tick < PINBALL_TICKS) {
      if (actions[offset]?.[0] === ball.tick) flippers = actions[offset++][1]
      stepPinball(ball, flippers)
    }
    if (offset !== actions.length || elapsed + 500 < ball.tick * PINBALL_FRAME) throw new Error('The pinball run is still in progress.')
    const xp = ball.flips > 0
      ? ball.score >= 1000 ? ARCADE_XP.expert : ball.score >= 525 ? ARCADE_XP.excellent : ball.score >= 350 ? ARCADE_XP.good : ARCADE_XP.participation
      : 0
    return { score: ball.score, xp, moves: ball.flips, solved: false }
  }

  if (actions.length > PUZZLE_MOVE_LIMIT) throw new Error('Too many puzzle moves.')
  let board = createPuzzle(seed)
  const visited = new Set([board.join('')])
  let previousTime = -1
  for (const action of actions) {
    if (!Array.isArray(action) || action.length !== 2) throw new Error('Invalid puzzle move.')
    const [time, tile] = action
    if (!Number.isInteger(time) || time <= previousTime || time > Math.min(60_000, elapsed + 250) || isSolved(board)) throw new Error('Invalid puzzle move.')
    board = puzzleMove(board, tile)
    if (!board) throw new Error('Invalid puzzle move.')
    visited.add(board.join(''))
    previousTime = time
  }
  const complete = isSolved(board)
  if (!complete && elapsed < 59_000) throw new Error('The puzzle timer is still running.')
  const correct = board.filter((tile, index) => tile !== 0 && tile === solved[index]).length
  const score = complete ? 1000 - actions.length : correct * 100
  let xp = 0
  if (complete || visited.size >= 7) {
    xp = ARCADE_XP.participation
    if (mode === 'puzzle' && complete) {
      xp = actions.length <= 16 ? ARCADE_XP.expert : actions.length <= 24 ? ARCADE_XP.excellent : ARCADE_XP.good
    }
  }
  return { score: mode === 'duel' && xp === 0 ? 0 : score, xp, moves: actions.length, solved: complete }
}
