// Polls and tasks as one line of text, for lists, quotes and notifications
import { t, tk } from './lang.js';

const POLL = { form: tk('Poll'), plan: tk('Planning poker'), decide: tk('Decision poker') };
export const pollName = kind => t(POLL[kind]);
export const pollLine = msg => `${pollName(msg.poll.kind)}: ${msg.poll.title}`;
export const taskLine = (msg, m) => { const x = m?.taskOf(msg) ?? msg.task; return x.who && x.who === m?.me.pubkey && !x.done ? t('Task for you: {title}', { title: x.title }) : t('Task: {title}', { title: x.title }); };
