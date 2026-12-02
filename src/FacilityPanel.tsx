import { useEffect, useRef, useState } from 'react'
import { DoorOpen, Files, Footprints, Phone, Send, Trophy, X } from 'lucide-react'
import type { Amenities, FacilityCommand } from '../shared/amenities.mjs'
import { BALL_R, POCKETS, simulateShot, sampleShot, type Ball } from '../shared/billiards.mjs'
import { type FacilityPanel as Panel } from './useFacilities'
import type { POINTS } from '../shared/office-layout.mjs'
import type { ChatMessage } from './panels/shared'
import './facilities.css'
type Key = keyof typeof POINTS
type Props = {
  panel: Panel
  s: Amenities
  id: string
  now: number
  hr: { stage: string; round: number; door: boolean; hidden: boolean } | undefined
  names: Record<string, string>
  messages?: ChatMessage[]
  busy: boolean
  travelling: string
  close: () => void
  doAction: (cmd: FacilityCommand, key?: Key) => void
  chat: (text: string) => Promise<void>
}
const titles = { fitness: '双人跑步机', pool: '台球俱乐部', hr: '前台与打印机', boss: '老板办公室' }
export function FacilityLinks({ open }: { open: (p: Panel, k: Key) => void }) {
  return (
    <nav aria-label="办公区设施" className="facility-links">
      {(
        [
          [Footprints, 'fitness', 'mill0', '双人跑步机'],
          [Trophy, 'pool', 'pool0', '台球桌'],
          [Phone, 'hr', 'reception', '前台与取件'],
          [DoorOpen, 'boss', 'boss', '老板办公室'],
        ] as const
      ).map(([I, p, k, t]) => (
        <button key={p} onClick={() => open(p, k)}>
          <I size={16} />
          {t}
        </button>
      ))}
    </nav>
  )
}
function PoolView({ p }: { p: Props }) {
  const pool = p.s.pool,
    canvas = useRef<HTMLCanvasElement>(null)
  const [angle, setAngle] = useState(0),
    [power, setPower] = useState(0.72)
  const [renderTime, setRenderTime] = useState(0)
  const own = pool.players.indexOf(p.id),
    myTurn = own >= 0 && own === pool.turn
  const shot = pool.shot
  const active = !!shot && p.now < shot.started + shot.duration
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setRenderTime((x) => x + 1), 40)
    return () => clearInterval(timer)
  }, [active])
  const cache = useRef<{ key: number; frames: Ball[][] } | null>(null)
  const wallClock = useRef({ base: p.now, at: performance.now() })
  if (wallClock.current.base !== p.now) wallClock.current = { base: p.now, at: performance.now() }
  useEffect(() => {
    const c = canvas.current?.getContext('2d')
    if (!c) return
    if (shot && cache.current?.key !== shot.serial)
      cache.current = {
        key: shot.serial,
        frames: simulateShot(shot.initial, shot.angle, shot.power, true).frames,
      }
    const now = wallClock.current.base + performance.now() - wallClock.current.at
    const balls = sampleShot(shot, pool.balls, cache.current?.frames || null, now)
    c.clearRect(0, 0, 600, 300)
    c.fillStyle = '#246a59'
    c.fillRect(0, 0, 600, 300)
    c.fillStyle = '#102f2b'
    for (const [x, z] of POCKETS) {
      c.beginPath()
      c.arc(x * 300, z * 300, 20, 0, Math.PI * 2)
      c.fill()
    }
    const cue = balls.find((b) => b.id === 0)
    if (cue && myTurn && !active) {
      c.strokeStyle = '#d8e9c9'
      c.setLineDash([5, 5])
      c.beginPath()
      c.moveTo(cue.x * 300, cue.z * 300)
      c.lineTo(cue.x * 300 + Math.cos(angle) * 150, cue.z * 300 + Math.sin(angle) * 150)
      c.stroke()
      c.setLineDash([])
    }
    for (const b of balls) {
      c.beginPath()
      c.arc(b.x * 300, b.z * 300, BALL_R * 300, 0, 2 * Math.PI)
      c.fillStyle = ['#fcf1cf', '#ebb45b', '#71a0bb', '#e98f78', '#b091cd', '#96b872', '#d2839e'][
        b.id
      ]
      c.fill()
      c.fillStyle = '#fff8de'
      c.beginPath()
      c.arc(b.x * 300 - 3, b.z * 300 - 3, 2.4, 0, 2 * Math.PI)
      c.fill()
    }
  }, [pool, angle, renderTime, myTurn, active, shot])
  return (
    <>
      <div className="pool-roster">
        {pool.players.map((id, i) => (
          <span key={i} className={id && pool.turn === i ? 'turn' : ''}>
            {id ? p.names[id] || '同事' : '空位'} {id && pool.turn === i ? '· 执杆' : ''}
          </span>
        ))}
      </div>
      <canvas
        ref={canvas}
        width={600}
        height={300}
        aria-label="台球瞄准台"
        onPointerDown={(e) => {
          if (!myTurn || active) return
          const cue = pool.balls.find((b) => b.id === 0)
          if (!cue) return
          const rect = e.currentTarget.getBoundingClientRect()
          setAngle(
            Math.atan2(
              (e.clientY - rect.top) / rect.height - cue.z,
              ((e.clientX - rect.left) / rect.width) * 2 - cue.x,
            ),
          )
        }}
      />
      {own < 0 ? (
        <>
          <p>一人可练球，第二人加入后轮流出杆。空位可以接手当前球局。</p>
          <button
            disabled={p.busy || !pool.players.includes(null)}
            className="primary"
            onClick={() => p.doAction({ action: 'pool.join' }, pool.players[0] ? 'pool1' : 'pool0')}
          >
            加入球桌
          </button>
        </>
      ) : (
        <>
          <p>
            {active
              ? '球正在滚动…'
              : pool.balls.length === 1
                ? '清台了！'
                : myTurn
                  ? '轮到你，点桌面瞄准。'
                  : '轮到 ' + (p.names[pool.players[pool.turn] || ''] || '同事') + ' 击球。'}
          </p>
          <label>
            方向{' '}
            <input
              aria-label="击球方向"
              type="range"
              min="-180"
              max="180"
              value={Math.round((angle * 180) / Math.PI)}
              onChange={(e) => setAngle((Number(e.target.value) * Math.PI) / 180)}
            />
          </label>
          <label>
            力度{' '}
            <input
              aria-label="击球力度"
              type="range"
              min="0"
              max="100"
              value={Math.round(power * 100)}
              onChange={(e) => setPower(Number(e.target.value) / 100)}
            />
          </label>
          <div className="facility-buttons">
            <button
              disabled={p.busy || active || !myTurn}
              className="primary"
              onClick={() =>
                p.doAction({
                  action: pool.balls.length === 1 ? 'pool.rack' : 'pool.shoot',
                  serial: pool.serial,
                  angle,
                  power,
                })
              }
            >
              {pool.balls.length === 1 ? '重新摆球' : '击球'}
            </button>
            <button onClick={() => p.doAction({ action: 'leave' })}>离开球桌</button>
          </div>
        </>
      )}
      {shot && !active && (
        <small>
          上一杆进球 {shot.potted} 个{shot.scratch ? ' · 母球已复位' : ''}
        </small>
      )}
    </>
  )
}
export function FacilityPanel(p: Props) {
  const [text, setText] = useState(''),
    [sent, setSent] = useState(''),
    [sending, setSending] = useState(false)
  const ticket = p.s.delivery,
    hr = p.hr
  const holder = ticket.holder && ticket.expires > p.now ? ticket.holder : null
  const held = !!holder && holder === p.id
  const busy = p.busy || !!p.travelling
  return (
    <section className="facility-card" aria-label={titles[p.panel]}>
      <header>
        <h2>{titles[p.panel]}</h2>
        <button title="收起设施" onClick={p.close}>
          <X size={16} />
        </button>
      </header>
      {p.panel === 'fitness' && (
        <>
          {p.s.mills.map((runner, i) => (
            <div key={i} className="mill-row">
              <div>
                <b>{i ? '二号' : '一号'}跑步机</b>
                <small>
                  {runner
                    ? (p.names[runner.id] || '同事') + ' · ' + runner.speed + ' km/h'
                    : '空闲'}
                </small>
              </div>
              {runner?.id === p.id ? (
                <>
                  <select
                    aria-label={'跑步机' + (i + 1) + '速度'}
                    value={runner.speed}
                    onChange={(e) =>
                      p.doAction({ action: 'mill.speed', index: i, speed: Number(e.target.value) })
                    }
                  >
                    {Array.from({ length: 11 }, (_, j) => (
                      <option key={j} value={j + 2}>
                        {j + 2} km/h
                      </option>
                    ))}
                  </select>
                  <button onClick={() => p.doAction({ action: 'leave' })}>下机</button>
                </>
              ) : (
                <button
                  disabled={busy || !!runner}
                  onClick={() =>
                    p.doAction({ action: 'mill.join', index: i }, i ? 'mill1' : 'mill0')
                  }
                >
                  上{i ? '二' : '一'}号机
                </button>
              )}
            </div>
          ))}
          <div className="run-messages" aria-live="polite">
            {p.messages?.map((m) => (
              <div key={m.id}>
                <b>{p.names[m.from] || '同事'}</b> {m.text}
              </div>
            ))}
          </div>
          <form
            className="run-chat"
            onSubmit={async (e) => {
              e.preventDefault()
              if (!text.trim() || sending) return
              setSending(true)
              try {
                await p.chat(text.trim())
                setSent(p.messages ? '' : text.trim())
                setText('')
              } catch (e) {
                setSent((e as Error).message)
              } finally {
                setSending(false)
              }
            }}
          >
            <input
              aria-label="跑步时说句话"
              maxLength={180}
              placeholder="边跑边聊，发到办公室群聊"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button title="发送跑步聊天" disabled={sending || !text.trim()}>
              <Send size={16} />
            </button>
          </form>
          {sent && <small role="status">{sent}</small>}
        </>
      )}
      {p.panel === 'pool' && <PoolView p={p} />}
      {p.panel === 'hr' && (
        <>
          <p>
            <Files size={16} /> 阿栈 · 人事 HR
          </p>
          <b>{hr?.stage || '在工位处理文件'}</b>
          <p>
            {holder
              ? held
                ? '你拿着一份补充附件，去老板门口交件。'
                : (p.names[holder] || '同事') + ' 正在帮忙送件。'
              : ticket.done === (hr?.round ?? 0)
                ? '这批附件已经送到了。'
                : '打印机有一份补充附件，路过可以帮忙送到老板门口。'}
          </p>
          <button
            className="primary"
            disabled={busy || (!!holder && !held) || (!holder && ticket.done === (hr?.round ?? 0))}
            onClick={() =>
              held
                ? p.doAction({ action: 'hr.deliver' }, 'boss')
                : p.doAction({ action: 'hr.pickup' }, 'printer')
            }
          >
            {held ? '去门口递文件' : '帮忙取附件'}
          </button>
        </>
      )}
      {p.panel === 'boss' && (
        <>
          <p className="meeting-status">
            <i className={'dot ' + (hr?.hidden ? 'amber' : '')} />
            {hr?.hidden
              ? '会客中'
              : hr?.door || p.now - p.s.door.at < 3850
                ? '正在应门'
                : '会客灯 · 空闲'}
          </p>
          <p>
            {p.s.door.at && p.now - p.s.door.at < 3850
              ? hr?.hidden
                ? '里面传来一声「稍等一下」。'
                : '门内回应：「请问有什么事？」'
              : '关门时可以在门外敲门。'}
          </p>
          <div className="facility-buttons">
            <button
              className="primary"
              disabled={busy || p.now - p.s.door.at < 3000}
              onClick={() => p.doAction({ action: 'door.knock' }, 'boss')}
            >
              走过去敲门
            </button>
            {held && (
              <button onClick={() => p.doAction({ action: 'hr.deliver' }, 'boss')}>递交附件</button>
            )}
          </div>
        </>
      )}
      {p.travelling && <small role="status">正在走向设施…</small>}
    </section>
  )
}
