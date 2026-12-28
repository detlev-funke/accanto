import { scale } from './scale.js';

onmessage = async ({ data: { blob, want } }) => {
  try { postMessage({ blob: await scale(blob, want) }); } catch (e) { postMessage({ error: e?.message || 'Bild' }); }
};
