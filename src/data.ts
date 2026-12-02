export const PRESETS = [
  ['努力搬砖', '🧱', 'type'],
  ['正在写代码', '💻', 'type'],
  ['正在设计', '🎨', 'mouse'],
  ['有点累了', '🍂', 'sigh'],
  ['困死了', '🥱', 'yawn'],
  ['想喝咖啡', '☕', 'drink'],
  ['心情不错', '🌞', 'cheer'],
  ['心态爆炸', '🌋', 'sigh'],
  ['摸鱼中', '🐟', 'phone'],
  ['午休中', '💤', 'nap'],
  ['等待下班', '🕰️', 'stretch'],
  ['被迫加班', '🌙', 'sigh'],
  ['已经下班', '🏁', 'wave'],
] as const
export const jobs = ['程序员', '设计师', '运营', '行政', '产品经理', '实习生']
export const samples = [
  {
    id: 'show-1',
    nickname: '栗子',
    avatar: '栗',
    job: '设计师',
    seat: 0,
    online: true,
    shift: 'working',
    status: { name: '正在设计', emoji: '🎨', action: 'mouse' },
    appearance: { hair: 'bob', shirt: '#ec8b55', hairColor: '#533b32' },
  },
  {
    id: 'show-2',
    nickname: '阿树',
    avatar: '树',
    job: '程序员',
    seat: 4,
    online: true,
    shift: 'working',
    status: { name: '努力搬砖', emoji: '🧱', action: 'type' },
    appearance: { hair: 'crop', shirt: '#5b948b' },
  },
  {
    id: 'show-3',
    nickname: '小满',
    avatar: '满',
    job: '实习生',
    seat: 9,
    online: true,
    shift: 'working',
    status: { name: '心情不错', emoji: '🌞', action: 'read' },
    appearance: { hair: 'bun', outfit: 'overalls', shirt: '#dfb444' },
  },
]
export function clockText(date: Date) {
  return date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
export function countdown(date: Date, end = '18:00', start = '09:00') {
  const [h, m] = end.split(':').map(Number),
    [sh, sm] = start.split(':').map(Number)
  let target = new Date(date)
  target.setHours(h, m, 0, 0)
  if (
    h * 60 + m < sh * 60 + sm &&
    date.getHours() * 60 + date.getMinutes() >= sh * 60 + sm
  )
    target = new Date(target.getTime() + 86400000)
  const sec = Math.max(
    0,
    Math.floor((target.getTime() - date.getTime()) / 1000),
  )
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map(
    (x) => String(x).padStart(2, '0'),
  )
}
export const AVATAR_COLORS = [
  '#87b49b',
  '#e8a779',
  '#d7b557',
  '#aab5d0',
  '#b5a2bb',
  '#96bcc2',
]
export function avatarColor(id: string) {
  return AVATAR_COLORS[
    Array.from(id).reduce((n, c) => n + c.charCodeAt(0), 0) %
      AVATAR_COLORS.length
  ]
}

// The same index can be served from /, /moyu/ or another proxy mount. Its
// directory is also the installation boundary for browser storage and the PWA.
export function appPath(resource = '') {
  return new URL('.', window.location.href).pathname + resource
}

export function appAddress() {
  return new URL(appPath(), window.location.href).href
}

export function socketAddress() {
  const url = new URL(appPath('ws'), window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}

export function appStorageKey(key: string) {
  const mount = appPath()
  return mount === '/' ? key : mount + key
}
