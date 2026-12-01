import { PINBALL_BUMPERS, PINBALL_HEIGHT as HEIGHT, PINBALL_WIDTH as WIDTH } from './game'

const playfields = new WeakMap()
const SCALE = 2
const pivotPoints = [[52, 380], [268, 380]]

function line(ctx, points, color, width) {
  ctx.beginPath()
  points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}

function circle(ctx, x, y, radius, color) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
}

function text(ctx, value, x, y, size, color, align = 'center') {
  ctx.textAlign = align
  ctx.fillStyle = color
  ctx.font = `700 ${size}px "Arial Narrow", Arial, sans-serif`
  ctx.fillText(value, x, y)
}

function drawPlayfield(ctx) {
  const cabinet = ctx.createLinearGradient(0, 0, WIDTH, 0)
  cabinet.addColorStop(0, '#121519')
  cabinet.addColorStop(.055, '#454b50')
  cabinet.addColorStop(.12, '#20262b')
  cabinet.addColorStop(.89, '#1d2227')
  cabinet.addColorStop(.95, '#4e5459')
  cabinet.addColorStop(1, '#15181c')
  ctx.fillStyle = cabinet
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(10, 9, 300, 426, [25, 25, 13, 13])
  ctx.clip()
  const paint = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT)
  paint.addColorStop(0, '#1c3d4c')
  paint.addColorStop(.53, '#102b35')
  paint.addColorStop(1, '#0c1d24')
  ctx.fillStyle = paint
  ctx.fillRect(10, 9, 300, 426)

  // Screen-printed bands are painted below the mechanical pieces.
  ctx.save()
  ctx.translate(-45, 157)
  ctx.rotate(-.46)
  for (const [offset, color, width] of [[0, '#244d5a', 17], [24, '#d36f39', 8], [38, '#44747b', 3], [302, '#284a50', 31]]) {
    ctx.fillStyle = color
    ctx.fillRect(0, offset, 400, width)
  }
  ctx.restore()
  for (let y = 23; y < 429; y += 6) {
    ctx.fillStyle = y % 2 ? '#a0d1db09' : '#06121619'
    ctx.fillRect(10, y, 300, 1)
  }

  text(ctx, 'BASE', 160, 65, 29, '#e8e7d5')
  text(ctx, 'P I N B A L L', 160, 82, 9, '#e6a675')
  for (const x of [100, 160, 220]) {
    line(ctx, [[x - 11, 325], [x, 313], [x + 11, 325]], '#617e80', 2)
  }

  const drain = ctx.createLinearGradient(0, 397, 0, 435)
  drain.addColorStop(0, '#122b3333')
  drain.addColorStop(1, '#03090d')
  ctx.fillStyle = drain
  ctx.fillRect(10, 397, 300, 38)
  ctx.restore()

  ctx.beginPath()
  ctx.roundRect(9, 8, 302, 428, [26, 26, 14, 14])
  ctx.strokeStyle = '#11181a'
  ctx.lineWidth = 6
  ctx.stroke()
  ctx.strokeStyle = '#869294'
  ctx.lineWidth = 1
  ctx.stroke()

  for (const x of [17, 303]) {
    for (const y of [42, 100, 174, 252, 333, 406]) {
      circle(ctx, x, y, 3.3, '#11181b')
      circle(ctx, x - .3, y - .4, 2.1, '#a0a1a0')
      line(ctx, [[x - 1, y + 1], [x + 1, y - 1]], '#313c42', .8)
    }
  }
  for (const [x, y] of PINBALL_BUMPERS) {
    circle(ctx, x + 2, y + 4, 24, '#060c12a6')
    circle(ctx, x, y, 22, '#d2e2e1')
    circle(ctx, x, y, 20, '#10252d')
    circle(ctx, x, y, 16, '#a6492b')
    circle(ctx, x, y - 2, 14, '#ef9c66')
    circle(ctx, x, y, 10, '#a6492b')
    text(ctx, '+100', x, y + 3, 8, '#fff1d9')
  }
  for (const [x, y] of pivotPoints) {
    circle(ctx, x, y, 9, '#0d1115')
    circle(ctx, x, y, 6, '#7b878f')
  }
  text(ctx, 'BALL RETURN', 160, 427, 7, '#7f9395')
}

function drawFlipper(ctx, index, active) {
  const [x, y] = pivotPoints[index]
  ctx.save()
  ctx.translate(x, y)
  if (index) ctx.scale(-1, 1)
  ctx.rotate(active ? -.42 : .15)
  ctx.lineCap = 'round'
  line(ctx, [[0, 3], [93, 3]], '#050a0ed9', 14)
  line(ctx, [[0, 0], [93, 0]], '#91452e', 13)
  line(ctx, [[0, -1], [92, -1]], active ? '#fff4d5' : '#c4cfcb', 8)
  circle(ctx, 0, -1, 3, '#44545b')
  ctx.restore()
}

export function paintPinball(canvas, ball) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  let plate = playfields.get(canvas)
  if (!plate) {
    plate = document.createElement('canvas')
    plate.width = WIDTH * SCALE
    plate.height = HEIGHT * SCALE
    const art = plate.getContext('2d')
    if (!art) return
    art.scale(SCALE, SCALE)
    drawPlayfield(art)
    playfields.set(canvas, plate)
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(plate, 0, 0, canvas.width, canvas.height)
  ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0)
  if (ball.cooldown >= 6) {
    const hit = PINBALL_BUMPERS.find(([x, y]) => Math.hypot(ball.x - x, ball.y - y) < 50)
    if (hit) {
      ctx.beginPath()
      ctx.arc(hit[0], hit[1], 25, 0, Math.PI * 2)
      ctx.strokeStyle = '#ffe0a6'
      ctx.lineWidth = 2
      ctx.stroke()
    }
  }
  drawFlipper(ctx, 0, ball.tick < ball.leftUntil)
  drawFlipper(ctx, 1, ball.tick < ball.rightUntil)
  if (!ball.balls) return

  const { x, y } = ball
  circle(ctx, x + 3, y + 4, 6.6, '#03080ccd')
  const steel = ctx.createRadialGradient(x - 2, y - 3, 1, x, y, 6.4)
  steel.addColorStop(0, '#fffdf3')
  steel.addColorStop(.37, '#dce7ed')
  steel.addColorStop(.76, '#8fa1ac')
  steel.addColorStop(1, '#3c515a')
  circle(ctx, x, y, 6.4, steel)
}
