import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Gamepad2,
  RotateCcw,
  Star,
  Timer,
} from 'lucide-react'
import { Modal } from '../Dialogs'
import { appStorageKey } from '../data'
import './mini-arcade.css'

const roundMs = 20_000
const lanes = [26, 65, 104, 143, 182]
const width = 208
const height = 124
const fishY = 99
const fish = [
  '      pp       ',
  ' p   pggppp    ',
  ' pp pggggggpp  ',
  ' pppggggccwggp ',
  '  ppgggcccikggp',
  ' pppgggcccgggp ',
  ' pp pggggggpp  ',
  ' p   pbpppp    ',
  '      pp       ',
]
const star = [
  '    a    ',
  '   aYa   ',
  '   aYa   ',
  'aaaYYYaaa',
  ' aYYYYYa ',
  '  aYYYa  ',
  '  aYaYa  ',
  ' aa   aa ',
]
const colors: Record<string, string> = {
  p: '#ee8362',
  g: '#ffb57b',
  c: '#ffe1a2',
  b: '#d27269',
  w: '#fff4c7',
  i: '#fff9d8',
  k: '#263c5d',
  a: '#eab459',
  Y: '#fff19a',
}
type Drop = { lane: number; born: number; arrives: number; caught?: boolean }
function dropsForRound(): Drop[] {
  const drops: Drop[] = []
  let previous = 2
  for (let born = 150; born + 2100 < roundMs; born += born < 9000 ? 900 : 730) {
    const lane =
      drops.length === 0
        ? 2
        : (previous + 1 + Math.floor(Math.random() * 4)) % lanes.length
    const travel = Math.round(2300 - (520 * born) / roundMs)
    drops.push({ lane, born, arrives: born + travel })
    previous = lane
  }
  return drops
}
function sprite(
  ctx: CanvasRenderingContext2D,
  rows: string[],
  x: number,
  y: number,
  scale: number,
  flip = false,
) {
  x = Math.round(x)
  y = Math.round(y)
  for (let row = 0; row < rows.length; row++) {
    const pixels = rows[row]
    for (let col = 0; col < pixels.length; col++) {
      const color = colors[pixels[col]]
      if (!color) continue
      ctx.fillStyle = color
      ctx.fillRect(
        x + (flip ? pixels.length - col - 1 : col) * scale,
        y + row * scale,
        scale,
        scale,
      )
    }
  }
}
function paint(
  ctx: CanvasRenderingContext2D,
  elapsed: number,
  position: number,
  facing: number,
  drops: Drop[],
) {
  // Integer pixel art keeps the handheld scene crisp at any CSS scale.
  for (const [y, color] of [
    [0, '#153851'],
    [32, '#17435b'],
    [62, '#1c5363'],
    [89, '#23616a'],
  ] as const) {
    ctx.fillStyle = color
    ctx.fillRect(0, y, width, height - y)
  }
  ctx.fillStyle = '#205768'
  for (let i = 0; i < 5; i++) {
    const x = 20 + i * 43
    for (let y = 0; y < 85; y += 7)
      ctx.fillRect(x - Math.floor(y * 0.3), y, 5, 7)
  }
  for (let i = 0; i < 22; i++) {
    const x = (i * 47 + 11) % width,
      y = 12 + ((i * 29 + Math.floor(elapsed / 290) * -1) % 90)
    ctx.fillStyle = i % 4 ? '#47818b' : '#82b8ae'
    ctx.fillRect(x, y < 0 ? y + 90 : y, 1 + (i % 4 === 0 ? 1 : 0), 1)
  }
  ctx.fillStyle = '#25495b'
  ctx.fillRect(0, height - 6, width, 6)
  for (let x = 0; x < width; x += 7) {
    const y = height - 6 - ((x * 13) % 6)
    ctx.fillStyle = x % 3 ? '#417973' : '#5d9680'
    ctx.fillRect(x, y, 7, height - y)
  }
  for (const x of [5, 11, 164, 193, 199]) {
    const top = height - 13 - (x % 13)
    ctx.fillStyle = '#5a9480'
    ctx.fillRect(x, top, 2, height - top)
    ctx.fillRect(x - 3, top + 4, 3, 2)
    ctx.fillRect(x + 1, top + 9, 3, 2)
  }
  for (const x of [24, 170]) {
    const ground = height - 4
    ctx.fillStyle = '#aa706d'
    ctx.fillRect(x, ground - 11, 3, 11)
    ctx.fillRect(x - 3, ground - 7, 4, 2)
    ctx.fillRect(x - 4, ground - 11, 2, 5)
    ctx.fillRect(x + 2, ground - 9, 5, 2)
    ctx.fillRect(x + 5, ground - 14, 2, 6)
    ctx.fillStyle = '#d0967d'
    ctx.fillRect(x + 5, ground - 14, 2, 2)
    ctx.fillRect(x, ground - 12, 3, 2)
  }
  for (const drop of drops) {
    if (elapsed < drop.born || elapsed > drop.arrives + 500) continue
    const x = lanes[drop.lane]
    const y =
      4 + ((fishY - 4) * (elapsed - drop.born)) / (drop.arrives - drop.born)
    if (drop.caught) {
      const t = (elapsed - drop.arrives) / 500
      ctx.fillStyle = '#fff1a9'
      for (let i = 0; i < 5; i++) {
        const angle = (i * 2 * Math.PI) / 5
        ctx.fillRect(
          Math.round(x + Math.cos(angle) * (4 + t * 12)),
          Math.round(fishY + Math.sin(angle) * (4 + t * 12) - t * 8),
          2,
          2,
        )
      }
    } else {
      ctx.fillStyle = '#618f8b'
      ctx.fillRect(x, Math.round(y - 5), 1, 2)
      sprite(ctx, star, x - 9, y - 8, 2)
    }
  }
  sprite(
    ctx,
    fish,
    position - 15,
    fishY - 9 + Math.sin(elapsed / 210) * 0.8,
    2,
    facing < 0,
  )
}
function bestFor(key: string) {
  try {
    const n = Number(localStorage.getItem(key))
    return Number.isSafeInteger(n) && n >= 0 ? n : 0
  } catch {
    return 0
  }
}

