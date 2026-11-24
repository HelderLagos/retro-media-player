(() => {
  const $ = (s) => document.querySelector(s);
  let installed = [], current = '', catalog = [];
  const norm = (s) => String(s || '').toLowerCase();

  function card({ name, preview, isCurrent, action, label, busyLabel }) {
    const el = document.createElement('div');
    el.className = 'card' + (isCurrent ? ' current' : '');
    const thumb = document.createElement('div'); thumb.className = 'thumb';
    if (preview) { const im = document.createElement('img'); im.loading = 'lazy'; im.alt = ''; im.src = preview; im.onerror = () => { im.remove(); thumb.innerHTML = '<span class="none">sem prévia</span>'; }; thumb.appendChild(im); }
    else thumb.innerHTML = '<span class="none">sem prévia</span>';
    const meta = document.createElement('div'); meta.className = 'meta';
    const nm = document.createElement('div'); nm.className = 'name'; nm.textContent = name;
    const row = document.createElement('div'); row.className = 'row';
    if (isCurrent) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = 'Em uso'; row.appendChild(b); }
    else {
      const btn = document.createElement('button'); btn.className = 'use'; btn.textContent = label;
      btn.onclick = async () => {
        btn.disabled = true; btn.textContent = busyLabel || label;
        const r = await action();
        if (r && r.ok === false) { btn.disabled = false; btn.textContent = label; alert('Não deu: ' + r.error); }
      };
      row.appendChild(btn);
    }
    meta.append(nm, row);
    el.append(thumb, meta);
    return el;
  }

  const previewFor = (fileName) => (catalog.find((c) => norm(c.fileName) === norm(fileName)) || {}).preview || '';

  function render() {
    const q = norm($('#q').value);
    const inst = $('#installed'); inst.innerHTML = '';
    installed.filter((s) => !q || norm(s.name).includes(q)).forEach((s) => inst.appendChild(card({
      name: s.name + (s.builtin ? ' (original do app)' : ''),
      preview: s.builtin ? 'aurora.png' : previewFor(s.fileName),
      isCurrent: s.id === current,
      label: 'Usar', action: () => window.skins.apply(s.id),
    })));
    const have = new Set(installed.map((s) => norm(s.fileName)));
    const cat = $('#catalog'); cat.innerHTML = '';
    catalog.filter((c) => !q || norm(c.name).includes(q)).forEach((c) => {
      const inst = installed.find((s) => norm(s.fileName) === norm(c.fileName));
      cat.appendChild(card({
        name: c.name, preview: c.preview, isCurrent: inst && inst.id === current,
        label: inst ? 'Usar' : 'Instalar e usar', busyLabel: inst ? 'Aplicando…' : 'Baixando…',
        action: () => (inst ? window.skins.apply(inst.id) : window.skins.install(c.url, c.fileName)),
      }));
    });
  }

  async function refresh() {
    const r = await window.skins.list();
    installed = r.list; current = r.current;
    render();
  }

  $('#q').addEventListener('input', render);
  $('#folder').addEventListener('click', () => window.skins.folder());
  window.skins.onChanged(() => refresh());

  (async () => {
    await refresh();
    const c = await window.skins.catalog();
    if (c && c.error) { $('#status').innerHTML = '<span class="err">Não consegui carregar o acervo agora (' + c.error + '). As skins instaladas continuam funcionando.</span>'; return; }
    catalog = c || [];
    $('#status').textContent = catalog.length + ' skins no acervo';
    render();
  })();
})();
