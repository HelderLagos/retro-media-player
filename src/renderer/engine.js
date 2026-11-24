// Motor de skins: qualquer skin só precisa marcar os elementos com data-atributos.
//   data-action="toggle|next|prev|like|shuffle|repeat|mute|library|close|minimize|drawer|pin|viz"
//   data-bind="title|artist|album|time|duration|remaining"   <img data-bind="art">
//   data-slider="seek|volume"  (trilho; o filho .fill e .thumb são opcionais)
//   data-knob="volume"         (botão giratório: arraste para cima/baixo ou use a rodinha)
//   data-queue                 (lista da fila)    <form data-search>   <canvas data-viz>
//   .shape                     (áreas "sólidas" da skin: clicar e arrastar move a janela)
// Classes no <body>: is-playing, is-liked, is-muted, no-track, signed-out, drawer-open, pinned, repeat-ONE/ALL
(() => {
  const P = window.player;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const body = document.body;
  const fmt = (s) => {
    s = Math.max(0, Math.floor(s || 0));
    const m = Math.floor(s / 60), r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  };

  let state = { time: 0, duration: 0, volume: 100, playing: false };
  let seeking = null;      // valor provisório enquanto arrasta
  let volDragging = null;

  // ---------- janela com formato: o que é transparente deixa o clique passar ----------
  let ignoring = false;
  const solidAt = (x, y) => {
    const el = document.elementFromPoint(x, y);
    return el && el !== body && el !== document.documentElement && !el.closest('.hit-none');
  };
  window.addEventListener('mousemove', (e) => {
    if (dragging) return;
    const solid = solidAt(e.clientX, e.clientY);
    if (solid === ignoring) { ignoring = !solid; P.win('ignoreMouse', ignoring); }
  });
  window.addEventListener('mouseleave', () => { if (!ignoring && !dragging) { ignoring = true; P.win('ignoreMouse', true); } });

  // ---------- arrastar a janela pelas áreas sólidas ----------
  let dragging = null;
  window.addEventListener('pointerdown', (e) => {
    const shape = e.target.closest('.shape');
    if (!shape || e.target.closest('[data-action],[data-slider],[data-knob],input,button,li,canvas')) return;
    dragging = { x: e.screenX - window.screenX, y: e.screenY - window.screenY, id: e.pointerId };
    shape.setPointerCapture(e.pointerId);
    body.classList.add('is-dragging');
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    P.win('move', { x: e.screenX - dragging.x, y: e.screenY - dragging.y });
  });
  const endDrag = () => { if (dragging) { dragging = null; body.classList.remove('is-dragging'); } };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  // ---------- botões ----------
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-action]');
    if (!a) return;
    const act = a.dataset.action;
    a.classList.remove('pressed'); void a.offsetWidth; a.classList.add('pressed');
    switch (act) {
      case 'close': case 'minimize': case 'library': case 'login': case 'skins': case 'menu': P.win(act); break;
      case 'pin': body.classList.toggle('pinned'); P.win('pin', body.classList.contains('pinned')); break;
      case 'drawer': body.classList.toggle('drawer-open'); break;
      case 'viz': viz.next(); break;
      default: P.cmd(act); if (act === 'toggle') body.classList.toggle('is-playing');
    }
  });

  // ---------- sliders ----------
  const sliderValue = (el, e) => {
    const r = el.getBoundingClientRect();
    const vertical = el.dataset.orient === 'vertical';
    const t = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    return Math.max(0, Math.min(1, t));
  };
  const paintSlider = (el, t) => {
    const vertical = el.dataset.orient === 'vertical';
    el.style.setProperty('--t', t);
    const fill = $('.fill', el), thumb = $('.thumb', el);
    if (fill) fill.style[vertical ? 'height' : 'width'] = `${t * 100}%`;
    if (thumb) thumb.style[vertical ? 'bottom' : 'left'] = `${t * 100}%`;
  };
  $$('[data-slider]').forEach((el) => {
    const kind = el.dataset.slider;
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      const set = (ev) => {
        const t = sliderValue(el, ev);
        paintSlider(el, t);
        if (kind === 'seek') seeking = t * (state.duration || 0);
        else { volDragging = t * 100; P.cmd('volume', volDragging); }
      };
      set(e);
      const move = (ev) => set(ev);
      const up = () => {
        el.removeEventListener('pointermove', move);
        if (kind === 'seek' && seeking != null) { P.cmd('seek', seeking); setTimeout(() => (seeking = null), 400); }
        if (kind === 'volume') setTimeout(() => (volDragging = null), 400);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up, { once: true });
    });
  });

  // ---------- botão giratório de volume ----------
  $$('[data-knob]').forEach((el) => {
    const apply = (v) => {
      v = Math.max(0, Math.min(100, v));
      volDragging = v; paintKnob(el, v); P.cmd('volume', v);
      clearTimeout(el._t); el._t = setTimeout(() => (volDragging = null), 500);
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      const y0 = e.clientY, v0 = volDragging ?? state.volume;
      const move = (ev) => apply(v0 + (y0 - ev.clientY) * 0.8);
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', () => el.removeEventListener('pointermove', move), { once: true });
    });
    el.addEventListener('wheel', (e) => { e.preventDefault(); apply((volDragging ?? state.volume) - Math.sign(e.deltaY) * 5); }, { passive: false });
    el.addEventListener('dblclick', () => P.cmd('mute'));
  });
  function paintKnob(el, v) {
    el.style.setProperty('--angle', `${-135 + (v / 100) * 270}deg`);
    el.style.setProperty('--t', v / 100);
    const lbl = $('[data-bind="volume"]'); if (lbl) lbl.textContent = Math.round(v);
  }

  // ---------- busca ----------
  $$('form[data-search]').forEach((f) => f.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('input', f).value.trim();
    if (q) P.cmd('search', q);
  }));

  // ---------- estado vindo do YouTube Music ----------
  let lastTitle = null, lastArt = null;
  P.onState((s) => {
    state = s;
    body.classList.toggle('is-playing', s.playing);
    body.classList.toggle('is-liked', s.liked);
    body.classList.toggle('is-muted', s.muted);
    body.classList.toggle('no-track', !s.title);
    body.classList.toggle('signed-out', !s.signedIn);
    body.classList.toggle('browser-closed', !!s.browserClosed);
    body.classList.toggle('logging-in', !!s.loggingIn);
    body.classList.remove('repeat-NONE', 'repeat-ONE', 'repeat-ALL');
    body.classList.add(`repeat-${s.repeat}`);

    const t = seeking ?? s.time;
    $$('[data-bind="time"]').forEach((e) => (e.textContent = fmt(t)));
    $$('[data-bind="duration"]').forEach((e) => (e.textContent = fmt(s.duration)));
    $$('[data-bind="remaining"]').forEach((e) => (e.textContent = '-' + fmt(s.duration - t)));
    $$('[data-slider="seek"]').forEach((e) => paintSlider(e, s.duration ? t / s.duration : 0));
    const vol = volDragging ?? (s.muted ? 0 : s.volume);
    $$('[data-slider="volume"]').forEach((e) => paintSlider(e, vol / 100));
    $$('[data-knob="volume"]').forEach((e) => paintKnob(e, vol));

    body.classList.toggle('is-shuffle', !!s.shuffle);
    if ((s.art || '') !== lastArt) {
      lastArt = s.art || '';
      $$('img[data-bind="art"]').forEach((e) => {
        if (lastArt) { e.src = lastArt; e.classList.add('has-art'); } else { e.removeAttribute('src'); e.classList.remove('has-art'); }
      });
    }
    if (s.title !== lastTitle) {
      lastTitle = s.title;
      $$('[data-bind="title"]').forEach((e) => (e.textContent = s.title || 'Nada tocando'));
      $$('[data-bind="artist"]').forEach((e) => (e.textContent = s.artist || 'Dê play no Spotify ou no YouTube Music'));
      $$('[data-bind="source"]').forEach((e) => (e.textContent = sourceName(s.source)));
      $$('[data-bind="album"]').forEach((e) => (e.textContent = s.album || ''));
      // marquee só quando o texto não cabe
      $$('.marquee').forEach((m) => {
        const inner = m.firstElementChild;
        requestAnimationFrame(() => m.classList.toggle('scroll', inner.scrollWidth > m.clientWidth + 2));
      });
      body.classList.remove('track-change'); void body.offsetWidth; body.classList.add('track-change');
    }
  });

  // ---------- fontes (apps tocando no PC) ----------
  function sourceName(id = '') {
    if (!id) return '';
    if (/spotify/i.test(id)) return 'Spotify';
    if (/chrome/i.test(id)) return 'Chrome';
    if (/msedge|edge/i.test(id)) return 'Edge';
    if (/firefox|308046B0AF4A39CB/i.test(id)) return 'Firefox';
    if (/ZuneMusic|Media/i.test(id)) return 'Media Player';
    if (/opera/i.test(id)) return 'Opera';
    if (/brave/i.test(id)) return 'Brave';
    return id.replace(/\.exe$/i, '').split(/[!_.]/)[0];
  }
  P.onSources && P.onSources(({ list, chosen }) => {
    $$('[data-sources]').forEach((ul) => {
      ul.innerHTML = '';
      const add = (id, label, playing) => {
        const li = document.createElement('li');
        if ((chosen || '') === id) li.className = 'current';
        li.innerHTML = '<span class="q-title"></span><span class="q-artist"></span>';
        li.children[0].textContent = label;
        li.children[1].textContent = id ? (playing ? 'tocando agora' : 'pausado') : 'segue o que estiver tocando';
        li.addEventListener('click', () => { P.cmd('source', id); $$('li', ul).forEach((x) => x.classList.remove('current')); li.classList.add('current'); });
        ul.appendChild(li);
      };
      add('', 'Automático', false);
      list.forEach((s) => add(s.id, sourceName(s.id), s.playing));
    });
  });

  P.onQueue((q) => {
    $$('[data-queue]').forEach((ul) => {
      ul.innerHTML = '';
      if (!q.length) { ul.innerHTML = '<li class="empty">A fila aparece aqui quando uma música começar.</li>'; return; }
      q.forEach((it, i) => {
        const li = document.createElement('li');
        if (it.current) li.className = 'current';
        li.innerHTML = '<span class="q-title"></span><span class="q-artist"></span><span class="q-len"></span>';
        li.children[0].textContent = it.title;
        li.children[1].textContent = it.artist;
        li.children[2].textContent = it.length;
        li.addEventListener('dblclick', () => P.cmd('playQueue', i));
        ul.appendChild(li);
      });
      const cur = $('li.current', ul); if (cur) cur.scrollIntoView({ block: 'nearest' });
    });
  });

  // ---------- visualizador ----------
  const viz = (() => {
    const canvas = $('canvas[data-viz]');
    if (!canvas) return { next() {} };
    const ctx = canvas.getContext('2d');
    const modes = ['barras', 'onda', 'aurora'];
    let mode = 0, analyser = null, freq = null, wave = null, live = false;
    const label = $('[data-bind="viz-mode"]');
    const setLabel = () => { if (label) label.textContent = modes[mode] + (live ? '' : ' · simulado'); };

    // Áudio real: captura o som do PC (loopback). Se o Windows negar, cai no modo simulado.
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        stream.getVideoTracks().forEach((t) => t.stop());
        const tracks = stream.getAudioTracks();
        if (!tracks.length) throw new Error('sem áudio');
        const ac = new AudioContext();
        const src = ac.createMediaStreamSource(new MediaStream(tracks));
        analyser = ac.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.78;
        src.connect(analyser); // não liga na saída: só escuta
        freq = new Uint8Array(analyser.frequencyBinCount);
        wave = new Uint8Array(analyser.fftSize);
        live = true;
      } catch { live = false; }
      setLabel();
    })();
    setLabel();

    const fake = (n, t) => {
      const out = new Float32Array(n);
      const beat = Math.pow(Math.max(0, Math.sin(t * Math.PI * 2 * 2)), 8);
      for (let i = 0; i < n; i++) {
        const f = i / n;
        out[i] = state.playing
          ? Math.max(0, (0.55 - f * 0.45) * (0.6 + 0.4 * Math.sin(t * 3 + i * 0.7)) + beat * (1 - f) * 0.5 + 0.08 * Math.sin(t * 11 + i * 2.3))
          : 0.02;
      }
      return out;
    };

    const peaks = new Float32Array(64);
    function frame(ms) {
      const t = ms / 1000;
      const W = (canvas.width = canvas.clientWidth * devicePixelRatio);
      const H = (canvas.height = canvas.clientHeight * devicePixelRatio);
      ctx.clearRect(0, 0, W, H);
      const N = 40;
      let bands;
      if (live) {
        analyser.getByteFrequencyData(freq);
        bands = new Float32Array(N);
        for (let i = 0; i < N; i++) {
          // escala logarítmica: graves à esquerda
          const a = Math.floor(Math.pow(i / N, 2) * freq.length * 0.7), b = Math.max(a + 1, Math.floor(Math.pow((i + 1) / N, 2) * freq.length * 0.7));
          let s = 0; for (let k = a; k < b; k++) s += freq[k];
          bands[i] = s / (b - a) / 255;
        }
      } else bands = fake(N, t);

      const css = getComputedStyle(body);
      const c1 = css.getPropertyValue('--viz-1').trim() || '#7ff', c2 = css.getPropertyValue('--viz-2').trim() || '#38f';

      if (modes[mode] === 'barras') {
        const bw = W / N;
        const g = ctx.createLinearGradient(0, H, 0, 0); g.addColorStop(0, c2); g.addColorStop(1, c1);
        for (let i = 0; i < N; i++) {
          const h = Math.max(2, bands[i] * H * 0.95);
          ctx.fillStyle = g; ctx.globalAlpha = 0.9;
          ctx.fillRect(i * bw + bw * 0.18, H - h, bw * 0.64, h);
          peaks[i] = Math.max(peaks[i] - H * 0.008, h);
          ctx.globalAlpha = 1; ctx.fillStyle = c1;
          ctx.fillRect(i * bw + bw * 0.18, H - peaks[i] - 3 * devicePixelRatio, bw * 0.64, 2 * devicePixelRatio);
        }
      } else if (modes[mode] === 'onda') {
        ctx.lineWidth = 2 * devicePixelRatio; ctx.strokeStyle = c1; ctx.shadowColor = c1; ctx.shadowBlur = 12;
        ctx.beginPath();
        const pts = 120;
        for (let i = 0; i <= pts; i++) {
          let v;
          if (live) { analyser.getByteTimeDomainData(wave); v = (wave[Math.floor((i / pts) * (wave.length - 1))] - 128) / 128; }
          else v = state.playing ? Math.sin(i * 0.25 + t * 6) * 0.35 * Math.sin(t * 1.3 + i * 0.03) + Math.sin(i * 0.9 + t * 13) * 0.08 : 0;
          const x = (i / pts) * W, y = H / 2 + v * H * 0.42;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke(); ctx.shadowBlur = 0;
      } else {
        // aurora: anéis que respiram com o grave
        const bass = (bands[0] + bands[1] + bands[2] + bands[3]) / 4;
        const cx = W / 2, cy = H / 2;
        for (let r = 0; r < 6; r++) {
          ctx.beginPath();
          for (let a = 0; a <= 64; a++) {
            const ang = (a / 64) * Math.PI * 2;
            const k = bands[(a + r * 5) % N];
            const rad = (H * 0.12 + r * H * 0.07) * (1 + bass * 0.5) + k * H * 0.12 * Math.sin(ang * 3 + t * (1 + r * 0.3));
            const x = cx + Math.cos(ang + t * 0.2 * (r % 2 ? 1 : -1)) * rad * 1.6, y = cy + Math.sin(ang) * rad;
            a ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.strokeStyle = r % 2 ? c1 : c2; ctx.globalAlpha = 0.85 - r * 0.12; ctx.lineWidth = 1.5 * devicePixelRatio;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return { next() { mode = (mode + 1) % modes.length; setLabel(); } };
  })();

  // clique direito: menu com troca de skin
  window.addEventListener('contextmenu', (e) => { e.preventDefault(); P.win('menu'); });

  // ---------- atalhos de teclado (com a skin em foco) ----------
  window.addEventListener('keydown', (e) => {
    if (e.target.matches('input')) return;
    if (e.code === 'Space') { e.preventDefault(); P.cmd('toggle'); }
    if (e.code === 'ArrowRight' && e.ctrlKey) P.cmd('next');
    if (e.code === 'ArrowLeft' && e.ctrlKey) P.cmd('prev');
    if (e.code === 'ArrowUp') P.cmd('volume', Math.min(100, state.volume + 5));
    if (e.code === 'ArrowDown') P.cmd('volume', Math.max(0, state.volume - 5));
    if (e.key.toLowerCase() === 'l' && e.ctrlKey) P.win('library');
  });
})();
