// Hell oder dunkel, bevor die Seite zum ersten Mal gezeichnet wird: deshalb ein gewöhnliches Skript im Kopf von index.html, kein Modul. Den Rest macht look.js.
globalThis.accantoLook = mode => {
  const root = document.documentElement, papers = { light: '#f5f3f7', dark: '#161118' }, own = Object.hasOwn(papers, mode);
  if (own) root.dataset.look = mode; else delete root.dataset.look;
  for (const meta of document.querySelectorAll('meta[name=theme-color]')) meta.content = papers[own ? mode : meta.media.includes('dark') ? 'dark' : 'light'];
};
try { globalThis.accantoLook(localStorage.getItem('accanto-ansicht')); } catch { /* privater Modus: wie das Gerät */ }
