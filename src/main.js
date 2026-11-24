// Media Player: janela de skin (sem moldura, transparente) ligada na central de mídia do Windows.
// Controla o que estiver tocando no PC (Spotify, YouTube Music no Chrome, Edge...), sem login no player.
const { app, BrowserWindow, ipcMain, session, desktopCapturer, screen, shell, Menu } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const skins = require('./skin-manager');
const STATE_FILE = () => path.join(app.getPath('userData'), 'janela.json');
const PREFS_FILE = () => path.join(app.getPath('userData'), 'preferencias.json');

let skinWin = null;
let bridge = null;
let quitting = false;
let current = { source: '' };
let art = { key: '', art: '' };
let prefs = {};

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
let saveTimer = null;
function savePos() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (skinWin) try { fs.writeFileSync(STATE_FILE(), JSON.stringify(skinWin.getBounds())); } catch {}
  }, 400);
}
const savePrefs = () => { try { fs.writeFileSync(PREFS_FILE(), JSON.stringify(prefs)); } catch {} };

// ---------- ponte com a central de mídia do Windows ----------
// O Spotify só avisa a posição de vez em quando: entre um aviso e outro, o relógio segue aqui.
let clock = { raw: -1, at: 0 };
function smoothTime(s) {
  const now = Date.now();
  if (Math.abs(s.time - clock.raw) > 0.01) clock = { raw: s.time, at: now };
  let t = s.time;
  if (s.playing) t += (now - clock.at) / 1000;
  if (s.duration > 0) t = Math.min(t, s.duration);
  return t;
}

function startBridge() {
  bridge = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'media-bridge.ps1')], {
    stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
  });
  let buf = '';
  bridge.stdout.setEncoding('utf8');
  bridge.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let m; try { m = JSON.parse(line); } catch { continue; }
      onBridge(m);
    }
  });
  bridge.on('exit', () => { bridge = null; if (!quitting) setTimeout(startBridge, 1500); });
  if (prefs.source) send({ cmd: 'source', arg: prefs.source });
}
const send = (obj) => { if (bridge) bridge.stdin.write(JSON.stringify(obj) + '\n'); };

function onBridge(m) {
  if (!skinWin) return;
  if (m.type === 'state') {
    current = m;
    const st = { ...m, time: smoothTime(m), signedIn: true };
    st.art = art.key === `${m.source}|${m.title}|${m.artist}` ? art.art : '';
    skinWin.webContents.send('state', st);
  } else if (m.type === 'art') {
    art = m;
  } else if (m.type === 'sources') {
    const list = Array.isArray(m.list) ? m.list : m.list ? [m.list] : [];
    skinWin.webContents.send('sources', { list, chosen: prefs.source || '' });
  }
}

ipcMain.handle('cmd', (_e, name, arg) => {
  const isSpotify = /spotify/i.test(current.source || '');
  if (name === 'search') {
    const q = String(arg || '').slice(0, 200);
    if (!q) return null;
    return shell.openExternal(isSpotify ? `spotify:search:${encodeURIComponent(q)}` : `https://music.youtube.com/search?q=${encodeURIComponent(q)}`);
  }
  if (name === 'source') {
    prefs.source = String(arg || ''); savePrefs();
    send({ cmd: 'source', arg: prefs.source });
    return null;
  }
  if (name === 'seek') clock = { raw: Number(arg) || 0, at: Date.now() };
  if (['toggle', 'next', 'prev', 'seek', 'shuffle', 'repeat', 'volume', 'mute'].includes(name)) send({ cmd: name, arg });
  return null;
});

function createSkinWindow() {
  const saved = readJson(STATE_FILE());
  skinWin = new BrowserWindow({
    width: 760, height: 400,
    x: saved?.x, y: saved?.y,
    frame: false, transparent: true, resizable: false, maximizable: false, hasShadow: false,
    title: 'Media Player',
    webPreferences: { preload: path.join(__dirname, 'skin-preload.js'), contextIsolation: true, sandbox: false },
  });
  applySkin(process.env.SKIN || prefs.skin || 'aurora');
  skinWin.on('moved', savePos);
  skinWin.on('closed', () => { skinWin = null; app.quit(); });
  if (saved) {
    const area = screen.getDisplayMatching(saved).workArea;
    if (saved.x > area.x + area.width - 100 || saved.y > area.y + area.height - 100) skinWin.center();
  }
}

