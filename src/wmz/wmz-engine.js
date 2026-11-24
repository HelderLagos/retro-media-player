// Interpretador de skins do Windows Media Player (.wmz → .wms + imagens + JScript).
// Monta a skin original com HTML/canvas e liga os controles na central de mídia do Windows.
// Suporta: view, subview, button (+ play/pause/stop/prev/next/mute/ffwd/rew), buttongroup (+ elementos),
// slider, customslider, progressbar, text, effects (visualizador), video, playlist, equalizerSettings,
// player/mediacenter (eventos), moveTo/alphaBlendTo, expressões jscript:/wmpprop:/wmpenabled: e scripts.
(async () => {
  'use strict';
  const P = window.player;
  const params = new URLSearchParams(location.search);
  const skinId = params.get('skin');
  const stage = document.getElementById('stage');
  const tip = document.getElementById('tip');

  // ======================================================================
  // Arquivos da skin
  // ======================================================================
  const pkg = await P.loadSkin(skinId);
  if (!pkg || !pkg.files) { stage.textContent = 'Não consegui abrir esta skin.'; P.resize(320, 60); return; }
  const files = pkg.files;
  const keyOf = (n) => String(n || '').trim().replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  const fileFor = (n) => {
    const k = keyOf(n);
    if (files[k]) return files[k];
    const base = k.split('/').pop();
    const hit = Object.keys(files).find((f) => f.split('/').pop() === base);
    return hit ? files[hit] : null;
  };

  const images = {};
  await Promise.all(Object.entries(files).filter(([, f]) => f.type === 'img').map(([k, f]) => new Promise((res) => {
    const im = new Image();
    im.onload = () => { images[k] = im; res(); };
    im.onerror = () => res();
    im.src = f.data;
  })));
  const imageFor = (n) => {
    if (!n) return null;
    const k = keyOf(n);
    if (images[k]) return images[k];
    const base = k.split('/').pop();
    const hit = Object.keys(images).find((f) => f.split('/').pop() === base);
    return hit ? images[hit] : null;
  };

  // ---------- cores e imagens com transparência ----------
  const NAMED = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', lime: '#00ff00', blue: '#0000ff', yellow: '#ffff00', magenta: '#ff00ff', fuchsia: '#ff00ff', cyan: '#00ffff', aqua: '#00ffff', gray: '#808080', grey: '#808080', silver: '#c0c0c0', navy: '#000080', maroon: '#800000', purple: '#800080', teal: '#008080', olive: '#808000', orange: '#ffa500' };
  function parseColor(c) {
    if (c == null) return null;
    c = String(c).trim().toLowerCase();
    if (!c || c === 'none' || c === 'transparent') return null;
    if (NAMED[c]) c = NAMED[c];
    let m = c.match(/^#?([0-9a-f]{6})$/);
    if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    m = c.match(/^#?([0-9a-f]{3})$/);
    if (m) return [...m[1]].map((h) => parseInt(h + h, 16));
    return null;
  }
  const cssColor = (c) => { const v = parseColor(c); return v ? `rgb(${v[0]},${v[1]},${v[2]})` : 'transparent'; };
  const near = (d, i, rgb, tol = 2) => Math.abs(d[i] - rgb[0]) <= tol && Math.abs(d[i + 1] - rgb[1]) <= tol && Math.abs(d[i + 2] - rgb[2]) <= tol;

  const keyedCache = new Map();
  // Devolve {canvas, data, w, h, url} com as cores-chave viradas em transparente.
  function keyed(name, ...colors) {
    const im = imageFor(name);
    if (!im) return null;
    const cols = colors.map(parseColor).filter(Boolean);
    const ck = keyOf(name) + '|' + cols.map((c) => c.join(',')).join('|');
    if (keyedCache.has(ck)) return keyedCache.get(ck);
    const cv = document.createElement('canvas');
    cv.width = im.naturalWidth; cv.height = im.naturalHeight;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(im, 0, 0);
    const id = cx.getImageData(0, 0, cv.width, cv.height);
    if (cols.length) {
      const d = id.data;
      for (let i = 0; i < d.length; i += 4) for (const c of cols) if (near(d, i, c)) { d[i + 3] = 0; break; }
      cx.putImageData(id, 0, 0);
    }
    const out = { canvas: cv, data: id, w: cv.width, h: cv.height, url: cv.toDataURL() };
    keyedCache.set(ck, out);
    return out;
  }
  const alphaAt = (k, x, y, tiled) => {
    if (!k) return 0;
    if (tiled) { x = ((x % k.w) + k.w) % k.w; y = ((y % k.h) + k.h) % k.h; }
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= k.w || y >= k.h) return 0;
    return k.data.data[(y * k.w + x) * 4 + 3];
  };

  // ======================================================================
  // Estado do player (vem da central de mídia do Windows)
  // ======================================================================
  let S = { title: '', artist: '', album: '', playing: false, time: 0, duration: 0, volume: 50, muted: false, shuffle: false, repeat: 'NONE', source: '' };
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(r).padStart(2, '0'); };

  // Objeto que aceita qualquer caixa de letra (o JScript do WMP não diferencia).
  function ci(obj) {
    const map = {};
    let o = obj;
    while (o && o !== Object.prototype) { for (const k of Object.getOwnPropertyNames(o)) if (!(k.toLowerCase() in map)) map[k.toLowerCase()] = k; o = Object.getPrototypeOf(o); }
    return new Proxy(obj, {
      get(t, k) { if (typeof k !== 'string') return t[k]; const r = map[k.toLowerCase()]; return r ? t[r] : undefined; },
      set(t, k, v) { const r = map[String(k).toLowerCase()]; t[r || k] = v; if (!r) map[String(k).toLowerCase()] = k; return true; },
      has(t, k) { return typeof k === 'string' && k.toLowerCase() in map; },
    });
  }

  const PS = { psUndefined: 0, psStopped: 1, psPaused: 2, psPlaying: 3, psScanForward: 4, psScanReverse: 5, psBuffering: 6, psWaiting: 7, psMediaEnded: 8, psTransitioning: 9, psReady: 10, psReconnecting: 11, psLast: 12 };
  const OS = { osUndefined: 0, osPlaylistChanging: 1, osPlaylistLocating: 2, osPlaylistConnecting: 3, osPlaylistLoading: 4, osPlaylistOpening: 5, osPlaylistOpenNoMedia: 6, osPlaylistChanged: 7, osMediaChanging: 8, osMediaLocating: 9, osMediaConnecting: 10, osMediaLoading: 11, osMediaOpening: 12, osMediaOpen: 13, osBeginCodecAcquisition: 14, osEndCodecAcquisition: 15, osBeginLicenseAcquisition: 16, osEndLicenseAcquisition: 17, osBeginIndividualization: 18, osEndIndividualization: 19, osMediaWaiting: 20, osOpeningUnknownURL: 21 };
  const playState = () => (S.playing ? 3 : S.title ? 2 : 1);

  const media = ci({
    get name() { return S.title || ''; },
    get duration() { return S.duration || 0; },
    get durationString() { return S.duration ? fmt(S.duration) : ''; },
    get sourceURL() { return S.title; },
    imageSourceWidth: 0, imageSourceHeight: 0, attributeCount: 0, markerCount: 0,
    getItemInfo(k) {
      k = String(k || '').toLowerCase();
      if (['author', 'artist', 'wm/albumartist', 'displayartist'].includes(k)) return S.artist || '';
      if (['title', 'name'].includes(k)) return S.title || '';
      if (['album', 'wm/albumtitle', 'albumid'].includes(k)) return S.album || '';
      if (k === 'duration') return String(S.duration || 0);
      return '';
    },
    getAttributeName() { return ''; }, getAttributeCountByType() { return 0; }, getItemInfoByAtom() { return ''; },
    isIdentical() { return false; }, setItemInfo() {}, isReadOnlyItem() { return true; },
  });

  const settings = ci({
    get volume() { return Math.round(S.volume || 0); },
    set volume(v) { S.volume = Math.max(0, Math.min(100, Number(v) || 0)); P.cmd('volume', S.volume); },
    get mute() { return !!S.muted; },
    set mute(v) { v = v === true || v === 'true'; if (v !== !!S.muted) { S.muted = v; P.cmd('mute'); } },
    balance: 0, rate: 1, playCount: 1, autoStart: true, enableErrorDialogs: false, baseURL: '', defaultFrame: '', invokeURLs: true,
    getMode(m) { m = String(m).toLowerCase(); if (m === 'shuffle') return !!S.shuffle; if (m === 'loop') return S.repeat !== 'NONE'; return false; },
    setMode(m, v) {
      m = String(m).toLowerCase(); v = v === true || v === 'true';
      if (m === 'shuffle' && v !== !!S.shuffle) { S.shuffle = v; P.cmd('shuffle'); }
      if (m === 'loop' && v !== (S.repeat !== 'NONE')) P.cmd('repeat');
    },
    isAvailable() { return true; },
  });

  const controls = ci({
    play() { if (!S.playing) { S.playing = true; P.cmd('toggle'); } },
    pause() { if (S.playing) { S.playing = false; P.cmd('toggle'); } },
    stop() { if (S.playing) { S.playing = false; P.cmd('toggle'); } P.cmd('seek', 0); },
    next() { P.cmd('next'); }, previous() { P.cmd('prev'); },
    fastForward() { P.cmd('seek', Math.min(S.duration, S.time + 10)); },
    fastReverse() { P.cmd('seek', Math.max(0, S.time - 10)); },
    step() {}, playItem() {},
    get currentPosition() { return S.time || 0; },
    set currentPosition(v) { S.time = Number(v) || 0; P.cmd('seek', S.time); },
    get currentPositionString() { return S.title ? fmt(S.time) : ''; },
    get currentItem() { return media; },
    isAvailable(n) {
      n = String(n).toLowerCase();
      if (n === 'play') return !S.playing; if (n === 'pause' || n === 'stop') return S.playing;
      return true;
    },
  });

  const player = ci({
    get playState() { return playState(); },
    get openState() { return S.title ? 13 : 0; },
    get URL() { return S.title || ''; }, set URL(v) {},
    get currentMedia() { return media; },
    get status() { return S.playing ? 'Tocando' : S.title ? 'Pausado' : 'Pronto'; },
    get controls() { return controls; }, get settings() { return settings; },
    network: ci({ downloadProgress: 100, bufferingProgress: 100, bandWidth: 0, bitRate: 0 }),
    currentPlaylist: ci({ get count() { return S.title ? 1 : 0; }, item() { return media; }, name: '', getItemInfo() { return ''; } }),
    playlistCollection: ci({ getAll() { return ci({ count: 0, item() { return null; } }); } }),
    mediaCollection: ci({}), cdromCollection: ci({ count: 0 }), closedCaption: ci({}), dvd: ci({}),
    enabled: true, fullScreen: false, uiMode: 'full', versionInfo: '7.0', isOnline: true, isRemote: false,
    launchURL(u) { P.openURL(String(u || '')); },
    close() {}, newMedia() { return media; }, newPlaylist() { return ci({ count: 0 }); },
  });

  const mediacenter = ci({ effectType: '', effectPreset: 0, videoStretchToFit: true, videoZoom: 100, settingsVisible: false, playlistVisible: false, mediaInfoVisible: false, shuffle: false });

  // ======================================================================
  // Visualizador (som real do PC, via loopback)
  // ======================================================================
  const audio = { analyser: null, freq: null, wave: null };
  (async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      stream.getVideoTracks().forEach((t) => t.stop());
      const tr = stream.getAudioTracks(); if (!tr.length) return;
      const ac = new AudioContext();
      const an = ac.createAnalyser(); an.fftSize = 512; an.smoothingTimeConstant = 0.75;
      ac.createMediaStreamSource(new MediaStream(tr)).connect(an);
      audio.analyser = an; audio.freq = new Uint8Array(an.frequencyBinCount); audio.wave = new Uint8Array(an.fftSize);
    } catch {}
  })();
  const PRESETS = [
    { type: 'Barras e ondas', name: 'Barras' },
    { type: 'Barras e ondas', name: 'Onda' },
    { type: 'Ambiência', name: 'Anéis' },
    { type: 'Ambiência', name: 'Faíscas' },
  ];

  // ======================================================================
  // Elementos
  // ======================================================================
  const byId = {};           // id -> WEl
  const all = [];            // ordem do documento
  const bindings = [];       // { el, prop, expr, mode }
  const jsAttrs = [];        // { el, prop, expr }
  const NUM = new Set(['left', 'top', 'width', 'height', 'zindex', 'min', 'max', 'value', 'bordersize', 'alphablend', 'fontsize', 'currentpreset', 'minwidth', 'minheight', 'maxwidth', 'maxheight']);
  const BOOL = new Set(['visible', 'enabled', 'down', 'sticky', 'tiled', 'scrolling', 'titlebar', 'resizable', 'windowless', 'slide', 'enable', 'columnsvisible', 'dropdownvisible', 'playlistitemsvisible']);
  const NOOP_METHODS = ['setcolumnresizemode', 'setcolumnwidth', 'getcolumnwidth', 'setfocus', 'refresh', 'settooltip', 'getitemrect', 'setcolumncaption', 'sort', 'deleteselected', 'stop', 'reset', 'invoke', 'show', 'hide'];
  const TYPED = {
    playbutton: 'play', pausebutton: 'pause', stopbutton: 'stop', prevbutton: 'prev', nextbutton: 'next', mutebutton: 'mute', ffwdbutton: 'ffwd', rewbutton: 'rew', ffwbutton: 'ffwd',
    playelement: 'play', pauseelement: 'pause', stopelement: 'stop', prevelement: 'prev', nextelement: 'next', muteelement: 'mute', ffwdelement: 'ffwd', rewelement: 'rew', ffwelement: 'ffwd',
  };
  const TYPED_TIPS = { play: 'Tocar', pause: 'Pausar', stop: 'Parar', prev: 'Anterior', next: 'Próxima', mute: 'Mudo', ffwd: 'Avançar', rew: 'Voltar' };
  const toBool = (v) => v === true || v === 1 || String(v).toLowerCase() === 'true' || v === '1';

  var started = false;
  let renderQueued = new Set();
  const queueRender = (el) => { renderQueued.add(el); if (renderQueued.size === 1) queueMicrotask(flushRender); };
  function flushRender() { const list = [...renderQueued]; renderQueued = new Set(); list.forEach((e) => e.render()); }

  class WEl {
    constructor(tag, attrs, parent) {
      this.tag = tag; this.parent = parent; this.children = []; this.p = {}; this.handlers = {}; this.change = {};
      this.kind = TYPED[tag] || null;
      this.isElement = /element$/.test(tag);
      this.state = { hover: false, pressed: false };
      if (!this.isElement && !['equalizersettings', 'player', 'mediacenter', 'theme'].includes(tag)) {
        this.node = document.createElement('div');
        this.node.className = 'w w-' + tag;
        this.node.__w = this;
        (parent && parent.node ? parent.node : stage).appendChild(this.node);
      }
      // padrões
      Object.assign(this.p, { visible: true, enabled: true, zindex: 0, alphablend: 255 });
      if (tag === 'slider' || tag === 'customslider' || tag === 'progressbar') Object.assign(this.p, { min: 0, max: 100, value: 0, bordersize: 0, direction: 'horizontal', slide: true });
      if (tag === 'text') Object.assign(this.p, { value: '', fontsize: 8, fonttype: 'Tahoma', foregroundcolor: '#000000', backgroundcolor: 'none', justification: 'left' });
      if (tag === 'effects') Object.assign(this.p, { currentpreset: 0, currenteffecttype: PRESETS[0].type });
      if (this.kind) {
        this.p.uptooltip = TYPED_TIPS[this.kind];
        if (['play', 'pause', 'stop'].includes(this.kind)) bindings.push({ el: this, prop: 'enabled', expr: `player.controls.${this.kind}`, mode: 'enabled' });
        if (this.kind === 'mute') { this.p.sticky = true; bindings.push({ el: this, prop: 'down', expr: 'player.settings.mute', mode: 'prop' }); }
      }
      if (tag === 'equalizersettings') for (let i = 1; i <= 10; i++) this.p['gainlevel' + i] = 0;

      for (const [k0, v0] of Object.entries(attrs)) this.attr(k0, v0);
      if (this.p.id) byId[this.p.id] = this;
      all.push(this);
      this.proxy = this.makeProxy();
    }

    attr(k, v) {
      k = k.toLowerCase();
      const s = String(v);
      if (k.endsWith('_onchange')) { this.change[k.slice(0, -9)] = s; return; }
      if (/^on/.test(k)) { this.handlers[k] = s; return; }
      const m = s.match(/^\s*(jscript|wmpprop|wmpenabled|wmpdisabled)\s*:(.*)$/is);
      if (m) {
        const kind = m[1].toLowerCase(), expr = m[2].trim().replace(/;\s*$/, '');
        if (kind === 'jscript') jsAttrs.push({ el: this, prop: k, expr });
        else bindings.push({ el: this, prop: k, expr, mode: kind === 'wmpprop' ? 'prop' : kind === 'wmpenabled' ? 'enabled' : 'disabled' });
        return;
      }
      this.p[k] = this.coerce(k, v);
    }
    coerce(k, v) {
      if (k === 'value' && !['slider', 'customslider', 'progressbar'].includes(this.tag)) return v == null ? '' : v;
      if (NUM.has(k)) { const n = parseFloat(v); return isNaN(n) ? v : n; }
      if (BOOL.has(k)) return toBool(v);
      return v;
    }

    // ---------- propriedades lidas pelos scripts ----------
    natural() {
      const t = this.tag;
      let k = null;
      if (t === 'button' || this.kind) k = keyed(this.p.image, this.p.transparencycolor);
      else if (t === 'buttongroup' || t === 'customslider') k = keyed(this.p.image);
      else if (this.p.backgroundimage) k = keyed(this.p.backgroundimage);
      if (k) return [k.w, k.h];
      if (t === 'slider' && this.p.thumbimage) { const th = keyed(this.p.thumbimage); if (th) return [th.w, th.h]; }
      if (t === 'text') { const r = this.textBox(); return [r.w, r.h]; }
      return [0, 0];
    }
    get w() { return typeof this.p.width === 'number' ? this.p.width : this.natural()[0]; }
    get h() { return typeof this.p.height === 'number' ? this.p.height : this.natural()[1]; }

    get(k) {
      switch (k) {
        case 'width': return this.tag === 'view' && this.p.width == null ? this.natural()[0] : this.w;
        case 'height': return this.h;
        case 'left': case 'top': return Number(this.p[k]) || 0;
        case 'textwidth': return this.textBox().w;
        case 'textheight': return this.textBox().h;
        case 'currentpresettitle': return (PRESETS[this.p.currentpreset % PRESETS.length] || PRESETS[0]).name;
        case 'currenteffecttitle': return this.p.currenteffecttype;
        case 'presetcount': return PRESETS.length;
        case 'currenteffect': return this.p.currenteffecttype;
        case 'tooltip': return this.p.tooltip ?? '';
        case 'uptooltip': return this.p.uptooltip ?? '';
        case 'downtooltip': return this.p.downtooltip ?? '';
        case 'value': return this.p.value ?? (this.tag === 'text' ? '' : 0);
        case 'id': return this.p.id;
        case 'backgroundimage': case 'image': return this.p[k] ?? '';
        default: return this.p[k];
      }
    }
    set(k, v, fromBinding) {
      if (k === 'tooltip' || k === 'uptooltip' || k === 'downtooltip') v = v == null ? '' : String(v);
      else v = this.coerce(k, v);
      if (k === 'value' && (this.tag === 'slider' || this.tag === 'customslider' || this.tag === 'progressbar')) v = Number(v) || 0;
      const old = this.p[k];
      if (old === v) return;
      this.p[k] = v;
      if (this.tag === 'view' && (k === 'width' || k === 'height') && started) resizeView();
      if (this.isElement && this.parent) queueRender(this.parent); else queueRender(this);
      if (!fromBinding && this.change[k]) runHandler(this.change[k], this);
      if (k === 'currentpreset' || k === 'currenteffecttype') this.vizMode = null;
    }
    knows(k) {
      return k in this.p || ['value', 'visible', 'enabled', 'down', 'left', 'top', 'width', 'height', 'tooltip', 'uptooltip', 'downtooltip', 'image', 'hoverimage', 'downimage', 'backgroundimage', 'alphablend', 'zindex', 'textwidth', 'id', 'min', 'max'].includes(k);
    }

    // ---------- métodos ----------
    methods() {
      const me = this;
      const m = {
        moveto(x, y, ms) { me.animate({ left: Number(x), top: Number(y) }, Number(ms) || 0, 'onendmove'); },
        slideto(x, y, ms) { me.animate({ left: Number(x), top: Number(y) }, Number(ms) || 0, 'onendmove'); },
        alphablendto(a, ms) { me.animate({ alphablend: Number(a) }, Number(ms) || 0, 'onendalphablend'); },
        resizeto(w, h, ms) { me.animate({ width: Number(w), height: Number(h) }, Number(ms) || 0, 'onendresize'); },
        next() { me.set('currentpreset', (me.p.currentpreset + 1) % PRESETS.length); me.p.currenteffecttype = PRESETS[me.p.currentpreset].type; },
        previous() { me.set('currentpreset', (me.p.currentpreset + PRESETS.length - 1) % PRESETS.length); me.p.currenteffecttype = PRESETS[me.p.currentpreset].type; },
        nextpreset() { m.next(); }, previouspreset() { m.previous(); }, nexteffect() { m.next(); }, previouseffect() { m.previous(); },
        reset() { if (me.tag === 'equalizersettings') for (let i = 1; i <= 10; i++) me.set('gainlevel' + i, 0); },
        minimize() { P.win('minimize'); }, close() { P.win('close'); }, maximize() {}, restore() {},
        returntomediacenter() { P.win('skins'); },
        click() { me.activate(); },
      };
      for (const n of NOOP_METHODS) if (!m[n]) m[n] = () => {};
      return m;
    }
    makeProxy() {
      const me = this, meth = this.methods();
      return new Proxy(this, {
        get(t, k) {
          if (typeof k !== 'string') return undefined;
          if (k === '__w') return me;
          const l = k.toLowerCase();
          if (l in meth) return meth[l];
          return me.get(l);
        },
        set(t, k, v) { me.set(String(k).toLowerCase(), v); return true; },
        has(t, k) { return typeof k === 'string' && (k.toLowerCase() in meth || me.knows(k.toLowerCase())); },
      });
    }

    animate(target, ms, endEvent) {
      cancelAnimationFrame(this.anim);
      const from = {}; for (const k in target) from[k] = Number(this.get(k)) || 0;
      if (this.tag !== 'view' && this.node) this.p.visible = this.p.visible; // mantém
      const t0 = performance.now();
      const step = (now) => {
        const t = ms > 0 ? Math.min(1, (now - t0) / ms) : 1;
        for (const k in target) this.p[k] = Math.round(from[k] + (target[k] - from[k]) * t);
        queueRender(this);
        if (t < 1) this.anim = requestAnimationFrame(step);
        else { this.anim = null; if (this.handlers[endEvent]) runHandler(this.handlers[endEvent], this); }
      };
      this.anim = requestAnimationFrame(step);
    }

    // ---------- texto ----------
    font() {
      const st = String(this.p.fontstyle || '').toLowerCase();
      const pt = Number(this.p.fontsize) || 8;
      return `${st.includes('italic') ? 'italic ' : ''}${st.includes('bold') ? 'bold ' : ''}${(pt * 96) / 72}px "${this.p.fonttype || this.p.fontface || 'Tahoma'}", Tahoma, sans-serif`;
    }
    textBox() {
      const cx = (WEl.mctx ||= document.createElement('canvas').getContext('2d'));
      cx.font = this.font();
      const w = Math.ceil(cx.measureText(String(this.p.value ?? '')).width) + 2;
      const h = Math.ceil(((Number(this.p.fontsize) || 8) * 96) / 72 * 1.25);
      return { w, h };
    }

    // ---------- estado visual ----------
    effEnabled() { return this.p.enabled !== false; }
    stateImage() {
      const p = this.p;
      if (!this.effEnabled() && p.disabledimage) return p.disabledimage;
      const down = this.state.pressed || p.down;
      if (down && this.state.hover && p.hoverdownimage) return p.hoverdownimage;
      if (down && p.downimage) return p.downimage;
      if (this.state.hover && p.hoverimage && this.effEnabled()) return p.hoverimage;
      return p.image;
    }

    // ---------- desenho ----------
    render() {
      const n = this.node, p = this.p;
      if (!n) return;
      n.style.left = (Number(p.left) || 0) + 'px';
      n.style.top = (Number(p.top) || 0) + 'px';
      n.style.zIndex = Number(p.zindex) || 0;
      n.style.display = p.visible === false ? 'none' : '';
      n.style.opacity = Math.max(0, Math.min(1, (Number(p.alphablend) ?? 255) / 255));
      const W = this.w, H = this.h;
      if (this.tag !== 'text' || typeof p.width === 'number') n.style.width = W + 'px';
      if (this.tag !== 'text' || typeof p.height === 'number') n.style.height = H + 'px';
      const r = this['render_' + this.tag] || (this.kind ? this.render_button : this.render_subview);
      r.call(this, W, H);
    }

    render_subview(W, H) {
      const p = this.p, n = this.node;
      n.classList.toggle('sized', typeof p.height === 'number' && typeof p.width === 'number' && this.tag === 'subview');
      n.style.backgroundColor = cssColor(p.backgroundcolor);
      const k = p.backgroundimage ? keyed(p.backgroundimage, p.transparencycolor, p.clippingcolor) : null;
      this.bg = k;
      n.style.backgroundImage = k ? `url(${k.url})` : 'none';
      n.style.backgroundRepeat = p.tiled ? 'repeat' : 'no-repeat';
      // clippingColor/clippingImage recortam o formato: tudo dentro (inclusive filhos) é cortado junto
      const clipSrc = p.clippingimage || (p.clippingcolor && p.backgroundimage);
      if (clipSrc) {
        const ck = p.clippingimage ? keyed(p.clippingimage, p.clippingcolor || '#FF00FF') : keyed(p.backgroundimage, p.clippingcolor);
        if (ck) {
          this.clip = ck;
          n.style.webkitMaskImage = `url(${ck.url})`;
          n.style.webkitMaskRepeat = 'no-repeat';
          n.style.webkitMaskSize = `${ck.w}px ${ck.h}px`;
        }
      }
    }
    render_view(W, H) { this.render_subview(W, H); }

    render_button() {
      const p = this.p, n = this.node;
      const k = keyed(this.stateImage(), p.transparencycolor) || keyed(p.image, p.transparencycolor);
      this.cur = k;
      n.style.backgroundImage = k ? `url(${k.url})` : 'none';
      n.style.backgroundRepeat = 'no-repeat';
      n.style.backgroundColor = cssColor(p.backgroundcolor);
      n.style.cursor = this.effEnabled() ? 'pointer' : 'default';
    }

    render_buttongroup(W, H) {
      const p = this.p;
      const base = keyed(p.image, p.transparencycolor);
      if (!base) return;
      const map = keyed(p.mappingimage);
      if (!this.cv) {
        this.cv = document.createElement('canvas'); this.node.appendChild(this.cv);
        this.cv.width = base.w; this.cv.height = base.h;
        this.cx = this.cv.getContext('2d', { willReadFrequently: true });
        // máscara: qual elemento é dono de cada pixel
        this.owner = new Int16Array(base.w * base.h).fill(-1);
        if (map) {
          const d = map.data.data;
          this.children.forEach((c, idx) => {
            const col = parseColor(c.p.mappingcolor); if (!col) return;
            for (let y = 0; y < Math.min(base.h, map.h); y++) for (let x = 0; x < Math.min(base.w, map.w); x++) {
              const i = (y * map.w + x) * 4;
              if (near(d, i, col, 3)) this.owner[y * base.w + x] = idx;
            }
          });
        }
      }
      const out = this.cx.createImageData(base.w, base.h);
      const o = out.data, b = base.data.data;
      o.set(b);
      const layers = this.children.map((c) => {
        if (c.p.visible === false) return 'hide';
        const nm = c.stateImageInGroup(p);
        return nm && nm !== p.image ? keyed(nm, p.transparencycolor) : null;
      });
      for (let i = 0; i < this.owner.length; i++) {
        const idx = this.owner[i];
        // fora dos botões mapeados o grupo é transparente (o fundo da skin aparece por trás)
        if (idx < 0) { if (map) o[i * 4 + 3] = 0; continue; }
        const L = layers[idx];
        if (!L) continue;
        const j = i * 4;
        if (L === 'hide') { o[j + 3] = 0; continue; }
        if (L.w !== base.w) { const x = i % base.w, y = (i / base.w) | 0; if (x >= L.w || y >= L.h) continue; const s = (y * L.w + x) * 4; o[j] = L.data.data[s]; o[j + 1] = L.data.data[s + 1]; o[j + 2] = L.data.data[s + 2]; o[j + 3] = L.data.data[s + 3]; continue; }
        o[j] = L.data.data[j]; o[j + 1] = L.data.data[j + 1]; o[j + 2] = L.data.data[j + 2]; o[j + 3] = L.data.data[j + 3];
      }
      this.cx.putImageData(out, 0, 0);
      this.composite = out;
    }

    stateImageInGroup(gp) {
      const p = this.p;
      if (!this.effEnabled()) return gp.disabledimage || gp.image;
      const down = this.state.pressed || p.down;
      if (down && this.state.hover && gp.hoverdownimage) return gp.hoverdownimage;
      if (down) return gp.downimage || gp.image;
      if (this.state.hover) return gp.hoverimage || gp.image;
      return gp.image;
    }

    render_slider(W, H) {
      const p = this.p, n = this.node;
      const vertical = String(p.direction).toLowerCase() === 'vertical';
      if (!this.parts) {
        this.parts = { fg: document.createElement('div'), th: document.createElement('div') };
        this.parts.fg.className = 'w-part'; this.parts.th.className = 'w-part';
        n.append(this.parts.fg, this.parts.th);
      }
      const bg = p.backgroundimage ? keyed(p.backgroundimage, p.transparencycolor) : null;
      this.bg = bg;
      n.style.backgroundImage = bg ? `url(${bg.url})` : 'none';
      n.style.backgroundRepeat = p.tiled ? 'repeat' : 'no-repeat';
      n.style.backgroundColor = cssColor(p.backgroundcolor);
      const min = Number(p.min) || 0, max = Number(p.max) || 0;
      const v = this.dragValue ?? Number(p.value) ?? 0;
      const t = max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))) : 0;
      const bs = Number(p.bordersize) || 0;
      const len = (vertical ? H : W) - 2 * bs;
      const pos = bs + t * Math.max(0, len); // centro do thumb (eixo principal)
      this.posOf = (e) => {
        const r = n.getBoundingClientRect();
        const along = vertical ? (r.bottom - e.clientY) : (e.clientX - r.left);
        return min + Math.max(0, Math.min(1, (along - bs) / Math.max(1, len))) * (max - min);
      };
      const fg = p.foregroundimage ? keyed(p.foregroundimage, p.transparencycolor) : null;
      const F = this.parts.fg.style;
      if (fg) {
        F.display = ''; F.backgroundImage = `url(${fg.url})`; F.backgroundRepeat = p.tiled ? 'repeat' : 'no-repeat';
        if (vertical) { F.left = '0'; F.width = W + 'px'; F.top = (H - pos) + 'px'; F.height = pos + 'px'; F.backgroundPosition = `0 ${-(H - pos)}px`; }
        else { F.left = '0'; F.top = '0'; F.height = H + 'px'; F.width = pos + 'px'; F.backgroundPosition = '0 0'; }
      } else F.display = 'none';
      const st = this.state.pressed ? (p.thumbdownimage || p.thumbimage) : this.state.hover ? (p.thumbhoverimage || p.thumbimage) : p.thumbimage;
      const th = st ? keyed(st, p.transparencycolor) : null;
      const T = this.parts.th.style;
      if (th) {
        T.display = ''; T.backgroundImage = `url(${th.url})`; T.width = th.w + 'px'; T.height = th.h + 'px';
        if (vertical) { T.left = Math.round((W - th.w) / 2) + 'px'; T.top = Math.round(H - pos - th.h / 2) + 'px'; }
        else { T.top = Math.round((H - th.h) / 2) + 'px'; T.left = Math.round(pos - th.w / 2) + 'px'; }
      } else T.display = 'none';
      this.thumbK = th;
    }
    render_progressbar(W, H) { this.render_slider(W, H); }

    render_customslider(W, H) {
      const p = this.p, n = this.node;
      const strip = keyed(p.image, p.transparencycolor);
      const pm = keyed(p.positionimage);
      if (!strip) return;
      const fw = pm ? pm.w : strip.w, fh = pm ? pm.h : strip.h;
      const horizontalStrip = strip.w > fw * 1.5 && strip.h < fh * 1.5;
      const frames = Math.max(1, horizontalStrip ? Math.round(strip.w / fw) : Math.round(strip.h / fh));
      const min = Number(p.min) || 0, max = Number(p.max) || 0;
      const v = this.dragValue ?? Number(p.value) ?? 0;
      const t = max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))) : 0;
      const f = Math.round(t * (frames - 1));
      n.style.width = fw + 'px'; n.style.height = fh + 'px';
      n.style.backgroundImage = `url(${strip.url})`;
      n.style.backgroundRepeat = 'no-repeat';
      n.style.backgroundPosition = horizontalStrip ? `${-f * fw}px 0` : `0 ${-f * fh}px`;
      this.frame = { strip, fw, fh, f, horizontalStrip };
      this.posOf = (e) => {
        if (!pm) return v;
        const r = n.getBoundingClientRect();
        const x = Math.floor(e.clientX - r.left), y = Math.floor(e.clientY - r.top);
        if (x < 0 || y < 0 || x >= pm.w || y >= pm.h) return null;
        const i = (y * pm.w + x) * 4, d = pm.data.data;
        if (d[i + 3] === 0) return null;
        return min + (d[i] / 255) * (max - min);
      };
    }
    get w_custom() { return 0; }

    render_text(W, H) {
      const p = this.p, n = this.node;
      if (!this.span) { this.span = document.createElement('span'); n.appendChild(this.span); }
      this.span.textContent = String(p.value ?? '');
      n.style.font = this.font();
      n.style.color = cssColor(p.foregroundcolor);
      n.style.backgroundColor = cssColor(p.backgroundcolor);
      n.style.textDecoration = String(p.fontstyle || '').toLowerCase().includes('underline') ? 'underline' : 'none';
      n.style.textAlign = String(p.justification || 'left').toLowerCase();
      n.style.lineHeight = this.textBox().h + 'px';
      n.style.whiteSpace = 'nowrap';
      n.style.overflow = 'hidden';
      n.style.cursor = this.handlers.onclick ? 'pointer' : '';
      if (typeof p.width !== 'number') n.style.width = this.textBox().w + 'px';
      if (typeof p.height !== 'number') n.style.height = this.textBox().h + 'px';
      const scroll = p.scrolling && this.textBox().w > W;
      this.span.className = scroll ? 'marquee' : '';
      if (scroll) this.span.style.animationDuration = Math.max(4, this.textBox().w / 30) + 's';
    }

    render_effects(W, H) {
      if (!this.cv) { this.cv = document.createElement('canvas'); this.node.appendChild(this.cv); effects.push(this); }
      this.node.style.backgroundColor = cssColor(this.p.backgroundcolor || '#000000');
      this.cv.width = W; this.cv.height = H;
    }

    render_video() { this.node.style.backgroundColor = 'transparent'; } // sem vídeo: a área fica livre

    render_playlist(W, H) {
      const p = this.p, n = this.node;
      n.style.backgroundColor = cssColor(p.backgroundcolor || '#000000');
      n.style.color = cssColor(p.foregroundcolor || '#ffffff');
      n.style.font = '11px Tahoma, sans-serif';
      n.style.overflow = 'hidden';
      n.innerHTML = '';
      const row = document.createElement('div');
      row.className = 'pl-row';
      row.style.background = cssColor(p.itemplayingbackgroundcolor || '#335');
      row.style.color = cssColor(p.itemplayingcolor || '#fff');
      row.textContent = S.title ? `${S.artist ? S.artist + ' - ' : ''}${S.title}` : 'Nada tocando';
      const dur = document.createElement('span'); dur.textContent = S.duration ? fmt(S.duration) : ''; row.appendChild(dur);
      n.appendChild(row);
      const hint = document.createElement('div'); hint.className = 'pl-hint';
      hint.textContent = S.source ? 'Tocando de ' + S.source.replace(/\.exe$/i, '') : '';
      n.appendChild(hint);
    }

    // ---------- teste de clique (pixel opaco?) ----------
    opaqueAt(x, y) {
      const t = this.tag, p = this.p;
      if (t === 'view' || t === 'subview' || (!this.kind && !this.isElement && !['button', 'buttongroup', 'slider', 'customslider', 'progressbar', 'text', 'effects', 'video', 'playlist'].includes(t))) {
        if (parseColor(p.backgroundcolor)) return true;
        return alphaAt(this.bg, x, y, p.tiled) > 8;
      }
      if (t === 'button' || this.kind) return alphaAt(this.cur, x, y) > 8 || (!this.cur && parseColor(p.backgroundcolor));
      if (t === 'buttongroup') {
        if (!this.composite) return false;
        const W = this.composite.width;
        if (x < 0 || y < 0 || x >= W || y >= this.composite.height) return false;
        const i = Math.floor(y) * W + Math.floor(x);
        return this.owner[i] >= 0 || this.composite.data[i * 4 + 3] > 8;
      }
      if (t === 'slider' || t === 'progressbar') return alphaAt(this.bg, x, y, p.tiled) > 8 || !!parseColor(p.backgroundcolor) || !this.bg;
      if (t === 'customslider') {
        const fr = this.frame; if (!fr) return false;
        const sx = fr.horizontalStrip ? x + fr.f * fr.fw : x, sy = fr.horizontalStrip ? y : y + fr.f * fr.fh;
        return alphaAt(fr.strip, sx, sy) > 8;
      }
      if (t === 'text') return !!this.handlers.onclick || !!parseColor(p.backgroundcolor);
      if (t === 'video') return false;
      return true;
    }
    interactive() {
      const t = this.tag;
      if (!this.effEnabled()) return false;
      return t === 'button' || !!this.kind || t === 'slider' || t === 'customslider' || (t === 'text' && !!this.handlers.onclick) || (t === 'effects') || !!this.handlers.onclick;
    }
    tipText() {
      const p = this.p;
      if (p.down && p.downtooltip) return p.downtooltip;
      return p.uptooltip || p.tooltip || '';
    }

    // clique / ação
    activate() {
      if (!this.effEnabled()) return;
      if (this.p.sticky) this.set('down', !this.p.down);
      const k = this.kind;
      if (k === 'play') { if (!S.playing) { S.playing = true; P.cmd('toggle'); } }
      else if (k === 'pause') { if (S.playing) { S.playing = false; P.cmd('toggle'); } }
      else if (k === 'stop') controls.stop();
      else if (k === 'prev') P.cmd('prev');
      else if (k === 'next') P.cmd('next');
      else if (k === 'mute') P.cmd('mute');
      else if (k === 'ffwd') controls.fastForward();
      else if (k === 'rew') controls.fastReverse();
      if (this.handlers.onclick) runHandler(this.handlers.onclick, this);
      tick(true);
    }
  }

  // ======================================================================
  // Leitura do .wms
  // ======================================================================
  const wmsName = Object.keys(files).find((k) => k.endsWith('.wms'));
  if (!wmsName) { stage.textContent = 'Arquivo .wms não encontrado.'; return; }
  let xml = files[wmsName].data;
  xml = xml.replace(/<\?xml[^>]*>/i, '').replace(/<!--[\s\S]*?-->/g, '');
  xml = xml.replace(/<([A-Za-z][\w:]*)((?:[^>"']|"[^"]*"|'[^']*')*?)\/>/g, '<$1$2></$1>'); // autofechamento → par
  const doc = new DOMParser().parseFromString('<root>' + xml + '</root>', 'text/html');
  const themeNode = doc.querySelector('theme') || doc.body;
  const viewNodes = [...themeNode.children].filter((c) => c.tagName.toLowerCase() === 'view');
  let viewNode = viewNodes[0];
  if (!viewNode) { stage.textContent = 'A skin não tem <view>.'; return; }
  const themeEl = { p: { id: themeNode.getAttribute && themeNode.getAttribute('id') } };

  const attrsOf = (node) => { const o = {}; for (const a of node.attributes) o[a.name.toLowerCase()] = a.value; return o; };
  const playerHooks = [];
  function build(node, parent) {
    const tag = node.tagName.toLowerCase();
    if (tag === 'player' || tag === 'mediacenter' || tag === 'theme') { playerHooks.push({ tag, attrs: attrsOf(node) }); return; }
    const el = new WEl(tag, attrsOf(node), parent);
    if (parent) parent.children.push(el);
    for (const c of node.children) build(c, el);
    return el;
  }
  const root = build(viewNode, null);
  root.node.classList.add('w-root');

  // ======================================================================
  // Scripts (JScript do WMP rodando como JavaScript)
  // ======================================================================
  const scriptNames = String(root.p.scriptfile || '').split(';').map((s) => s.trim()).filter((s) => s && !/^res:/i.test(s));
  let code = scriptNames.map((n) => (fileFor(n) || {}).data || '').join('\n;\n');
  code = code.replace(/function\s+(\w+)\s*::\s*(\w+)\s*\(/g, 'function __evt_$1_$2(');

  const GLOBALS = Object.assign({}, PS, OS, { player, mediacenter, theme: null, view: null, wmpTrue: true, wmpFalse: false });
  const themeObj = ci({
    get currentViewID() { return viewNode.getAttribute('id') || ''; },
    get id() { return themeEl.p.id || ''; },
    loadPreference(n) { try { const v = localStorage.getItem(`wmz:${skinId}:${n}`); return v == null ? '--' : v; } catch { return '--'; } },
    savePreference(n, v) { try { localStorage.setItem(`wmz:${skinId}:${n}`, String(v)); } catch {} },
    openView(id) { const v = viewNodes.find((x) => (x.getAttribute('id') || '') === id); if (v && v !== viewNode) { try { sessionStorage.setItem('wmz:view', id); } catch {} location.reload(); } },
    closeView() {}, openViewRelative(id) { themeObj.openView(id); },
    openDialog() { return ''; }, playSound() {}, showErrorDialog() {}, logString() {},
  });
  GLOBALS.theme = themeObj;
  GLOBALS.view = root.proxy;

  const lookup = (k) => {
    if (k in byId) return byId[k].proxy;
    if (k in GLOBALS) return GLOBALS[k];
    const l = k.toLowerCase();
    const id = Object.keys(byId).find((x) => x.toLowerCase() === l);
    if (id) return byId[id].proxy;
    const g = Object.keys(GLOBALS).find((x) => x.toLowerCase() === l);
    return g ? GLOBALS[g] : undefined;
  };
  const known = (k) => typeof k === 'string' && lookup(k) !== undefined;
  const scope = new Proxy({}, {
    has(t, k) { return k !== '__c' && k !== '__el' && known(k); },
    get(t, k) { if (k === Symbol.unscopables) return undefined; return lookup(k); },
    set() { return false; },
  });

  let RT = null;
  try {
    RT = new Function('__scope', `with (__scope) {\n${code}\n;\nreturn {\n  ev: function (__c, __el) { if (__el) { with (__el) { return eval(__c); } } return eval(__c); },\n  call: function (__n, __a) { try { var __f = eval(__n); return typeof __f === 'function' ? __f.apply(null, __a || []) : undefined; } catch (e) { return undefined; } }\n}; }`)(scope);
  } catch (e) {
    console.warn('script da skin não compilou:', e);
    RT = new Function('__scope', 'with (__scope) { return { ev: function (__c, __el) { if (__el) { with (__el) { return eval(__c); } } return eval(__c); }, call: function () {} }; }')(scope);
  }
  const evalExpr = (expr, el) => { try { return RT.ev(expr, el ? el.proxy : undefined); } catch (e) { return undefined; } };
  function runHandler(src, el) {
    const c = String(src).replace(/jscript\s*:/gi, '');
    try { RT.ev(c, el ? el.proxy : undefined); } catch (e) { console.warn('[skin]', e.message, '←', c); }
  }

  // expressões jscript: (posições relativas etc.)
  function applyJsAttrs() { for (const a of jsAttrs) { const v = evalExpr(a.expr, a.el); if (v !== undefined) a.el.set(a.prop, v, true); } }
  applyJsAttrs();
  // ganchos de <player>/<mediacenter> (ex.: PlayState_onchange)
  const hooks = { playstate: [], openstate: [], url: [], currentmedia: [], videozoom: [] };
  for (const h of playerHooks) for (const [k, v] of Object.entries(h.attrs)) {
    const m = k.match(/^(\w+)_onchange$/); if (m && hooks[m[1]]) hooks[m[1]].push(v);
  }

  // ======================================================================
  // Ligações wmpprop / wmpenabled
  // ======================================================================
  function enabledOf(expr) {
    const m = String(expr).toLowerCase().match(/controls\.(\w+)/);
    if (m) return controls.isAvailable(m[1]);
    const v = evalExpr(expr); return v !== undefined ? !!v : true;
  }
  function applyBindings() {
    for (const b of bindings) {
      if (b.el.dragging && b.prop === 'value') continue;
      let v;
      if (b.mode === 'prop') v = evalExpr(b.expr);
      else { const e = enabledOf(b.expr); v = b.mode === 'enabled' ? e : !e; }
      if (v === undefined) continue;
      b.el.set(b.prop, v, true);
    }
  }

  // ======================================================================
  // Tamanho da janela
  // ======================================================================
  function viewSize() {
    let w = typeof root.p.width === 'number' ? root.p.width : 0, h = typeof root.p.height === 'number' ? root.p.height : 0;
    if (!w || !h) {
      const k = root.p.backgroundimage ? keyed(root.p.backgroundimage) : null;
      if (k) { w ||= k.w; h ||= k.h; }
      for (const c of root.children) { w = Math.max(w, (Number(c.p.left) || 0) + c.w); h = Math.max(h, (Number(c.p.top) || 0) + c.h); }
    }
    return [Math.max(40, Math.round(w)), Math.max(30, Math.round(h))];
  }
  let resizing = false;
  function resizeView() {
    if (resizing) return;
    resizing = true;
    try { resizeViewInner(); } finally { resizing = false; }
  }
  function resizeViewInner() {
    const [w, h] = viewSize();
    stage.style.width = w + 'px'; stage.style.height = h + 'px';
    stage.style.top = TB + 'px';
    titlebar.style.width = w + 'px';
    P.resize(w, h + TB);
    applyJsAttrs();
    if (root.orig) { align(root); applyJsAttrs(); }
  }

  // ---------- alinhamento: quando a janela muda de tamanho, os elementos acompanham ----------
  function snapshot() { for (const e of all) if (e.node) e.orig = { left: Number(e.p.left) || 0, top: Number(e.p.top) || 0, w: e.w, h: e.h }; }
  function align(el) {
    for (const c of el.children) {
      if (c.node && c.orig && el.orig) {
        const dw = el.w - el.orig.w, dh = el.h - el.orig.h;
        const ha = String(c.p.horizontalalignment || '').toLowerCase(), va = String(c.p.verticalalignment || '').toLowerCase();
        if (ha === 'right') c.p.left = c.orig.left + dw;
        else if (ha === 'center') c.p.left = Math.round((el.w - c.w) / 2);
        else if (ha === 'stretch') c.p.width = Math.max(0, c.orig.w + dw);
        if (va === 'bottom') c.p.top = c.orig.top + dh;
        else if (va === 'center') c.p.top = Math.round((el.h - c.h) / 2);
        else if (va === 'stretch') c.p.height = Math.max(0, c.orig.h + dh);
        queueRender(c);
      }
      align(c);
    }
  }

  // ---------- barra de título clássica (skins com titleBar ligado, como a Classic) ----------
  const titlebar = document.getElementById('titlebar');
  const TB = root.p.titlebar === false ? 0 : 22;
  if (TB) {
    titlebar.hidden = false;
    titlebar.querySelector('.tb-title').textContent = root.p.title || 'Windows Media Player';
    titlebar.querySelector('.tb-min').onclick = () => P.win('minimize');
    titlebar.querySelector('.tb-close').onclick = () => P.win('close');
  }
  const hitAt = (x, y) => (y < TB ? { el: { tb: true, state: {}, interactive: () => false, isElement: false, tipText: () => '', handlers: {}, effEnabled: () => true } } : hitTest(x, y - TB));

  // ======================================================================
  // Mouse: hover, clique, arrastar, janela com formato
  // ======================================================================
  function paintOrder(el) { return [...el.children].sort((a, b) => (Number(a.p.zindex) || 0) - (Number(b.p.zindex) || 0)); }
  function hitTest(x, y, el = root, ox = 0, oy = 0) {
    if (!el.node || el.p.visible === false) return null;
    const lx = x - ox - (el === root ? 0 : Number(el.p.left) || 0), ly = y - oy - (el === root ? 0 : Number(el.p.top) || 0);
    const kids = paintOrder(el);
    for (let i = kids.length - 1; i >= 0; i--) {
      const c = kids[i];
      if (!c.node || c.p.visible === false) continue;
      const cx0 = Number(c.p.left) || 0, cy0 = Number(c.p.top) || 0;
      if (c.clip && alphaAt(c.clip, lx - cx0, ly - cy0) <= 8) continue; // área recortada da skin
      if (c.children.length && !['buttongroup'].includes(c.tag)) {
        const r = hitTest(lx, ly, c, 0, 0); if (r) return r;
      } else {
        const W = c.tag === 'customslider' && c.frame ? c.frame.fw : c.w, H = c.tag === 'customslider' && c.frame ? c.frame.fh : c.h;
        if (lx >= cx0 && ly >= cy0 && lx < cx0 + W && ly < cy0 + H && c.opaqueAt(lx - cx0, ly - cy0)) {
          if (c.tag === 'buttongroup') {
            const i2 = Math.floor(ly - cy0) * c.composite.width + Math.floor(lx - cx0);
            const idx = c.owner[i2];
            return { el: c, sub: idx >= 0 ? c.children[idx] : null };
          }
          return { el: c };
        }
      }
    }
    if (el.w && lx >= 0 && ly >= 0 && lx < el.w && ly < el.h && el.opaqueAt(lx, ly)) return { el };
    return null;
  }

  let hovered = null, ignoring = false, drag = null, tipTimer = null;
  const target = (h) => (h ? h.sub || h.el : null);
  function setHover(h) {
    const t = target(h);
    if (t === hovered) return;
    if (hovered && !hovered.tb) { hovered.state.hover = false; queueRender(hovered.isElement ? hovered.parent : hovered); if (hovered.handlers.onmouseout) runHandler(hovered.handlers.onmouseout, hovered); }
    hovered = t;
    tip.classList.remove('show'); clearTimeout(tipTimer);
    if (t && !t.tb) {
      t.state.hover = true; queueRender(t.isElement ? t.parent : t);
      if (t.handlers.onmouseover) runHandler(t.handlers.onmouseover, t);
      const txt = t.tipText();
      if (txt) tipTimer = setTimeout(() => { tip.textContent = txt; tip.classList.add('show'); }, 650);
    }
    stage.style.cursor = t && (t.interactive() || (t.isElement && t.effEnabled())) ? 'pointer' : 'default';
  }

  window.addEventListener('mousemove', (e) => {
    tip.style.left = Math.min(e.clientX + 12, innerWidth - 160) + 'px'; tip.style.top = (e.clientY + 18) + 'px';
    if (drag) return;
    const h = hitAt(e.clientX, e.clientY);
    const solid = !!h;
    if (solid === ignoring) { ignoring = !solid; P.win('ignoreMouse', ignoring); }
    setHover(h);
  });
  window.addEventListener('mouseleave', () => { if (!drag) { setHover(null); if (!ignoring) { ignoring = true; P.win('ignoreMouse', true); } } });

  window.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest && e.target.closest('#titlebar button')) return;
    tip.classList.remove('show'); clearTimeout(tipTimer);
    const h = hitAt(e.clientX, e.clientY);
    const t = target(h);
    document.body.setPointerCapture(e.pointerId);
    if (t && (t.tag === 'slider' || t.tag === 'customslider') && t.effEnabled()) {
      t.state.pressed = true; t.dragging = true;
      const upd = (ev) => { const v = t.posOf ? t.posOf(ev) : null; if (v == null) return; t.dragValue = v; t.set('value', v); };
      upd(e);
      drag = { kind: 'slider', t, upd };
      return;
    }
    if (t && (t.interactive() || t.isElement)) {
      t.state.pressed = true; queueRender(t.isElement ? t.parent : t);
      if (t.handlers.onmousedown) runHandler(t.handlers.onmousedown, t);
      drag = { kind: 'press', t };
      return;
    }
    // área sólida comum: arrasta a janela
    drag = { kind: 'window', x: e.screenX - window.screenX, y: e.screenY - window.screenY };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (drag.kind === 'slider') drag.upd(e);
    else if (drag.kind === 'window') P.win('move', { x: e.screenX - drag.x, y: e.screenY - drag.y });
    else if (drag.kind === 'press') {
      const over = target(hitAt(e.clientX, e.clientY)) === drag.t;
      if (over !== drag.t.state.hover) { drag.t.state.hover = over; queueRender(drag.t.isElement ? drag.t.parent : drag.t); }
    }
  });
  window.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.kind === 'slider') {
      const t = d.t; t.state.pressed = false; t.dragging = false;
      if (t.handlers.ondragend) runHandler(t.handlers.ondragend, t);
      setTimeout(() => { t.dragValue = null; queueRender(t); }, 600);
      queueRender(t);
    } else if (d.kind === 'press') {
      const t = d.t; t.state.pressed = false; queueRender(t.isElement ? t.parent : t);
      if (target(hitAt(e.clientX, e.clientY)) === t) t.activate();
    }
  });
  window.addEventListener('contextmenu', (e) => { e.preventDefault(); P.win('menu'); });
  window.addEventListener('wheel', (e) => { settings.volume = S.volume - Math.sign(e.deltaY) * 4; }, { passive: true });

  // ======================================================================
  // Visualizadores
  // ======================================================================
  const effects = [];
  const sparks = [];
  function drawEffects(ms) {
    const t = ms / 1000;
    let bands = null, wave = null;
    if (audio.analyser) { audio.analyser.getByteFrequencyData(audio.freq); audio.analyser.getByteTimeDomainData(audio.wave); bands = audio.freq; wave = audio.wave; }
    for (const ef of effects) {
      if (ef.p.visible === false || !ef.cv) continue;
      let hidden = false; for (let p = ef.parent; p; p = p.parent) if (p.p.visible === false) hidden = true;
      if (hidden) continue;
      const cx = ef.cv.getContext('2d'), W = ef.cv.width, H = ef.cv.height;
      cx.fillStyle = 'rgba(0,0,0,0.35)'; cx.fillRect(0, 0, W, H);
      const N = Math.max(6, Math.min(32, Math.floor(W / 5)));
      const band = (i) => {
        if (bands) { const a = Math.floor(Math.pow(i / N, 2) * bands.length * 0.7), b = Math.max(a + 1, Math.floor(Math.pow((i + 1) / N, 2) * bands.length * 0.7)); let s = 0; for (let k = a; k < b; k++) s += bands[k]; return s / (b - a) / 255; }
        return S.playing ? Math.max(0, 0.45 + 0.35 * Math.sin(t * 3 + i * 0.8) * Math.sin(t * 1.7 + i * 0.3)) : 0.02;
      };
      const mode = ef.p.currentpreset % PRESETS.length;
      if (mode === 0) {
        const bw = W / N;
        for (let i = 0; i < N; i++) {
          const v = band(i), h = Math.max(1, v * H);
          const g = cx.createLinearGradient(0, H, 0, H - h); g.addColorStop(0, '#0a3'); g.addColorStop(1, v > 0.8 ? '#ff3' : '#6f6');
          cx.fillStyle = g; cx.fillRect(i * bw + 1, H - h, Math.max(1, bw - 2), h);
        }
      } else if (mode === 1) {
        cx.strokeStyle = '#7cf'; cx.lineWidth = 1.5; cx.beginPath();
        for (let i = 0; i <= 64; i++) {
          const v = wave ? (wave[Math.floor((i / 64) * (wave.length - 1))] - 128) / 128 : (S.playing ? Math.sin(i * 0.4 + t * 8) * 0.4 : 0);
          const x = (i / 64) * W, y = H / 2 + v * H * 0.45; i ? cx.lineTo(x, y) : cx.moveTo(x, y);
        }
        cx.stroke();
      } else if (mode === 2) {
        const bass = (band(0) + band(1) + band(2)) / 3;
        for (let r = 0; r < 4; r++) {
          cx.beginPath(); cx.strokeStyle = `hsl(${(t * 40 + r * 50) % 360},90%,60%)`;
          cx.arc(W / 2, H / 2, (Math.min(W, H) * (0.12 + r * 0.1)) * (1 + bass * 0.6), 0, Math.PI * 2); cx.stroke();
        }
      } else {
        const bass = (band(0) + band(1)) / 2;
        if (Math.random() < 0.2 + bass) sparks.push({ ef, x: W / 2, y: H / 2, vx: (Math.random() - 0.5) * 4 * (1 + bass * 3), vy: (Math.random() - 0.5) * 4 * (1 + bass * 3), life: 1, hue: (t * 60) % 360 });
        for (const s of sparks) if (s.ef === ef) { s.x += s.vx; s.y += s.vy; s.life -= 0.02; cx.fillStyle = `hsla(${s.hue},100%,65%,${Math.max(0, s.life)})`; cx.fillRect(s.x, s.y, 2, 2); }
      }
    }
    for (let i = sparks.length - 1; i >= 0; i--) if (sparks[i].life <= 0) sparks.splice(i, 1);
    requestAnimationFrame(drawEffects);
  }
  requestAnimationFrame(drawEffects);

  // ======================================================================
  // Ciclo: estado do Windows → skin
  // ======================================================================
  let prev = { playState: null, title: null };
  function fire(list, name, args) {
    list.forEach((c) => runHandler(c));
    if (name) RT.call(name, args);
  }
  function tick(force) {
    applyBindings();
    const ps = playState();
    if (S.title !== prev.title) {
      prev.title = S.title;
      fire(hooks.openstate, '__evt_player_OpenStateChange', [S.title ? 13 : 0]);
      fire(hooks.url, '__evt_player_MediaChange', [media]);
      fire(hooks.currentmedia, '__evt_player_CurrentItemChange', [media]);
      all.filter((e) => e.tag === 'playlist').forEach(queueRender);
    }
    if (ps !== prev.playState) { prev.playState = ps; fire(hooks.playstate, '__evt_player_PlayStateChange', [ps]); }
  }
  P.onState((st) => {
    S = Object.assign(S, st);
    tick();
  });

  // ======================================================================
  // Início
  // ======================================================================
  started = true;
  all.forEach((e) => e.render());
  resizeView();
  all.forEach((e) => e.render());
  snapshot();
  if (root.handlers.onload) runHandler(root.handlers.onload, root);
  all.filter((e) => e !== root && e.handlers.onload).forEach((e) => runHandler(e.handlers.onload, e));
  applyBindings();
  P.win('ignoreMouse', false);
  document.body.classList.add('ready');
  window.__wmz = { all, byId, root, keyed, images, files }; // inspeção
})();
