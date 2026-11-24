// Gerenciador de skins: lista, extrai (.wmz é um zip), lê os arquivos, baixa do acervo e monta o catálogo.
const { app, net } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const CATALOG_URL = 'https://wmpskinsarchive.neocities.org/';
const ARCHIVE_PREFIX = 'https://archive.org/download/windowsmediaplayerskinscollection/';
const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');

const dirs = () => ({
  bundled: path.join(__dirname, '..', 'skins-wmz'),
  user: path.join(app.getPath('userData'), 'skins-wmz'),
  cache: path.join(app.getPath('userData'), 'skins-cache'),
  catalog: path.join(app.getPath('userData'), 'catalogo.json'),
});

const BUILTIN = [{ id: 'aurora', name: 'Aurora', builtin: true }];

function listSkins() {
  const d = dirs();
  const seen = new Map();
  for (const dir of [d.bundled, d.user]) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch {}
    for (const n of names) if (/\.wmz$/i.test(n)) seen.set(n.toLowerCase(), { id: 'wmz:' + n, name: n.replace(/\.wmz$/i, ''), file: path.join(dir, n), fileName: n });
  }
  return [...BUILTIN, ...[...seen.values()].sort((a, b) => a.name.localeCompare(b.name))];
}

const findSkin = (id) => listSkins().find((s) => s.id === id);

function extract(skin) {
  const d = dirs();
  const st = fs.statSync(skin.file);
  const out = path.join(d.cache, skin.fileName.replace(/[^\w.-]+/g, '_') + '-' + Math.floor(st.mtimeMs));
  if (fs.existsSync(path.join(out, '.ok'))) return Promise.resolve(out);
  fs.mkdirSync(out, { recursive: true });
  return new Promise((resolve, reject) => {
    // tar do Windows lê zip; ele recusa caminhos com ".." ou absolutos.
    execFile(TAR, ['-xf', skin.file, '-C', out], { windowsHide: true }, (err) => {
      if (err) return reject(err);
      fs.writeFileSync(path.join(out, '.ok'), '');
      resolve(out);
    });
  });
}

const IMG = { '.bmp': 'image/bmp', '.gif': 'image/gif', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon' };
const TEXT = new Set(['.wms', '.js', '.txt', '.xml', '.htm', '.html']);

function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.subarray(2));
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return new TextDecoder('utf-8').decode(buf.subarray(3));
  // UTF-16 sem BOM: muitos zeros em posições ímpares
  if (buf.length > 4 && buf[1] === 0 && buf[3] === 0) return new TextDecoder('utf-16le').decode(buf);
  return new TextDecoder('windows-1252').decode(buf);
}

async function loadFiles(id) {
  const skin = findSkin(id);
  if (!skin || skin.builtin) return null;
  const root = await extract(skin);
  const files = {};
  let total = 0;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) { walk(full); continue; }
      const ext = path.extname(ent.name).toLowerCase();
      const rel = path.relative(root, full).split(path.sep).join('/').toLowerCase();
      const size = fs.statSync(full).size;
      if (size > 12 * 1024 * 1024 || (total += size) > 60 * 1024 * 1024) continue;
      if (IMG[ext]) files[rel] = { type: 'img', data: `data:${IMG[ext]};base64,${fs.readFileSync(full).toString('base64')}` };
      else if (TEXT.has(ext)) files[rel] = { type: 'text', data: decodeText(fs.readFileSync(full)) };
    }
  };
  walk(root);
  return { name: skin.name, files };
}

// ---------- catálogo do acervo ----------
function parseCatalog(html) {
  const rows = html.split(/<tr[\s>]/i).slice(1);
  const out = [];
  for (const r of rows) {
    const wmz = r.match(/href="(https:\/\/archive\.org\/download\/windowsmediaplayerskinscollection\/[^"]+?\.wmz)"/i);
    if (!wmz) continue;
    const img = r.match(/<img[^>]*src="([^"]+)"/i);
    const tds = [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim()).filter(Boolean);
    const fileName = decodeURIComponent(wmz[1].split('/').pop());
    out.push({
      name: tds[0] || fileName.replace(/\.wmz$/i, ''),
      url: wmz[1],
      fileName,
      preview: img ? new URL(img[1], CATALOG_URL).href : '',
    });
  }
  return out;
}

async function catalog() {
  const d = dirs();
  try {
    const cached = JSON.parse(fs.readFileSync(d.catalog, 'utf8'));
    if (cached && Date.now() - cached.at < 7 * 864e5 && cached.items.length) return cached.items;
  } catch {}
  const res = await net.fetch(CATALOG_URL);
  const items = parseCatalog(await res.text());
  if (items.length) { try { fs.writeFileSync(d.catalog, JSON.stringify({ at: Date.now(), items })); } catch {} }
  return items;
}

async function install(url, fileName) {
  if (!String(url).startsWith(ARCHIVE_PREFIX)) throw new Error('Endereço fora do acervo');
  const safe = path.basename(String(fileName || url.split('/').pop())).replace(/[<>:"/\\|?*]+/g, '_');
  if (!/\.wmz$/i.test(safe)) throw new Error('Não é uma skin .wmz');
  const res = await net.fetch(url);
  if (!res.ok) throw new Error('Download falhou (' + res.status + ')');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Error('Arquivo não é uma skin válida');
  if (buf.length > 30 * 1024 * 1024) throw new Error('Arquivo grande demais');
  const d = dirs();
  fs.mkdirSync(d.user, { recursive: true });
  fs.writeFileSync(path.join(d.user, safe), buf);
  return 'wmz:' + safe;
}

module.exports = { listSkins, findSkin, loadFiles, catalog, install, dirs };
