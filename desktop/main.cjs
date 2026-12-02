const {app, BrowserWindow, Menu, ipcMain, session} = require('electron')
const {spawn} = require('node:child_process')
const {mkdirSync, readFileSync, writeFileSync} = require('node:fs')
const {join, resolve} = require('node:path')
const {pathToFileURL} = require('node:url')

const port = Number(process.env.OFFICE_LOCAL_PORT || 4174)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('本机服务端口无效')
const local = 'http://127.0.0.1:' + port
if (process.env.OFFICE_USER_DATA_DIR) {
  const profile = resolve(process.env.OFFICE_USER_DATA_DIR)
  mkdirSync(profile, {recursive:true})
  app.setPath('userData', profile)
}
const settingsPage = join(__dirname, 'connection.html')
const settingsFile = () => join(app.getPath('userData'), 'connection.json')
const sleep = ms => new Promise(done => setTimeout(done, ms))
let localServer, mainWindow, settingsWindow, shuttingDown = false
let currentOrigin = local, startupError = '', serviceError = ''

function validOrigin(input) {
  let url
  try { url = new URL(input) } catch { throw Error('请输入完整的服务地址，例如 ' + local) }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw Error('请输入仅包含协议、主机和端口的服务地址')
  return url.origin
}

async function isOffice(origin) {
  try {
    const response = await fetch(origin + '/api/health', {redirect:'error', signal:AbortSignal.timeout(1800)})
    const data = await response.json()
    return response.ok && data.ok === true && data.app === 'off-work-run'
  } catch { return false }
}

async function startLocal() {
  if (await isOffice(local)) return
  if (!localServer) {
    const base = app.isPackaged ? join(process.resourcesPath, 'office-service') : app.getAppPath()
    serviceError = ''
    const child = spawn(process.execPath, [join(base, 'server', 'index.mjs')], {
      windowsHide:true, stdio:['ignore', 'ignore', 'pipe', 'ipc'],
      env:{...process.env, ELECTRON_RUN_AS_NODE:'1', HOST:'127.0.0.1', PORT:String(port),
        DATA_DIR:join(app.getPath('userData'), 'data')}
    })
    localServer = child
    child.stderr.on('data', data => {serviceError = String(data).slice(-1200)})
    child.on('error', error => {serviceError = error.message})
    child.once('exit', () => {if (localServer === child) localServer = undefined})
  }
  for (let i=0; i<50 && localServer; i++) {
    if (await isOffice(local)) return
    await sleep(150)
  }
  throw Error('本机办公室服务启动失败。' + (serviceError ? '\n' + serviceError : '请确认端口可用。'))
}

async function connect(origin) {
  if (origin === local) await startLocal()
  else if (!(await isOffice(origin))) throw Error('没有收到办公室服务响应。请核对地址，并确认同事已启动服务。')
  await mainWindow.loadURL(origin)
  currentOrigin = origin
  mainWindow.show()
}

function showSettings() {
  if (settingsWindow) {settingsWindow.focus(); return}
  settingsWindow = new BrowserWindow({
    parent:mainWindow, modal:true, width:510, height:370, resizable:false, autoHideMenuBar:true,
    title:'连接办公室服务器', backgroundColor:'#f8f7ee',
    webPreferences:{preload:join(__dirname, 'settings-preload.cjs'), contextIsolation:true, sandbox:true, nodeIntegration:false}
  })
  settingsWindow.setMenu(null)
  settingsWindow.webContents.setWindowOpenHandler(() => ({action:'deny'}))
  settingsWindow.webContents.on('will-navigate', e => e.preventDefault())
  settingsWindow.loadFile(settingsPage)
  settingsWindow.once('closed', () => {settingsWindow = undefined})
}

function isSettings(event) {
  return event.sender === settingsWindow?.webContents &&
    event.senderFrame === settingsWindow.webContents.mainFrame && event.senderFrame.url === pathToFileURL(settingsPage).href
}
ipcMain.handle('office-connection', event => isSettings(event) ? {origin:currentOrigin, error:startupError} : null)
ipcMain.handle('set-office-origin', async (event, input) => {
  if (!isSettings(event)) return '无效的设置窗口'
  try {
    const origin = validOrigin(input)
    await connect(origin)
    writeFileSync(settingsFile(), JSON.stringify({origin}), 'utf8')
    startupError = ''
    settingsWindow?.close()
    return ''
  } catch (e) {return e.message}
})

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {mainWindow?.restore(); mainWindow?.focus()})
  app.whenReady().then(async () => {
    app.setAppUserModelId('studio.offwork.run')
    const permits = (contents, permission) => contents === mainWindow?.webContents &&
      ['clipboard-sanitized-write', 'fullscreen'].includes(permission)
    session.defaultSession.setPermissionCheckHandler(permits)
    session.defaultSession.setPermissionRequestHandler((contents, permission, reply) => reply(permits(contents, permission)))
    session.defaultSession.setDisplayMediaRequestHandler((_request, reply) => reply({}))
    mainWindow = new BrowserWindow({
      width:1480, height:920, minWidth:850, minHeight:620, show:false, backgroundColor:'#f6f5ed',
      autoHideMenuBar:true, icon:join(app.getAppPath(), 'public', 'icon.ico'),
      webPreferences:{contextIsolation:true, nodeIntegration:false, sandbox:true}
    })
    mainWindow.webContents.setWindowOpenHandler(() => ({action:'deny'}))
    mainWindow.webContents.on('will-navigate', (event, url) => {
      try {if (new URL(url).origin !== currentOrigin) event.preventDefault()} catch {event.preventDefault()}
    })
    mainWindow.webContents.on('before-input-event', (event,input) => {
      if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'o') {
        event.preventDefault()
        showSettings()
      }
    })
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {label:'办公室', submenu:[
        {label:'连接办公室服务器…', accelerator:'CmdOrCtrl+Shift+O', click:showSettings},
        {label:'重新载入', role:'reload'}, {label:'退出', role:'quit'}]},
      {label:'视图', submenu:[{role:'togglefullscreen'}, {role:'resetZoom'}, {role:'zoomIn'}, {role:'zoomOut'}]}
    ]))
    let saved
    try {saved = JSON.parse(readFileSync(settingsFile(), 'utf8')).origin} catch {}
    try {
      currentOrigin = validOrigin(process.env.OFFICE_SERVER_URL || saved || local)
      await connect(currentOrigin)
      startupError = ''
    } catch (error) {
      startupError = error.message
      mainWindow.show()
      showSettings()
    }
  })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', event => {
    if (!localServer || shuttingDown) return
    event.preventDefault()
    shuttingDown = true
    const child = localServer
    const timeout = setTimeout(() => child.kill(), 3500)
    child.once('exit', () => {clearTimeout(timeout); app.quit()})
    if (child.connected) child.send({type:'shutdown'}, error => {if (error) child.kill()})
    else child.kill()
  })
}
