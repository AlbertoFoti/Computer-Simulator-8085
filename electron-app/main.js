// Electron main process: creates the window, application menu and the file
// open/save IPC handlers used by the renderer's Open/Save buttons.
const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const fs = require('fs/promises');
const path = require('path');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-software-rasterizer');
app.commandLine.appendSwitch('no-sandbox');

const isDev = process.argv.includes('--dev');
let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0f1216',
    title: 'Intel 8085 — Computer Architecture Simulator',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
}

function send(action) {
  if (mainWindow) mainWindow.webContents.send('menu-action', action);
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Open .asm…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        { label: 'Save .asm…', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Simulation',
      submenu: [
        { label: 'Run / Stop', accelerator: 'F5', click: () => send('run') },
        { label: 'Step', accelerator: 'F10', click: () => send('step') },
        { label: 'Reset', accelerator: 'CmdOrCtrl+R', click: () => send('reset') },
        { type: 'separator' },
        { label: 'Assemble & Load', accelerator: 'CmdOrCtrl+B', click: () => send('assemble') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'About',
      submenu: [
        {
          label: '© 2022 Alberto Foti. All rights reserved',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'About',
              message: 'Intel 8085 — Computer Architecture Simulator',
              detail:
                'Desktop (Electron) edition.\nSimulator core ported from the original C++/ImGui project.\n\n© 2022 Alberto Foti. All Rights Reserved.',
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---- IPC: file dialogs ----
ipcMain.handle('dialog:open-asm', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Open assembly program',
    filters: [
      { name: 'Assembly', extensions: ['asm', 'txt'] },
      { name: 'All Files', extensions: ['*'] },
    ],
    properties: ['openFile'],
  });
  if (canceled || filePaths.length === 0) return { canceled: true };
  const content = await fs.readFile(filePaths[0], 'utf8');
  return { canceled: false, content, path: filePaths[0] };
});

ipcMain.handle('dialog:save-asm', async (_evt, content) => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Save assembly program',
    defaultPath: 'program.asm',
    filters: [{ name: 'Assembly', extensions: ['asm'] }, { name: 'Text', extensions: ['txt'] }],
  });
  if (canceled || !filePath) return { canceled: true };
  await fs.writeFile(filePath, content, 'utf8');
  return { canceled: false, path: filePath };
});

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
