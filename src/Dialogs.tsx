import {CAPACITY} from '../shared/office-layout.mjs'
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  ArrowRight,
  Copy,
  DoorOpen,
  Flag,
  Leaf,
  LockKeyhole,
  Palette,
  Ticket,
  X,
} from 'lucide-react'
import { jobs, PRESETS, appAddress } from './data'
import { useDialogFocus } from './useDialogFocus'
import type { useOffice } from './useOffice'
type Service = ReturnType<typeof useOffice>
type Props = {
  mode: string
  inviteCode?:string
  office: Service
  demo?: { user: any; save: (patch: Record<string, unknown>) => void }
  close: () => void
  notify: (s: string) => void
  command: (s: string, target?: string) => void
  onMode: (s: string) => void
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close: () => void
}) {
  const box = useRef<HTMLDivElement>(null),
    cancel = useRef(close)
  cancel.current = close
  useDialogFocus(box)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        cancel.current()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        ref={box}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header>
          <h2>{title}</h2>
          <button className="iconbtn" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}
const titles: Record<string, string> = {
  auth: '你的办公室通行证',
  room: '我的办公室',
  status: '设置我的状态',
  profile: '编辑角色与资料',
  desk: '我的工位',
  schedule: '上下班时间',
  history: '我的下班手账',
  help: '办公室指南',
  feedback: '给工作室留言',
  light: '办公室主题',
}
export function Dialogs({
  mode,
  inviteCode,
  office: o,
  demo,
  close,
  notify,
  command,
  onMode,
}: Props) {
  const me = demo?.user || o.me
  const [variant, setVariant] = useState(
      mode === 'room' && me ? (inviteCode && inviteCode!==o.room?.code ? 'join':'create') : 'login',
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [status, setStatus] = useState({
    name: me?.status?.name || PRESETS[0][0],
    emoji: me?.status?.emoji || '🧱',
    action: me?.status?.action || 'type',
  })
  const [hair, setHair] = useState(me?.appearance?.hair || 'crop'),
    [outfit, setOutfit] = useState(me?.appearance?.outfit || 'shirt')
  const [items, setItems] = useState<any[]>([]),
    [ready, setReady] = useState(false),
    [departures, setDepartures] = useState(0)
  const [titlesEarned, setTitlesEarned] = useState<string[]>(['办公室新朋友'])
  useEffect(() => {
    let live = true
    if (mode === 'history') {
      o.api('/history')
        .then((d) => {
          if (live) {
            setItems(d.items)
            setDepartures(d.departures)
            setTitlesEarned(d.titles)
          }
        })
        .catch((e) => {
          if (live) setError(e.message)
        })
        .finally(() => {
          if (live) setReady(true)
        })
    }
    return () => {
      live = false
    }
  }, [mode, o.api])
  const activeRoom = o.room
  const send = async (path: string, body: any, method = 'POST') => {
    if (demo && (path === '/profile' || path === '/status')) {
      const change =
        path === '/profile'
          ? body
          : {
              status: {
                ...body,
                expiresAt: body.duration
                  ? Date.now() + body.duration * 60000
                  : null,
              },
            }
      demo.save(change)
      return { user: { ...me, ...change } }
    }
    return o.api(path, { method, body: JSON.stringify(body) })
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >
    try {
      if (mode === 'auth') {
        const d = await send(variant === 'register' ? '/register' : '/login', f)
        o.accept(d)
        if (!d.room || (inviteCode && d.room.code!==inviteCode)) onMode('room')
        else close()
        return
      }
      if (mode === 'room') {
        const data = await send(
          variant === 'join' ? '/rooms/join' : '/rooms',
          variant === 'join'
            ? { code: f.code.trim() }
            : { name: f.name.trim() },
        )
        o.accept(data)
        close()
        notify('已加入 ' + data.room.name)
        return
      }
      if (mode === 'status') {
        const { user } = await send(
          '/status',
          {
            ...status,
            text: f.text,
            duration: Number(f.duration),
            visibility: f.visibility,
          },
          'PATCH',
        )
        if (!demo) o.setUser(user)
        command('state', status.action)
        notify('已更新状态')
      }
      if (mode === 'profile') {
        const { user } = await send(
          '/profile',
          {
            nickname: f.nickname,
            avatar: f.avatar,
            job: f.job,
            signature: f.signature,
            appearance: {
              ...me?.appearance,
              hair,
              outfit,
              shirt: f.shirt,
              hairColor: f.hairColor,
              skin: f.skin,
            },
          },
          'PATCH',
        )
        if (!demo) o.setUser(user)
        notify(demo ? '预览造型已保存到本机' : '已保存角色和资料')
      }
      if (mode === 'desk') {
        if (Number(f.seat) !== me?.seat) {
          const { user } = await send('/room/seat', { seat: Number(f.seat) })
          if (user) o.setUser(user)
        }
        const { user } = await send(
          '/profile',
          {
            decoration: {
              ...me?.decoration,
              pet: f.pet,
              screen: f.screen,
              ornament: f.ornament,
            },
          },
          'PATCH',
        )
        o.setUser(user)
        await o.refresh()
        notify('已整理工位')
      }
      if (mode === 'schedule') {
        const { user } = await send(
          '/profile',
          {
            schedule: {
              start: f.start,
              end: f.end,
              journal: f.journal === 'on',
            },
          },
          'PATCH',
        )
        o.setUser(user)
        notify('已保存个人时间')
      }
      if (mode === 'history') {
        const { user } = await send(
          '/profile',
          { appearance: { ...me?.appearance, title: f.title } },
          'PATCH',
        )
        o.setUser(user)
        notify('已佩戴称号')
      }
      if (mode === 'feedback') {
        await send('/feedback', { text: f.text })
        notify('反馈已交给办公室服务管理员')
      }
      if (mode === 'light') {
        await send('/room', { theme: f.theme }, 'PATCH')
        await o.refresh()
        notify('办公室主题已更新')
      }
      close()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const foot = (label: string) => (
    <div className="formfoot">
      {error && (
        <p role="alert" className="err">
          {error}
        </p>
      )}
      <button disabled={busy} className="primary" type="submit">
        {busy ? '处理中…' : label}
        <ArrowRight size={16} />
      </button>
    </div>
  )
  return (
    <Modal title={titles[mode] || '办公室'} close={close}>
      <form onSubmit={submit}>
        {mode === 'auth' && (
          <>
            <div className="authstrip">
              <div className="ticketstamp">
                <Ticket />
              </div>
              <div>
                <strong>SLACK BREAK CLUB</strong>
                <small>个人通行证 · OFFICE PASS</small>
              </div>
            </div>
            <div className="switcher">
              {[
                ['login', '登录'],
                ['register', '注册'],
              ].map(([v, t]) => (
                <button
                  type="button"
                  key={v}
                  className={variant === v ? 'chosen' : ''}
                  onClick={() => {
                    setVariant(v)
                    setError('')
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
            <Field label="用户名">
              <input
                data-focus
                name="username"
                autoComplete="username"
                minLength={3}
                maxLength={40}
                required
                placeholder="至少 3 个字符"
              />
            </Field>
            {variant === 'register' && (
              <Field label="昵称">
                <input
                  name="nickname"
                  required
                  maxLength={24}
                  placeholder="同事会看到的名字"
                />
              </Field>
            )}
            <Field label="密码">
              <input
                name="password"
                type="password"
                autoComplete={
                  variant === 'register' ? 'new-password' : 'current-password'
                }
                minLength={8}
                maxLength={128}
                required
                placeholder="至少 8 个字符"
              />
            </Field>
            {foot(variant === 'login' ? '登录办公室' : '注册通行证')}
          </>
        )}
        {mode === 'room' && (
          <>
            {activeRoom && (
              <div className="inviteline">
                <strong>{activeRoom.name}</strong>
                <span>
                  邀请码 <b>{activeRoom.code}</b>
                </span>
                <button
                  type="button"
                  title="复制邀请码"
                  onClick={() =>
                    navigator.clipboard
                      .writeText(activeRoom.code)
                      .then(() => notify('已复制邀请码'))
                      .catch(() => notify('邀请码 ' + activeRoom.code))
                  }
                >
                  <Copy size={16} />
                </button>
              </div>
            )}
            {activeRoom && <button className="outline share-room" type="button" onClick={async()=>{
              const url=new URL(appAddress())
              url.searchParams.set('join',activeRoom.code)
              try{await navigator.clipboard.writeText(url.href);notify('邀请链接已复制，同事打开后就能加入这间办公室')}
              catch{window.prompt('复制此链接邀请同事',url.href)}
            }}><Copy size={15}/>复制邀请链接</button>}
            <div className="switcher">
              {[
                ['create', '创建办公室'],
                ['join', '邀请码加入'],
              ].map(([v, t]) => (
                <button
                  key={v}
                  type="button"
                  className={variant === v ? 'chosen' : ''}
                  onClick={() => setVariant(v)}
                >
                  {t}
                </button>
              ))}
            </div>
            {activeRoom && (
              <p className="muted">
                切换后，你的名额和工位会从当前办公室释放。
              </p>
            )}
            {variant === 'join' ? (
              <Field label="办公室邀请码">
                <input
                  name="code"
                  defaultValue={inviteCode||''}
                  required
                  maxLength={40}
                  placeholder="输入同事分享的邀请码"
                />
              </Field>
            ) : (
              <Field label="办公室名称">
                <input
                  name="name"
                  required
                  maxLength={40}
                  placeholder="例如 松果编辑部"
                />
              </Field>
            )}
            {foot(variant === 'join' ? '加入办公室' : '创建并进入')}
          </>
        )}
        {mode === 'status' && (
          <>
            <div className="presetgrid">
              {PRESETS.map(([name, emoji, action]) => (
                <button
                  key={name}
                  type="button"
                  className={status.name === name ? 'selected' : ''}
                  onClick={() => setStatus({ name, emoji, action })}
                >
                  {emoji} {name}
                </button>
              ))}
            </div>
            <div className="formcols emojirow">
              <Field label="表情">
                <input
                  required
                  maxLength={12}
                  value={status.emoji}
                  onChange={(e) =>
                    setStatus({ ...status, emoji: e.target.value })
                  }
                />
              </Field>
              <Field label="状态名称">
                <input
                  required
                  maxLength={24}
                  value={status.name}
                  onChange={(e) =>
                    setStatus({ ...status, name: e.target.value })
                  }
                />
              </Field>
            </div>
            <Field label="想说的话">
              <input
                name="text"
                maxLength={180}
                defaultValue={me?.status?.text}
                placeholder="可选"
              />
            </Field>
            <div className="formcols">
              <Field label="持续时间">
                <select
                  name="duration"
                  defaultValue={String(me?.status?.duration ?? 60)}
                >
                  <option value="15">15 分钟</option>
                  <option value="60">1 小时</option>
                  <option value="240">4 小时</option>
                  <option value="0">直到我更改</option>
                </select>
              </Field>
              <Field label="谁可以看">
                <select
                  name="visibility"
                  defaultValue={me?.status?.visibility || 'room'}
                >
                  <option value="room">办公室成员</option>
                  <option value="private">仅自己</option>
                </select>
              </Field>
            </div>
            <Field label="对应动作">
              <select
                value={status.action}
                onChange={(e) =>
                  setStatus({ ...status, action: e.target.value })
                }
              >
                {[
                  ['idle', '待机'],
                  ['type', '敲键盘'],
                  ['mouse', '用鼠标'],
                  ['read', '阅读'],
                  ['yawn', '打哈欠'],
                  ['stretch', '伸懒腰'],
                  ['nap', '趴桌休息'],
                  ['drink', '喝咖啡'],
                  ['phone', '看手机'],
                  ['chat', '聊天'],
                  ['wave', '挥手'],
                  ['cheer', '庆祝'],
                  ['sigh', '叹气'],
                  ['game', '玩游戏'],
                ].map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            {foot('保存状态')}
          </>
        )}
        {mode === 'profile' && (
          <>
            <div className="formcols">
              <Field label="昵称">
                <input
                  name="nickname"
                  defaultValue={me?.nickname}
                  required
                  maxLength={24}
                />
              </Field>
              <Field label="头像文字或表情">
                <input
                  name="avatar"
                  defaultValue={me?.avatar || '🌿'}
                  required
                  maxLength={8}
                />
              </Field>
            </div>
            <Field label="职业">
              <input
                name="job"
                list="jobs"
                maxLength={32}
                defaultValue={me?.job || '实习生'}
              />
            </Field>
            <datalist id="jobs">
              {jobs.map((j) => (
                <option key={j}>{j}</option>
              ))}
            </datalist>
            <Field label="个性签名">
              <input
                name="signature"
                maxLength={140}
                defaultValue={me?.signature}
              />
            </Field>
            <div className="formcols">
              <Field label="发型">
                <select value={hair} onChange={(e) => setHair(e.target.value)}>
                  {[
                    ['crop', '利落短发'],
                    ['bob', '齐耳短发'],
                    ['bun', '丸子头'],
                    ['waves', '波浪发'],
                  ].map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="服装款式">
                <select
                  aria-label="服装款式"
                  value={outfit}
                  onChange={(e) => setOutfit(e.target.value)}
                >
                  {[
                    ['shirt', '衬衫'],
                    ['hoodie', '连帽衫'],
                    ['overalls', '背带裤'],
                    ['varsity', '撞色棒球夹克'],
                    ['sundress', '背带裙'],
                  ].map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="colors">
              {[
                ['shirt', '服装颜色', '#52967a'],
                ['hairColor', '发色', '#573831'],
                ['skin', '肤色', '#edb48f'],
              ].map(([v, t, d]) => (
                <Field key={v} label={t}>
                  <input
                    type="color"
                    name={v}
                    defaultValue={me?.appearance?.[v] || d}
                  />
                </Field>
              ))}
            </div>
            {foot('保存角色')}
          </>
        )}
        {mode === 'desk' && (
          <>
            <Field label="我的工位">
              <select name="seat" defaultValue={me?.seat}>
                {Array.from({ length: CAPACITY }, (_, i) => (
                  <option
                    key={i}
                    value={i}
                    disabled={o.members.some(
                      (m) => m.seat === i && m.id !== me?.id,
                    )}
                  >
                    工位 {String(i + 1).padStart(2, '0')}
                    {i === me?.seat ? ' · 当前位置' : ''}
                  </option>
                ))}
              </select>
            </Field>
            {[
              [
                'screen',
                '电脑屏幕',
                [
                  ['notes', '工作笔记'],
                  ['design', '调色板'],
                  ['code', '代码'],
                  ['sunset', '晚霞'],
                ],
              ],
              [
                'ornament',
                '桌面摆件',
                [
                  ['none', '留白'],
                  ['cactus', '仙人掌'],
                  ['duck', '小黄鸭'],
                ],
              ],
              [
                'pet',
                '工位伙伴',
                [
                  ['none', '独立工位'],
                  ['cat', '桌边小猫'],
                ],
              ],
            ].map(([key, label, opts]: any) => (
              <Field key={key} label={label}>
                <select name={key} defaultValue={me?.decoration?.[key]}>
                  {opts.map(([v, t]: string[]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
            {foot('保存工位')}
          </>
        )}
        {mode === 'schedule' && (
          <>
            <p className="muted">
              个人时间用于下班倒计时。由你决定何时开始上班或离开。
            </p>
            <div className="formcols">
              <Field label="上班时间">
                <input
                  type="time"
                  name="start"
                  required
                  defaultValue={me?.schedule?.start || '09:00'}
                />
              </Field>
              <Field label="下班时间">
                <input
                  type="time"
                  name="end"
                  required
                  defaultValue={me?.schedule?.end || '18:00'}
                />
              </Field>
            </div>
            <label className="checkline">
              <input
                type="checkbox"
                name="journal"
                defaultChecked={me?.schedule?.journal !== false}
              />
              将今后主动上下班的记录存入我的私人手账
            </label>
            {foot('保存时间')}
          </>
        )}
        {mode === 'feedback' && (
          <>
            <Field label="意见与建议">
              <textarea
                required
                name="text"
                maxLength={1000}
                rows={5}
                placeholder="哪个角落还可以改得更舒服？"
              />
            </Field>
            {foot('提交反馈')}
          </>
        )}
        {mode === 'light' && (
          <>
            <Field label="共享环境">
              <select name="theme" defaultValue={activeRoom?.theme}>
                <option value="auto">跟随本地时间</option>
                <option value="day">晴日工作室</option>
                <option value="dusk">落日编辑部</option>
                <option value="night">星夜办公室</option>
              </select>
            </Field>
            <p className="muted">办公室创建者可以更改所有成员的默认环境。</p>
            {foot('应用主题')}
          </>
        )}
        {mode === 'history' && (
          <>
            <div className="historybadge">
              <Flag />
              <div>
                <b>{me?.appearance?.title || '办公室新朋友'}</b>
                <small>已收集 {departures} 张下班车票</small>
              </div>
            </div>
            {ready && (
              <>
                <Field label="佩戴已解锁的称号">
                  <select
                    name="title"
                    defaultValue={me?.appearance?.title || '办公室新朋友'}
                  >
                    {titlesEarned.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </Field>
                <p className="muted">
                  收集 1、5、20
                  张车票，可以解锁新称号。手账记录可在个人时间中关闭。
                </p>
                {foot('佩戴称号')}
              </>
            )}
            {!ready ? (
              <p>正在翻开手账…</p>
            ) : items.length === 0 ? (
              <p className="muted">
                你主动开始上班或下班后，这里会留下一条记录。
              </p>
            ) : (
              items.map((i, n) => (
                <div className="historyrow" key={i.at + '-' + n}>
                  <span>
                    {i.mode === 'off'
                      ? '🏁 快乐下班'
                      : i.mode === 'overtime'
                        ? '🌙 自愿加班'
                        : '🌿 开始上班'}
                  </span>
                  <time>{new Date(i.at).toLocaleString('zh-CN')}</time>
                </div>
              ))
            )}
          </>
        )}
        {mode === 'help' && (
          <div className="helprows">
            {[
              [
                DoorOpen,
                '进入办公室',
                '创建账号，通过邀请码与同事共处一间办公室。',
              ],
              [
                Palette,
                '自由逛逛',
                '点击地面移动，点工位、同事、咖啡机或公告栏互动。拖动或缩放观察空间。',
              ],
              [Flag, '下班车票', '点击下班车票，角色会收拾工位并跑向出口。'],
              [Leaf, 'AI 同事的小玩笑', '路过时偶尔会丢纸团。惹它生气后，它可能回敬最近出手的人一次；在它动手前请奶茶就能和好。关闭「允许被逗」可退出。'],
              [
                LockKeyhole,
                '自行表达',
                '状态和上下班都由你自愿选择。虚拟动作仅用于陪伴娱乐，不代表真实工作情况。应用不读取摄像头、键盘记录或后台进程，不用于考勤。',
              ],
              [
                Leaf,
                '共享服务器',
                '桌面端按 Ctrl+Shift+O 输入同事提供的服务地址，再使用同一邀请码。',
              ],
            ].map(([I, title, desc]: any) => (
              <div key={title}>
                <I size={20} />
                <section>
                  <b>{title}</b>
                  <p>{desc}</p>
                </section>
              </div>
            ))}
          </div>
        )}
      </form>
    </Modal>
  )
}
