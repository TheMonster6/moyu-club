import { useEffect, useState } from 'react'
import { Download, MonitorDown, Copy, Check } from 'lucide-react'
import { Modal } from './Dialogs'
import { appAddress, appPath } from './data'

interface InstallEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: string }>
}
export function useWebInstall() {
  const [offer, setOffer] = useState<InstallEvent | null>(null)
  useEffect(() => {
    function listen(e: Event) {
      e.preventDefault()
      setOffer(e as InstallEvent)
    }
    function done() {
      setOffer(null)
    }
    window.addEventListener('beforeinstallprompt', listen)
    window.addEventListener('appinstalled', done)
    return () => {
      window.removeEventListener('beforeinstallprompt', listen)
      window.removeEventListener('appinstalled', done)
    }
  }, [])
  return offer
    ? async () => {
        await offer.prompt()
        await offer.userChoice
        setOffer(null)
      }
    : undefined
}
export function Downloads({
  install,
  close,
}: {
  install?: () => Promise<void>
  close: () => void
}) {
  const [copied, setCopied] = useState(false)
  return (
    <Modal title="下载与安装" close={close}>
      <div className="download-options">
        <section>
          <MonitorDown size={24} />
          <div>
            <h3>把这个办公室放到桌面</h3>
            <p>从桌面打开同一个服务器，继续使用这里的账号和同事列表。</p>
            {install ? (
              <button className="outline" onClick={() => void install()}>
                安装网页版
              </button>
            ) : (
              <small>
                {window.matchMedia('(display-mode: standalone)').matches
                  ? '当前已在应用窗口中运行。'
                  : '支持安装的浏览器可在菜单中选择「安装应用」或「添加到主屏幕」。'}
              </small>
            )}
            <button
              className="copy-origin"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(appAddress())
                  setCopied(true)
                } catch {
                  window.prompt('复制办公室地址', appAddress())
                }
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}{' '}
              {copied ? '已复制' : '复制当前服务器地址'}
            </button>
          </div>
        </section>
        <section>
          <Download size={24} />
          <div>
            <h3>下载网页便携包</h3>
            <p>
              含完整游戏、多人服务和 SQLite。解压后用 Node.js 22.16
              或更新版本启动，可在自己的电脑或服务器建新空间。
            </p>
            <a
              className="primary"
              href={appPath('downloads/moyu-portable.zip')}
              download="摸鱼万岁-网页便携版.zip"
            >
              下载 ZIP <Download size={16} />
            </a>
          </div>
        </section>
      </div>
    </Modal>
  )
}
