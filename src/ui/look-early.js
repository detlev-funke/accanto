// Hell oder dunkel und die Farbe des Symbols, bevor die Seite zum ersten Mal gezeichnet wird: deshalb ein gewöhnliches Skript im Kopf von index.html, kein Modul. Den Rest machen look.js und symbol.js.
globalThis.accantoLook = mode => {
  const root = document.documentElement, papers = { light: '#f5f3f7', dark: '#161118' }, own = Object.hasOwn(papers, mode);
  if (own) root.dataset.look = mode; else delete root.dataset.look;
  for (const meta of document.querySelectorAll('meta[name=theme-color]')) meta.content = papers[own ? mode : meta.media.includes('dark') ? 'dark' : 'light'];
};
globalThis.accantoSymbol = id => {
  const plain = !/^[a-z]+$/.test(id ?? '') || id === 'pflaume', dir = plain ? 'icons/' : `icons/${id}/`;
  if (plain) delete document.documentElement.dataset.symbol; else document.documentElement.dataset.symbol = id;
  // Was der Browser beim Installieren und im Tab zeigt
  for (const [rel, file] of [['icon', `${dir}icon.svg`], ['apple-touch-icon', `${dir}icon-180.png`], ['manifest', plain ? 'manifest.webmanifest' : `${dir}manifest.webmanifest`]]) {
    const link = document.querySelector(`link[rel=${rel}]`);
    if (link && link.getAttribute('href') !== file) link.setAttribute('href', file);
  }
};
try { globalThis.accantoLook(localStorage.getItem('accanto-ansicht')); globalThis.accantoSymbol(localStorage.getItem('accanto-symbol')); } catch { /* privater Modus: wie das Gerät */ }
