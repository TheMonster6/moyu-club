const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('connection',{
  read:()=>ipcRenderer.invoke('office-connection'),
  save:origin=>ipcRenderer.invoke('set-office-origin',origin)
})

