import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
/* ◇1 · 5468654d */

const deriveKey = promisify(scrypt)
export function reject(status, message) {
  throw Object.assign(new Error(message), { status })
}
export function str(value, max, label, min = 0) {
  if (
    typeof value !== 'string' ||
    value.trim().length < min ||
    value.trim().length > max
  ) {
    reject(400, `${label}需为 ${min}–${max} 个字符`)
  }
  return value.trim()
}
export function choice(value, options, label) {
  if (!options.includes(value)) reject(400, `${label}无效`)
  return value
}
export function integer(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max)
    reject(400, `${label}超出范围`)
  return value
}
export function object(value, max = 2048) {
  if (
    !value ||
    Array.isArray(value) ||
    typeof value !== 'object' ||
    JSON.stringify(value).length > max
  ) {
    reject(400, '资料格式或长度无效')
  }
  return JSON.stringify(value)
}
export const digest = (value) =>
  createHash('sha256').update(value).digest('hex')
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const hash = await deriveKey(password, salt, 64)
  return `${salt}.${hash.toString('hex')}`
}
export async function verifyPassword(password, stored) {
  const [salt, hex] = stored.split('.')
  const candidate = await deriveKey(password, salt, 64)
  return timingSafeEqual(candidate, Buffer.from(hex, 'hex'))
}

export async function readBody(req, maxSize = 470_000) {
  let size = 0
  const parts = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxSize) reject(413, '请求内容太大')
    parts.push(chunk)
  }
  if (!size) return {}
  let data
  try {
    data = JSON.parse(Buffer.concat(parts).toString('utf8'))
  } catch {
    reject(400, 'JSON 格式错误')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data))
    reject(400, '需要 JSON 对象')
  return data
}

export function imageSource(value = '') {
  if (value === '') return ''
  if (typeof value !== 'string') reject(400, '图片格式无效')
  if (value.length <= 2048) {
    try {
      const url = new URL(value)
      if (url.protocol === 'https:' && !url.username && !url.password)
        return value
    } catch {
      /* Check embedded raster image below. */
    }
  }
  const data = /^data:image\/(png|jpeg|webp);base64,([a-z0-9+/]+={0,2})$/i.exec(
    value,
  )
  if (!data) reject(400, '请选择 PNG、JPEG、WebP 图片或 HTTPS 图片链接')
  const bytes = Buffer.from(data[2], 'base64')
  const png = bytes
    .subarray(0, 8)
    .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  const webp =
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  if (bytes.length > 320 * 1024 || !{ png, jpeg, webp }[data[1].toLowerCase()])
    reject(400, '图片无效或超过 320 KiB')
  return value
}
