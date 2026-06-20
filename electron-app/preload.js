// Secure bridge between the sandboxed renderer and the main process.
// Only a small, explicit surface is exposed on window.api.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  openAsm: () => ipcRenderer.invoke('dialog:open-asm'),
  saveAsm: (content) => ipcRenderer.invoke('dialog:save-asm', content),
  onMenuAction: (callback) => {
    ipcRenderer.on('menu-action', (_evt, action) => callback(action));
  },
});
