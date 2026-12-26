// Bekanntschaft über Bluetooth: eine Leiste im Chat, bis beide ihre Nostr-Kontakte austauschen (messenger.js, offerSwap).
import { h, icon, toast } from './dom.js';
import { t } from './lang.js';
import { guard } from './parts.js';

export const swapTold = name => t('Du und {name} habt die Nostr-Kontakte ausgetauscht. Ab jetzt schreibt ihr euch auch übers Internet.', { name });

export function createBond(ctx, id, quiet) {
  const { m, platform: { native } } = ctx, el = h('div', { class: 'bond', hidden: true });
  let sig = '';
  const button = (label, run, primary) => h('button', { type: 'button', class: `btn ${primary ? 'primary' : ''}`, onclick: guard(run) }, label);
  async function radioOn() {
    if (!await native?.radio.permit()) return toast(t('Dafür braucht Accanto Bluetooth. Schalte es ein und erlaube es.'), 5000);
    await m.setSettings({ near: true });
  }
  function draw() {
    const conv = m.conversation(id), show = !quiet && conv?.nearOnly && m.isContact(id), { mine, theirs } = conv?.swap ?? {}, off = !m.near || ['off', 'denied'].includes(native?.radio.state);
    const next = show ? `${conv.name} ${mine} ${theirs} ${conv.near} ${off}` : '';
    if (next === sig) return;
    sig = next; el.hidden = !show;
    if (!show) return;
    const { name } = conv;
    // Was gerade gilt, dann was man tun kann
    const reach = conv.near ? t('Ihr schreibt euch nur über Bluetooth.') : off ? t('Ihr schreibt euch nur über Bluetooth, und das ist hier gerade aus.') : t('{name} ist nicht in der Nähe. Nachrichten kommen an, wenn ihr euch wieder trefft.', { name });
    const wish = mine ? t('Sobald {name} auch zustimmt, tauscht ihr die Nostr-Kontakte aus.', { name }) : theirs ? t('{name} möchte die Nostr-Kontakte austauschen. Dann schreibt ihr euch auch übers Internet.', { name }) : '';
    el.classList.toggle('asked', !!theirs && !mine);
    el.replaceChildren(h('p', { role: 'status' }, icon('near'), h('span', {}, theirs && !mine ? wish : [reach, wish].filter(Boolean).join(' '))),
      h('div', { class: 'bond-actions' }, off && button(t('Bluetooth-Chat einschalten'), radioOn, true),
        mine ? button(t('Doch nicht'), () => m.offerSwap(id, false)) : button(theirs ? t('Austauschen') : t('Nostr-Kontakte austauschen'), () => m.offerSwap(id), theirs)));
  }
  draw();
  return { el, draw };
}
