// Light or dark and the colour of the icon, before the page is painted for the first time: hence an ordinary script in the head of index.html, not a module. look.js and symbol.js do the rest.
globalThis.accantoLook = mode => {
  const root = document.documentElement, papers = { light: '#f5f3f7', dark: '#161118' }, own = Object.hasOwn(papers, mode);
  if (own) root.dataset.look = mode; else delete root.dataset.look;
  for (const meta of document.querySelectorAll('meta[name=theme-color]')) meta.content = papers[own ? mode : meta.media.includes('dark') ? 'dark' : 'light'];
};
globalThis.accantoSymbol = id => {
  const plain = !/^[a-z]+$/.test(id ?? '') || id === 'pflaume', dir = plain ? 'icons/' : `icons/${id}/`;
  if (plain) delete document.documentElement.dataset.symbol; else document.documentElement.dataset.symbol = id;
  // What the browser shows when installing and in the tab
  for (const [rel, file] of [['icon', `${dir}icon.svg`], ['apple-touch-icon', `${dir}icon-180.png`], ['manifest', plain ? 'manifest.webmanifest' : `${dir}manifest.webmanifest`]]) {
    const link = document.querySelector(`link[rel=${rel}]`);
    if (link && link.getAttribute('href') !== file) link.setAttribute('href', file);
  }
};
try { globalThis.accantoLook(localStorage.getItem('accanto-ansicht')); globalThis.accantoSymbol(localStorage.getItem('accanto-symbol')); } catch { /* private mode: same as the device */ }
