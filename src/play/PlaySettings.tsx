import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, X } from 'lucide-react'
import {
  defaultPlayLabels,
  playKinds,
  playSpaces,
  playLabel,
  type LabelKey,
  type PlayKind,
  type PlayPreferences,
  type RoomLabels,
} from './labels'

type Props = {
  mode: 'labels' | 'phrases'
  prefs: PlayPreferences
  labels: RoomLabels
  onLabels: (labels: RoomLabels) => void | Promise<unknown>
  onPrefs: (prefs: PlayPreferences) => void | Promise<unknown>
  onClose: () => void
}
const placesAndActions: LabelKey[] = [
  'work',
  'coffee',
  'lounge',
  'game',
  'lunch',
  'meeting',
  'exit',
  'desk',
]
const sectionTitles: LabelKey[] = [
  'status',
  'pass',
  'travel',
  'people',
  'board',
  'lunchBoard',
  'chat',
  'boardNav',
  'chatOpen',
]

export function PlaySettings({
  mode,
  prefs,
  labels,
  onLabels,
  onPrefs,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [initial] = useState<RoomLabels>(() => ({
    ...(mode === 'labels' ? labels : prefs.phrases),
  }))
  const [values, setValues] = useState<RoomLabels>(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const groups: [string, LabelKey[]][] =
    mode === 'labels'
      ? [
          ['空间', playSpaces],
          ['同事互动', playKinds],
          ['设施与活动', placesAndActions],
          ['栏目与入口', sectionTitles],
        ]
      : [['动作气泡', playKinds]]
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [])
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const patch: RoomLabels = {}
      for (const [, keys] of groups)
        for (const key of keys) {
          const value = (values[key] || '').trim()
          if (value !== (initial[key] || '')) patch[key] = value
        }
      if (Object.keys(patch).length) {
        if (mode === 'labels') await onLabels(patch)
        else
          await onPrefs({ phrases: patch as Partial<Record<PlayKind, string>> })
      }
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败，请再试一次')
      setSaving(false)
    }
  }
  const title = mode === 'labels' ? '自定义办公室文字' : '我的动作短语'
  return (
    <dialog
      className="play-settings"
      aria-label={title}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (!saving) onClose()
      }}
    >
      <form onSubmit={save}>
        <header>
          <div>
            <h2>{title}</h2>
            <p>
              {mode === 'labels'
                ? '房间成员共享这些名称，留空使用默认名称。'
                : '互动时显示你写的短语，留空使用默认气泡。'}
            </p>
          </div>
          <button
            aria-label="关闭"
            type="button"
            disabled={saving}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        <div className="play-settings-body">
          {groups.map(([name, keys]) => (
            <fieldset key={name}>
              <legend>{name}</legend>
              <div>
                {keys.map((key) => (
                  <label key={key}>
                    <span>
                      {mode === 'labels'
                        ? key === 'boardNav'
                          ? '顶部茶水间入口'
                          : defaultPlayLabels[key]
                        : playLabel(labels, key)}
                    </span>
                    <input
                      value={values[key] || ''}
                      maxLength={mode === 'labels' ? 24 : 40}
                      placeholder={
                        mode === 'labels' ? defaultPlayLabels[key] : '默认气泡'
                      }
                      onChange={(e) =>
                        setValues((old) => ({ ...old, [key]: e.target.value }))
                      }
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <footer>
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="play-save" disabled={saving}>
            <Check size={16} />
            {saving ? '保存中…' : '保存修改'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
