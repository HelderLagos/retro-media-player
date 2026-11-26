# Retro Media Player

Player desktop com skins interativas no espírito dos anos 2000. Ele controla o que estiver tocando no PC
(Spotify, YouTube Music no seu navegador, Edge, etc.) pela central de mídia do Windows. Não precisa de login no player.

## Baixar (jeito fácil)
Vá em **[Releases](https://github.com/HelderLagos/retro-media-player/releases/latest)** e baixe um dos dois:
- `Retro-Media-Player-Setup-1.0.0.exe`: instala e cria atalho na área de trabalho.
- `Retro-Media-Player-Portatil-1.0.0.exe`: abre direto, sem instalar.

Precisa de Windows 10/11. O app ainda não tem assinatura digital, então o Windows pode mostrar
"O Windows protegeu o computador". Clique em **Mais informações → Executar assim mesmo**.

## Instalar pelo código
Precisa de Windows 10/11 e [Node.js](https://nodejs.org). Baixe o projeto (botão verde **Code → Download ZIP**, ou pelo git) e instale:

```
git clone https://github.com/HelderLagos/retro-media-player.git
cd retro-media-player
npm install
```

## Abrir
Clique duas vezes em `Abrir Media Player.cmd` (ou `npm start`). Para gerar o `.exe`: `npm run dist`. Depois dê play no Spotify ou no YouTube Music.

## Como usar
- **Disco da capa** ou **botão redondo**: tocar/pausar (Espaço também). A capa gira enquanto toca.
- **Anterior / próxima**, **aleatório** e **repetir** controlam o app que está tocando.
- **Barra de tempo**: clique ou arraste para avançar na música.
- **Botão giratório**: volume do PC (arraste para cima/baixo ou use a rodinha; clique duplo = mudo).
- **Tela**: clique para trocar o visualizador (barras, onda, aurora). Ele reage ao som real do PC.
- **Alça cromada à direita**: abre a gaveta com a busca e a escolha do app (Automático, Spotify, Chrome...).
- **Biblioteca**: abre o Spotify ou o YouTube Music no navegador, conforme o que está tocando.
- **◆**: deixa o player sempre visível por cima das outras janelas.
- Arraste o player pelo corpo azul.

## Como funciona
- `src/media-bridge.ps1`: lê e controla a central de mídia do Windows e o volume do PC.
- `src/main.js`: janela da skin e ligação com a ponte.
- `src/renderer/engine.js`: motor de skins (botões e telas por data-atributos; veja o topo do arquivo).

## Trocar de skin
- **Clique direito** em qualquer skin → *Trocar skin…* ou *Skins instaladas*. Na Aurora também tem o botão **✦** no topo.
- A janela **Trocar skin** mostra as instaladas e o acervo de skins clássicas do Windows Media Player
  (Internet Archive, via wmpskinsarchive.neocities.org). **Instalar e usar** baixa e aplica na hora.
- Skins `.wmz` baixadas de outros sites (WMP Goodies, Trash World News…) também funcionam:
  coloque o arquivo na pasta que abre em **Abrir pasta**.

## Skins clássicas (.wmz)
`src/wmz/wmz-engine.js` interpreta o formato original (`.wms` + imagens + JScript): subviews com recorte por cor,
botões e grupos de botões por mapa de cores, sliders, customSlider, textos com letreiro, visualizador, gavetas animadas
(`moveTo`), alinhamento quando a janela muda de tamanho e barra de título clássica. Vídeo, equalizador de verdade e a fila
não existem aqui (a música vem da central de mídia do Windows), então essas áreas aparecem só como decoração.
Testadas: Headspace, Goo, Roundlet, Gold, Classic, Toothy, Circle, Miniplayer.

## Skins próprias
Cada skin própria é uma pasta em `src/skins/<nome>` com `index.html` + `skin.css` (veja a Aurora).
Para desenhar no navegador, abra o `index.html` direto: o `dev-stub.js` simula uma música tocando.

## Créditos
- As skins clássicas `.wmz` são obras dos autores originais (Microsoft, The Skins Factory e criadores independentes).
  Elas não vêm neste repositório: o app baixa do acervo preservado pelo
  [Internet Archive](https://archive.org/details/windowsmediaplayerskinscollection),
  catalogado em [wmpskinsarchive.neocities.org](https://wmpskinsarchive.neocities.org/).
- Projeto independente de fã, sem ligação com a Microsoft. "Windows Media Player" é marca da Microsoft.

## Licença
O código deste repositório é MIT (veja `LICENSE`). A licença não cobre as skins `.wmz` de terceiros.
