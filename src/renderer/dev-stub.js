// Só para desenhar skins no navegador comum: simula o player quando não está dentro do app.
if (!window.player) {
  const s = {
    ready: true, signedIn: true, title: 'Faixa de exemplo com um título bem comprido para testar o letreiro',
    artist: 'Artista de Exemplo', album: 'Álbum', art: '', source: 'Spotify.exe', shuffle: true, playing: true, time: 42, duration: 215,
    volume: 70, muted: false, liked: false, repeat: 'NONE',
  };
  const fns = { state: [], queue: [] };
  window.player = {
    cmd(name, arg) {
      if (name === 'toggle') s.playing = !s.playing;
      if (name === 'like') s.liked = !s.liked;
      if (name === 'seek') s.time = arg;
      if (name === 'volume') s.volume = arg;
      if (name === 'repeat') s.repeat = { NONE: 'ALL', ALL: 'ONE', ONE: 'NONE' }[s.repeat];
      return Promise.resolve();
    },
    win() {},
    onState(f) { fns.state.push(f); },
    onQueue(f) { fns.queue.push(f); },
    onSources(f) { setTimeout(() => f({ list: [{ id: 'Spotify.exe', playing: true }, { id: 'Chrome', playing: false }], chosen: '' }), 300); },
  };
  setInterval(() => { if (s.playing) s.time = (s.time + 0.25) % s.duration; fns.state.forEach((f) => f({ ...s })); }, 250);
  setTimeout(() => fns.queue.forEach((f) => f([
    { title: 'Primeira música', artist: 'Artista A', length: '3:12', current: false },
    { title: 'Faixa de exemplo', artist: 'Artista de Exemplo', length: '3:35', current: true },
    { title: 'Próxima da fila', artist: 'Artista B', length: '4:01', current: false },
  ])), 300);
}