// ---------- skins ----------
function applySkin(id) {
  if (!skinWin) return;
  const skin = skins.findSkin(id) || skins.findSkin('aurora');
  prefs.skin = skin.id; savePrefs();
  skinWin.setIgnoreMouseEvents(false);
  if (skin.builtin) {
    const b = skinWin.getBounds();
    skinWin.setBounds({ x: b.x, y: b.y, width: 760, height: 400 });
    skinWin.loadFile(path.join(__dirname, 'skins', skin.id, 'index.html'));
  } else {
    skinWin.loadFile(path.join(__dirname, 'wmz', 'index.html'), { query: { skin: skin.id } });
  }
  if (chooserWin && !chooserWin.isDestroyed()) chooserWin.webContents.send('skins:changed', prefs.skin);
}

let chooserWin = null;
function openChooser() {
  if (chooserWin && !chooserWin.isDestroyed()) { chooserWin.show(); chooserWin.focus(); return; }
  chooserWin = new BrowserWindow({
    width: 980, height: 680, minWidth: 640, minHeight: 420,
    title: 'Trocar skin', autoHideMenuBar: true, backgroundColor: '#0e1a2e',
    webPreferences: { preload: path.join(__dirname, 'chooser', 'chooser-preload.js'), contextIsolation: true, sandbox: true },
  });
  chooserWin.loadFile(path.join(__dirname, 'chooser', 'index.html'));
  chooserWin.on('closed', () => { chooserWin = null; });
}

function showMenu() {
  if (!skinWin) return;
  const list = skins.listSkins();
  Menu.buildFromTemplate([
    { label: 'Trocar skin…', click: openChooser },
    { label: 'Skins instaladas', submenu: list.map((s) => ({ label: s.name, type: 'radio', checked: s.id === prefs.skin, click: () => applySkin(s.id) })) },
    { type: 'separator' },
    { label: 'Sempre visível', type: 'checkbox', checked: skinWin.isAlwaysOnTop(), click: (m) => skinWin.setAlwaysOnTop(m.checked) },
    { label: 'Minimizar', click: () => skinWin.minimize() },
    { label: 'Fechar', click: () => skinWin.close() },
  ]).popup({ window: skinWin });
}

ipcMain.handle('skin:load', (_e, id) => skins.loadFiles(id).catch((e) => { console.error(e); return null; }));
ipcMain.on('skin:resize', (_e, w, h) => {
  if (!skinWin) return;
  const b = skinWin.getBounds();
  w = Math.max(40, Math.min(2400, Math.round(w))); h = Math.max(30, Math.min(1600, Math.round(h)));
  if (b.width !== w || b.height !== h) skinWin.setBounds({ x: b.x, y: b.y, width: w, height: h });
});
ipcMain.on('openURL', (_e, url) => { if (/^https?:\/\//i.test(String(url))) shell.openExternal(String(url)); });

ipcMain.handle('skins:list', () => ({ list: skins.listSkins().map(({ id, name, builtin, fileName }) => ({ id, name, builtin, fileName })), current: prefs.skin }));
ipcMain.handle('skins:catalog', () => skins.catalog().catch((e) => ({ error: e.message })));
ipcMain.handle('skins:install', async (_e, url, fileName) => {
  try { const id = await skins.install(url, fileName); applySkin(id); return { ok: true, id }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('skins:apply', (_e, id) => { applySkin(id); return true; });
ipcMain.handle('skins:folder', () => { const d = skins.dirs().user; fs.mkdirSync(d, { recursive: true }); shell.openPath(d); });

ipcMain.on('win', (_e, action, arg) => {
  if (!skinWin) return;
  if (action === 'menu') return showMenu();
  if (action === 'skins') return openChooser();
  if (action === 'close') skinWin.close();
  if (action === 'minimize') skinWin.minimize();
  if (action === 'ignoreMouse') skinWin.setIgnoreMouseEvents(!!arg, { forward: true });
  // Biblioteca: abre o app que está tocando (Spotify) ou o YouTube Music no seu navegador.
  if (action === 'library') shell.openExternal(/spotify/i.test(current.source || '') ? 'spotify:' : 'https://music.youtube.com/');
  if (action === 'pin') skinWin.setAlwaysOnTop(!!arg);
  if (action === 'move' && arg) {
    const { width, height } = skinWin.getBounds();
    skinWin.setBounds({ x: Math.round(arg.x), y: Math.round(arg.y), width, height });
  }
});

app.whenReady().then(() => {
  prefs = readJson(PREFS_FILE()) || {};
  // Visualizador: captura o som que sai do PC (loopback) para as barras dançarem de verdade.
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] })
      .then((sources) => cb({ video: sources[0], audio: 'loopback' }))
      .catch(() => cb({}));
  });
  createSkinWindow();
  startBridge();
});

app.on('before-quit', () => { quitting = true; if (bridge) try { bridge.stdin.end(); bridge.kill(); } catch {} });
app.on('window-all-closed', () => app.quit());
