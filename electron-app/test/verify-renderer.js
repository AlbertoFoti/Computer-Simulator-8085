// One-off harness: loads the real renderer in Electron, captures any console
// errors, drives the UI (assemble default program, then Step), reads back DOM
// state, and writes a screenshot. Run with: electron test/verify-renderer.js
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const logs = [];

app.commandLine.appendSwitch('no-sandbox');

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false, // test harness only; the shipped app keeps sandbox: true
    },
  });

  win.webContents.on('console-message', (_e, level, message) => {
    logs.push(`[${level}] ${message}`);
  });

  await win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  await new Promise((r) => setTimeout(r, 600));

  // Read state after boot (default program assembled + loaded).
  const afterBoot = await win.webContents.executeJavaScript(`(() => ({
    asmLog: document.getElementById('asm-log').textContent.split('\\n')[0],
    regA: document.getElementById('r-A').textContent,
    pc: document.getElementById('r-PC').textContent,
    memMeta: document.getElementById('mem-meta').textContent,
    cell0: document.querySelector('#memory .mem-row .mem-cell').textContent,
  }))()`);

  // Step through the whole 'add' program (8 instructions) by clicking Step.
  await win.webContents.executeJavaScript(`(() => {
    for (let i = 0; i < 8; i++) document.getElementById('btn-step').click();
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 200));

  const afterRun = await win.webContents.executeJavaScript(`(() => {
    const cells = document.querySelectorAll('#memory .mem-cell');
    // memory cell at absolute address 0x72 (row*16 already accounts for header span being separate)
    return {
      regA: document.getElementById('r-A').textContent,
      end: document.getElementById('end-status').textContent,
      status: document.getElementById('status-msg').textContent,
      mem72: cells[0x72].textContent,
    };
  })()`);

  // Screenshot is best-effort: capturePage can hang under software rendering.
  let shot = 'skipped';
  try {
    const img = await Promise.race([
      win.webContents.capturePage(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
    ]);
    const out = path.join(__dirname, 'screenshot.png');
    fs.writeFileSync(out, img.toPNG());
    shot = out;
  } catch (e) {
    shot = 'unavailable (' + e.message + ')';
  }

  console.log('=== console messages from renderer ===');
  console.log(logs.length ? logs.join('\n') : '(none)');
  console.log('=== after boot ===');
  console.log(JSON.stringify(afterBoot, null, 2));
  console.log('=== after 8 steps (add.asm) ===');
  console.log(JSON.stringify(afterRun, null, 2));
  console.log('=== screenshot:', shot, '===');

  process.exit(0);
});
