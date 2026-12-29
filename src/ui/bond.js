// Acquaintance over Bluetooth: a bar in the chat until both exchange their Nostr contacts (messenger.js, offerSwap).
import { h, icon, toast } from './dom.js';
import { t } from './lang.js';
import { guard } from './parts.js';

export const swapTold = name => t('You and {name} have exchanged Nostr contacts. From now on you can also message each other over the internet.', { name });

export function createBond(ctx, id, quiet) {
  const { m, platform: { native } } = ctx, el = h('div', { class: 'bond', hidden: true });
  let sig = '';
  const button = (label, run, primary) => h('button', { type: 'button', class: `btn ${primary ? 'primary' : ''}`, onclick: guard(run) }, label);
  async function radioOn() {
    if (!await native?.radio.permit()) return toast(t('Accanto needs Bluetooth for this. Please turn it on and allow access.'), 5000);
    await m.setSettings({ near: true });
  }
  function draw() {
    const conv = m.conversation(id), show = !quiet && conv?.nearOnly && m.isContact(id), { mine, theirs } = conv?.swap ?? {}, off = !m.near || ['off', 'denied'].includes(native?.radio.state);
    const next = show ? `${conv.name} ${mine} ${theirs} ${conv.near} ${off}` : '';
    if (next === sig) return;
    sig = next; el.hidden = !show;
    if (!show) return;
    const { name } = conv;
    // What currently applies, then what can be done
    const reach = conv.near ? t('You’re messaging over Bluetooth only.') : off ? t('You’re messaging over Bluetooth only, and it’s currently off here.') : t('{name} isn’t nearby. Messages will arrive when you meet again.', { name });
    const wish = mine ? t('As soon as {name} agrees too, you’ll exchange Nostr contacts.', { name }) : theirs ? t('{name} would like to exchange Nostr contacts. Then you can also message each other over the internet.', { name }) : '';
    el.classList.toggle('asked', !!theirs && !mine);
    el.replaceChildren(h('p', { role: 'status' }, icon('near'), h('span', {}, theirs && !mine ? wish : [reach, wish].filter(Boolean).join(' '))),
      h('div', { class: 'bond-actions' }, off && button(t('Turn on Bluetooth chat'), radioOn, true),
        mine ? button(t('Never mind'), () => m.offerSwap(id, false)) : button(theirs ? t('Exchange') : t('Exchange Nostr contacts'), () => m.offerSwap(id), theirs)));
  }
  draw();
  return { el, draw };
}
