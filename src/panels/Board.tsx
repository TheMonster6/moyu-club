import { useState } from 'react'
import {
  Avatar,
  Empty,
  Icon,
  LoadState,
  Notice,
  formatTime,
  lastEvent,
  memberById,
  nameOf,
  post,
  useAction,
  useResource,
} from './shared'
import type { SocialProps } from './shared'

const categories = [
  '职场趣事',
  '糗事',
  '段子',
  '日常分享',
  '美食分享',
  '吐槽',
  '建议',
]
interface Comment {
  id: string
  from: string
  text: string
  at: number
}
interface BoardPost extends Comment {
  category: string
  likes: number
  liked: boolean
  comments: Comment[]
}
function Moderation({
  item,
  type,
  p,
  reload,
}: {
  item: Comment
  type: 'post' | 'comment'
  p: SocialProps
  reload: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'report' | 'delete' | ''>('')
  const [reason, setReason] = useState('涉及隐私或内部信息')
  const action = useAction()
  const own = item.from === p.self?.id
  return (
    <div className="ow-moderation">
      <button
        className="ow-more"
        aria-expanded={open}
        aria-label={type === 'post' ? '帖子选项' : '评论选项'}
        onClick={() => {
          setOpen(!open)
          setMode('')
        }}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div className="ow-mod-menu">
          {!mode &&
            (own ? (
              <button
                className="ow-link ow-danger"
                onClick={() => setMode('delete')}
              >
                删除我的{type === 'post' ? '帖子' : '评论'}
              </button>
            ) : (
              <>
                <button className="ow-link" onClick={() => setMode('report')}>
                  举报
                </button>
                <button
                  className="ow-link"
                  disabled={action.busy}
                  onClick={() =>
                    void action.run(async () => {
                      await p.api('/blocks', post({ userId: item.from }))
                      await reload()
                      p.onRefresh()
                    })
                  }
                >
                  屏蔽此人
                </button>
              </>
            ))}
          {mode === 'report' && (
            <form
              className="ow-form"
              onSubmit={(e) => {
                e.preventDefault()
                void action.run(async () => {
                  await p.api('/reports', post({ type, id: item.id, reason }))
                  setOpen(false)
                  setMode('')
                }, '举报已收到')
              }}
            >
              <label>
                举报原因
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                >
                  {[
                    '涉及隐私或内部信息',
                    '辱骂或骚扰',
                    '垃圾广告',
                    '其他不当内容',
                  ].map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              </label>
              <button className="ow-btn" disabled={action.busy}>
                提交举报
              </button>
            </form>
          )}
          {mode === 'delete' && (
            <>
              <span className="ow-muted">
                确认删除{type === 'post' ? '这条帖子和评论' : '这条评论'}？
              </span>
              <button
                className="ow-link ow-danger"
                disabled={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    await p.api(
                      (type === 'post' ? '/posts/' : '/comments/') +
                        encodeURIComponent(item.id),
                      { method: 'DELETE' },
                    )
                    await reload()
                  })
                }
              >
                确认删除
              </button>
              <button
                className="ow-link"
                onClick={() => {
                  setOpen(false)
                  setMode('')
                }}
              >
                取消
              </button>
            </>
          )}
        </div>
      )}
      <Notice action={action} />
    </div>
  )
}
function PostCard({
  item,
  p,
  reload,
}: {
  item: BoardPost
  p: SocialProps
  reload: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const action = useAction()
  const base = '/posts/' + encodeURIComponent(item.id)
  return (
    <article className="ow-card ow-post">
      <div className="ow-meta-row">
        <div className="ow-author">
          <Avatar person={memberById(p.members, item.from)} />
          <div>
            <strong>{nameOf(p.members, item.from)}</strong>
            <small>
              {formatTime(item.at)} · {item.category}
            </small>
          </div>
        </div>
        <Moderation item={item} type="post" p={p} reload={reload} />
      </div>
      <p className="ow-post-text">{item.text}</p>
      <div className="ow-card-actions">
        <button
          disabled={action.busy}
          aria-pressed={item.liked}
          className={'ow-btn ow-small' + (item.liked ? ' selected' : '')}
          onClick={() =>
            void action.run(async () => {
              await p.api(base + '/like', post())
              await reload()
            })
          }
        >
          <Icon name="heart" size={13} />
          {item.liked ? '已赞' : '点赞'} {item.likes}
        </button>
        <button
          className="ow-link"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          评论 {item.comments.length}
        </button>
      </div>
      {open && (
        <div className="ow-thread">
          {item.comments.map((comment) => (
            <div className="ow-comment" key={comment.id}>
              <div className="ow-meta-row">
                <div className="ow-byline">
                  <strong>{nameOf(p.members, comment.from)}</strong>{' '}
                  {formatTime(comment.at)}
                </div>
                <Moderation
                  item={comment}
                  type="comment"
                  p={p}
                  reload={reload}
                />
              </div>
              <p>{comment.text}</p>
            </div>
          ))}
          <form
            className="ow-inline-form"
            onSubmit={(e) => {
              e.preventDefault()
              void action.run(async () => {
                await p.api(base + '/comments', post({ text: text.trim() }))
                setText('')
                await reload()
              })
            }}
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label="写评论"
              placeholder="写一条评论…"
              required
              maxLength={500}
            />
            <button className="ow-btn" disabled={action.busy || !text.trim()}>
              发表
            </button>
          </form>
        </div>
      )}
      <Notice action={action} />
    </article>
  )
}
export function Board(p: SocialProps) {
  const [composer, setComposer] = useState(false)
  const [filter, setFilter] = useState('')
  const [category, setCategory] = useState(categories[0])
  const [text, setText] = useState('')
  const action = useAction()
  const resource = useResource<{ items: BoardPost[] }>(
    p.api,
    '/posts',
    lastEvent(
      p.events,
      (e) =>
        e.type === 'refresh' && (e.scope === 'posts' || e.scope === 'blocks'),
    ),
  )
  const items =
    resource.data?.items.filter((x) => !filter || x.category === filter) || []
  return (
    <div className="ow-pad">
      <div className="ow-board-tools">
        <select
          aria-label="帖子分类"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">全部话题</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button
          className="ow-btn ow-primary"
          aria-expanded={composer}
          onClick={() => setComposer(!composer)}
        >
          <Icon name="plus" />
          {composer ? '收起' : '发帖子'}
        </button>
      </div>
      {composer && (
        <form
          className="ow-paper ow-form"
          onSubmit={(e) => {
            e.preventDefault()
            void action.run(async () => {
              await p.api('/posts', post({ category, text: text.trim() }))
              setText('')
              setComposer(false)
              setFilter('')
              await resource.reload()
            }, '帖子已发布')
          }}
        >
          <label>
            选择话题
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            帖子内容
            <textarea
              rows={4}
              maxLength={1500}
              value={text}
              required
              placeholder="茶水间里聊点什么？"
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <span className="ow-muted">
            请尊重同事隐私，勿发布未经授权的公司内部信息。
          </span>
          <button
            className="ow-btn ow-primary"
            disabled={!text.trim() || action.busy}
          >
            发布帖子
          </button>
        </form>
      )}
      <Notice action={action} />
      <LoadState resource={resource} />
      {resource.data && !items.length && (
        <Empty
          icon="board"
          title={filter ? '这个话题还没有帖子' : '茶水间等你开个话题'}
        >
          分享今天的小趣事，或给办公室提个建议。
        </Empty>
      )}
      {items.map((item) => (
        <PostCard key={item.id} item={item} p={p} reload={resource.reload} />
      ))}
    </div>
  )
}