type Props = { playerKey: string; onClose: () => void }
export function MiniArcade({ playerKey, onClose }: Props) {
  return (
    <Modal title="小鱼接星" close={onClose}>
      <Game key={playerKey} playerKey={playerKey} onClose={onClose} />
    </Modal>
  )
}

function Game({ playerKey, onClose }: Props) {
  const key = appStorageKey('moyu.starfish.best.' + encodeURIComponent(playerKey))
  const canvas = useRef<HTMLCanvasElement>(null)
  const lane = useRef(2),
    direction = useRef(1),
    finished = useRef(false)
  const [round, setRound] = useState(0),
    [seconds, setSeconds] = useState(20)
  const [score, setScore] = useState(0),
    [best, setBest] = useState(() => bestFor(key))
  const [displayLane, setDisplayLane] = useState(2),
    [ended, setEnded] = useState(false)
  const move = (dx: number) => {
    if (finished.current) return
    const next = Math.max(0, Math.min(lanes.length - 1, lane.current + dx))
    direction.current = dx
    lane.current = next
    setDisplayLane(next)
  }
  useEffect(() => {
    const board = canvas.current
    const ctx = board?.getContext('2d')
    if (!board || !ctx) return
    lane.current = 2
    direction.current = 1
    finished.current = false
    setDisplayLane(2)
    setSeconds(20)
    setScore(0)
    setEnded(false)
    board.focus({ preventScroll: true })
    const drops = dropsForRound()
    let last = performance.now(),
      elapsed = 0,
      position = lanes[2],
      frame = 0,
      points = 0
    const onVisibility = () => {
      last = performance.now()
    }
    const draw = (now: number) => {
      const dt = document.hidden ? 0 : Math.max(0, now - last)
      last = now
      elapsed = Math.min(roundMs, elapsed + dt)
      position += (lanes[lane.current] - position) * (1 - Math.exp(-dt / 50))
      for (const drop of drops)
        if (drop.caught === undefined && elapsed >= drop.arrives) {
          drop.caught = drop.lane === lane.current
          if (drop.caught) {
            points++
            setScore(points)
          }
        }
      setSeconds(Math.ceil((roundMs - elapsed) / 1000))
      paint(ctx, elapsed, position, direction.current, drops)
      if (elapsed >= roundMs) {
        finished.current = true
        setEnded(true)
        const bestScore = Math.max(points, bestFor(key))
        setBest(bestScore)
        try {
          localStorage.setItem(key, String(bestScore))
        } catch {
          /* Play remains available without storage. */
        }
        return
      }
      frame = requestAnimationFrame(draw)
    }
    const keyboard = (e: KeyboardEvent) => {
      if (
        finished.current ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')
      )
        return
      e.preventDefault()
      e.stopPropagation()
      move(e.key === 'ArrowLeft' ? -1 : 1)
    }
    document.addEventListener('keydown', keyboard, true)
    document.addEventListener('visibilitychange', onVisibility)
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', keyboard, true)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [round, key])

  return (
    <section className="mini-arcade" aria-label="接星游戏">
      <div className="mini-scoreboard">
        <span>
          <Timer size={15} /> 剩余{' '}
          <strong aria-label="剩余秒数">{seconds}</strong> 秒
        </span>
        <span>
          <Star size={15} /> 得分 <strong aria-label="当前得分">{score}</strong>
        </span>
        <span>
          本机最佳 <strong aria-label="本机最佳分数">{best}</strong>
        </span>
      </div>
      <div className="mini-screen">
        <canvas
          data-focus
          tabIndex={0}
          ref={canvas}
          width={width}
          height={height}
          aria-label={'小鱼在第 ' + (displayLane + 1) + ' 条泳道，共 5 条泳道'}
          role="img"
        />
        {ended && (
          <div className="mini-finish">
            <Gamepad2 size={24} />
            <h3>时间到</h3>
            <p role="status">本局接到 {score} 颗星</p>
            <div>
              <button type="button" onClick={() => setRound((r) => r + 1)}>
                <RotateCcw size={14} />
                再开一局
              </button>
              <button type="button" onClick={onClose}>
                回到街机厅
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="mini-instructions">
        用左右键或下方按钮移动，在 20 秒内接住落下的星星。
      </div>
      <div className="mini-pad">
        <button
          type="button"
          aria-label="向左游"
          disabled={ended}
          onClick={() => move(-1)}
        >
          <ArrowLeft />左
        </button>
        <button
          type="button"
          aria-label="向右游"
          disabled={ended}
          onClick={() => move(1)}
        >
          右<ArrowRight />
        </button>
      </div>
    </section>
  )
}
