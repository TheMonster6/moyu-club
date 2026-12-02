import { createRoot } from 'react-dom/client'
import App from './App'
import { appPath } from './data'
import './style.css'
createRoot(document.getElementById('root')!).render(<App />)
if (
  import.meta.env.PROD &&
  'serviceWorker' in navigator &&
  window.isSecureContext
) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(appPath('sw.js'), { scope: appPath() }).catch(() => {})
  })
}
