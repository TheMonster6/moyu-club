import { useEffect, useRef, useState } from 'react'
import {
  Empty,
  Icon,
  LoadState,
  Notice,
  formatTime,
  lastEvent,
  nameOf,
  post,
  useAction,
  useResource,
} from './shared'
import type { SocialProps } from './shared'

interface Review {
  id: string
  from: string
  rating: number
  text: string
  at: number
}
interface Food {
  id: string
  from: string
  name: string
  description: string
  price: number
  image?: string
  votes: number
  voted: boolean
  rating: number
  reviews: Review[]
  at: number
}
async function preparePhoto(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new Error('请选择 JPG、PNG 或 WebP 图片')
  if (file.size > 12 * 1024 * 1024) throw new Error('请选择小于 12 MB 的照片')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('照片无法解码，请重新选择完整的图片文件')
  })
  try {
    let side = 900
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('图片处理不可用，请重新选择照片')
    while (side >= 160) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const url = canvas.toDataURL('image/jpeg', 0.8)
      if (url.length < 300 * 1024) return url
      side = Math.floor(side * 0.72)
    }
    throw new Error('图片压缩失败，请换一张照片')
  } finally {
    bitmap.close()
  }
}
function FoodForm({
  api,
  finished,
}: {
  api: SocialProps['api']
  finished: () => Promise<void>
}) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [photo, setPhoto] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const photoSeq = useRef(0)
  useEffect(
    () => () => {
      photoSeq.current++
    },
    [],
  )
  const action = useAction()
  return (
    <form
      className="ow-form ow-paper"
      onSubmit={(e) => {
        e.preventDefault()
        void action.run(async () => {
          await api(
            '/foods',
            post({
              name: name.trim(),
              description: description.trim(),
              price: Number(price),
              image: photo,
            }),
          )
          await finished()
        })
      }}
    >
      <label>
        餐厅或美食名称
        <input
          maxLength={60}
          required
          value={name}
          placeholder="例如，巷口牛肉面"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        推荐理由
        <textarea
          maxLength={500}
          rows={2}
          required
          value={description}
          placeholder="点哪道菜？口味怎么样？"
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label>
        人均价格（元）
        <input
          type="number"
          step=".01"
          min="0"
          max="99999"
          required
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
      </label>
      <label className="ow-photo-label">
        <Icon name="image" />{' '}
        {preparing
          ? '正在缩小照片…'
          : photo
            ? '更换美食照片'
            : '添加美食照片（可选）'}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label="美食照片"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            const n = ++photoSeq.current
            setPreparing(true)
            setPhotoError('')
            setPhoto('')
            try {
              const url = await preparePhoto(file)
              if (n === photoSeq.current) setPhoto(url)
            } catch (error) {
              if (n === photoSeq.current)
                setPhotoError(
                  error instanceof Error ? error.message : '无法读取这张照片',
                )
            } finally {
              if (n === photoSeq.current) setPreparing(false)
            }
          }}
        />
      </label>
      {photo && (
        <div className="ow-photo-preview">
          <img src={photo} alt="待发布的美食照片" />
          <button
            type="button"
            className="ow-link"
            onClick={() => setPhoto('')}
          >
            移除照片
          </button>
        </div>
      )}
      {photoError && (
        <div className="ow-notice ow-error" role="alert">
          {photoError}
        </div>
      )}
      <Notice action={action} />
      <button
        className="ow-btn ow-primary"
        disabled={
          action.busy || preparing || !name.trim() || !description.trim()
        }
      >
        发布推荐
      </button>
    </form>
  )
}
function TeamInvite(p: SocialProps) {
  const [selected, setSelected] = useState<string[]>([])
  const action = useAction()
  const others = p.members.filter((x) => x.id !== p.self?.id)
  return (
    <div className="ow-form ow-paper">
      {others.length ? (
        <>
          <fieldset>
            <legend>邀请同事去午餐区</legend>
            {others.map((person) => (
              <label className="ow-check-line" key={person.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(person.id)}
                  disabled={action.busy}
                  onChange={(e) =>
                    setSelected((ids) =>
                      e.target.checked
                        ? [...ids, person.id]
                        : ids.filter((id) => id !== person.id),
                    )
                  }
                />
                {person.nickname}
              </label>
            ))}
          </fieldset>
          <button
            className="ow-btn ow-primary"
            disabled={!selected.length || action.busy}
            onClick={() =>
              void action.run(async () => {
                const result = await Promise.allSettled(
                  selected.map((to) =>
                    p.api('/invites', post({ to, kind: 'lunch' })),
                  ),
                )
                const failed = selected.filter(
                  (_, i) => result[i].status === 'rejected',
                )
                setSelected(failed)
                p.onRefresh()
                if (failed.length)
                  throw new Error(
                    '已发送 ' +
                      (selected.length - failed.length) +
                      ' 份邀请；' +
                      failed.map((id) => nameOf(p.members, id)).join('、') +
                      ' 未收到，请重试',
                  )
              }, '午餐邀请已发出')
            }
          >
            发送邀请{selected.length ? ' · ' + selected.length : ''}
          </button>
        </>
      ) : (
        <p className="ow-inline-empty">办公室里还没有其他同事。</p>
      )}
      <Notice action={action} />
    </div>
  )
}
function FoodCard({
  food,
  p,
  reload,
  chosen,
}: {
  food: Food
  p: SocialProps
  reload: () => Promise<void>
  chosen: boolean
}) {
  const [open, setOpen] = useState(false)
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const action = useAction()
  const base = '/foods/' + encodeURIComponent(food.id)
  return (
    <article className={'ow-food ow-card' + (chosen ? ' chosen' : '')}>
      {food.image && (
        <img
          className="ow-food-photo"
          src={food.image}
          referrerPolicy="no-referrer"
          alt={food.name}
          loading="lazy"
        />
      )}
      <div className="ow-meta-row">
        <h3>{food.name}</h3>
        <span className="ow-price">
          ¥{food.price}
          <small> / 人</small>
        </span>
      </div>
      <p>{food.description}</p>
      <div className="ow-byline">
        {nameOf(p.members, food.from)} 推荐
        {food.reviews.length ? ' · ★ ' + Number(food.rating).toFixed(1) : ''}
      </div>
      <div className="ow-card-actions">
        <button
          className={'ow-btn ow-small' + (food.voted ? ' selected' : '')}
          aria-pressed={food.voted}
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              await p.api(base + '/vote', post())
              await reload()
            })
          }
        >
          <Icon name={food.voted ? 'check' : 'plus'} size={13} />
          {food.voted ? '已投' : '想吃'} · {food.votes}
        </button>
        <button
          className="ow-link"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          点评 {food.reviews.length}
        </button>
      </div>
      {open && (
        <div className="ow-thread">
          {food.reviews.map((review) => (
            <div className="ow-comment" key={review.id}>
              <div className="ow-byline">
                <strong>{nameOf(p.members, review.from)}</strong>
                <span>
                  ★ {review.rating} · {formatTime(review.at)}
                </span>
              </div>
              <p>{review.text}</p>
            </div>
          ))}
          <form
            className="ow-form"
            onSubmit={(e) => {
              e.preventDefault()
              void action.run(async () => {
                await p.api(
                  base + '/reviews',
                  post({ rating, text: comment.trim() }),
                )
                setComment('')
                await reload()
              }, '点评已发布')
            }}
          >
            <label>
              评分
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} 星
                  </option>
                ))}
              </select>
            </label>
            <label>
              你的点评
              <textarea
                value={comment}
                required
                maxLength={480}
                rows={2}
                onChange={(e) => setComment(e.target.value)}
              />
            </label>
            <button
              className="ow-btn"
              disabled={action.busy || !comment.trim()}
            >
              发表点评
            </button>
          </form>
        </div>
      )}
      <Notice action={action} />
    </article>
  )
}
export function Lunch(p: SocialProps) {
  const [tool, setTool] = useState<'food' | 'invite' | ''>('')
  const [pick, setPick] = useState<Food | null>(null)
  const resource = useResource<{ items: Food[] }>(
    p.api,
    '/foods',
    lastEvent(
      p.events,
      (e) =>
        e.type === 'refresh' && (e.scope === 'foods' || e.scope === 'blocks'),
    ),
  )
  const action = useAction()
  const foods = resource.data?.items || []
  return (
    <div className="ow-pad">
      <div className="ow-lunch-ticket">
        <div>
          <span className="ow-section-title">
            <Icon name="dice" />
            随机午饭
          </span>
          <strong>{pick?.name || '今天吃哪家？'}</strong>
          {pick && <small>人均 ¥{pick.price}</small>}
        </div>
        <button
          disabled={!foods.length || action.busy}
          className="ow-btn"
          onClick={() =>
            void action.run(async () => {
              const { item } = await p.api('/foods/random')
              if (!item) throw new Error('还没有美食推荐')
              setPick(item)
            })
          }
        >
          {pick ? '再抽一次' : '抽一家'} <Icon name="arrow" size={14} />
        </button>
      </div>
      <Notice action={action} />
      <div className="ow-actions ow-toolbar">
        <button
          className={'ow-btn' + (tool === 'food' ? ' selected' : '')}
          aria-expanded={tool === 'food'}
          onClick={() => setTool(tool === 'food' ? '' : 'food')}
        >
          <Icon name="plus" />
          推荐美食
        </button>
        <button
          className={'ow-btn' + (tool === 'invite' ? ' selected' : '')}
          aria-expanded={tool === 'invite'}
          onClick={() => setTool(tool === 'invite' ? '' : 'invite')}
        >
          <Icon name="people" />
          午餐组队
        </button>
        <button className="ow-link" onClick={() => p.onCommand('lunch')}>
          去午餐区
        </button>
      </div>
      {tool === 'food' && (
        <FoodForm
          api={p.api}
          finished={async () => {
            await resource.reload()
            setTool('')
          }}
        />
      )}
      {tool === 'invite' && <TeamInvite {...p} />}
      <div className="ow-section-title">
        同事的推荐{resource.data && <small>{foods.length}</small>}
      </div>
      <LoadState resource={resource} />
      {resource.data && !foods.length && (
        <Empty icon="lunch" title="第一家好店，等你推荐">
          发布后，大家就可以投票和点评了。
        </Empty>
      )}
      {foods.map((food) => (
        <FoodCard
          key={food.id}
          chosen={pick?.id === food.id}
          food={food}
          p={p}
          reload={resource.reload}
        />
      ))}
    </div>
  )
}
