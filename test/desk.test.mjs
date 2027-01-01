import test from 'node:test';
import assert from 'node:assert/strict';

const sent = [], heard = [], host = { postMessage: x => sent.push(x), addEventListener: (_, fn) => heard.push(fn) }, tell = data => heard.forEach(fn => fn({ data }));
globalThis.chrome = { webview: host }; globalThis.document = Object.assign(new EventTarget(), { documentElement: { classList: { toggle() {} } } });
const load = async version => { globalThis.accantoDesk = version && { os: 'windows', version }; heard.length = sent.length = 0; return import(`../src/platform/desk.js?${version}`); };

test('Only inside the Windows app, and it knows when that app is too old', async () => {
  assert.equal((await load('')).desk, null);
  for (const [version, old] of [['0.1.9.999', true], ['0.2.0.256', true], ['0.2.0.257', false], ['1.0.0.1', false], ['0.10.0.1', false]]) assert.equal((await load(version)).desk.old, old, version);
});
test('Calls get their answer, events arrive, a refusal is an error', async () => {
  const { desk } = await load('0.2.0.231'), seen = []; desk.on('visible', e => seen.push(e.on)); const up = desk.ready(); assert.equal(sent[0].method, 'ready');
  tell({ t: 'result', id: sent[0].id, ok: true, value: { visible: false, shown: true, settings: { stay: true } } }); await up; assert.deepEqual([desk.visible, desk.settings.stay, seen], [false, true, [false]]);
  assert.equal(document.hidden, false, 'next to another window'); tell({ t: 'visible', on: false, shown: false }); assert.equal(document.visibilityState, 'hidden'); tell({ t: 'visible', on: true, shown: true }); assert.ok(desk.visible && !document.hidden); desk.notify('a', 'Ben', 'Hallo', 'chat/1', true); assert.deepEqual(sent.at(-1).args, { tag: 'a', title: 'Ben', text: 'Hallo', path: 'chat/1', silent: true });
  let changed = 0; document.addEventListener('desk', () => changed++); tell({ t: 'settings', settings: { stay: true, autostart: true } }); assert.ok(changed === 1 && desk.settings.autostart, 'switched next to the clock');
  const no = desk.badge(1); tell({ t: 'result', id: sent.at(-1).id, ok: false, error: 'x' }); await assert.rejects(no, /x/);
});
test('Shortcuts from key presses', async () => {
  const { keysOf } = await load('0.2.0.232'), press = (code, key, mods = '') => keysOf({ code, key, ctrlKey: mods.includes('c'), altKey: mods.includes('a'), shiftKey: mods.includes('s'), metaKey: mods.includes('w') });
  assert.equal(press('KeyA', 'a', 'ca'), 'Ctrl+Alt+A'); assert.equal(press('KeyY', 'z', 'c'), 'Ctrl+Z', 'what is printed on the key'); assert.equal(press('KeyQ', '@', 'ca'), 'Ctrl+Alt+Q'); assert.equal(press('F9', 'F9', 'sw'), 'Shift+Win+F9'); assert.equal(press('Space', ' ', 'c'), 'Ctrl+Space'); assert.equal(press('Digit1', '!', 'cs'), 'Ctrl+Shift+1');
  assert.equal(press('ControlLeft', 'Control', 'c'), ''); for (const x of [['KeyA', 'a', ''], ['KeyA', 'A', 's'], ['Enter', 'Enter', 'c'], ['Quote', 'ä', 'ca']]) assert.equal(press(...x), null);
});
