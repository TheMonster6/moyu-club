import { createServer as createVite } from 'vite'
import { makeServer } from '../server/index.mjs'

const api = makeServer()
let vite
async function stop() {
  await Promise.allSettled([vite?.close(), api.close()])
}
try {
  const { port } = await api.listen(Number(process.env.PORT || 4174))
  const target = 'http://127.0.0.1:' + port
  vite = await createVite({
    server: {
      host: '127.0.0.1',
      port: Number(process.env.VITE_PORT || 5173),
      strictPort: true,
      proxy: {
        '/api': { target, changeOrigin: false },
        '/downloads': { target, changeOrigin: false },
        '/ws': { target, ws: true, changeOrigin: false },
      },
    },
  })
  await vite.listen()
  vite.printUrls()
  for (const event of ['SIGINT', 'SIGTERM'])
    process.once(event, () => stop().then(() => process.exit(0)))
  process.on('message', (message) => {
    if (message?.type === 'shutdown') void stop().then(() => process.exit(0))
  })
} catch (error) {
  await stop()
  throw error
}
