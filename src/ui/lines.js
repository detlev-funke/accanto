// Polls, tasks, meetups and expenses as one line of text, for lists, quotes and notifications
import { digitsOf } from '../core/currency.js';
import { date, num, t, tk } from './lang.js';

export const far = ts => Math.round((new Date(ts * 1000).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5), clock = ts => date(ts, { timeStyle: 'short' });
/** “Today, 20:00” */
export const planTime = ts => { const d = far(ts); return `${d === 0 ? t('Today') : d === 1 ? t('Tomorrow') : date(ts, { weekday: 'short', day: 'numeric', month: 'short', ...(Math.abs(d) > 300 && { year: 'numeric' }) })}, ${clock(ts)}`; };
/** “Today, 20:00–22:00”, never broken between the two times */
export const spanTime = ({ at, end }) => !end ? planTime(at) : new Date(at * 1000).toDateString() === new Date(end * 1000).toDateString() || end - at < 43_200 ? `${planTime(at)}\u2060–\u2060${clock(end)}` : `${planTime(at)} – ${planTime(end)}`;
/** The place in a word: its name, or that it is on the map */
export const placeName = place => place?.name || (place ? t('Place on the map') : '');

const POLL = { form: tk('Poll'), plan: tk('Planning poker'), decide: tk('Decision poker') };
export const pollName = kind => t(POLL[kind]);
export const pollLine = msg => `${pollName(msg.poll.kind)}: ${msg.poll.title}`;
export const taskLine = (msg, m) => { const x = m?.taskOf(msg) ?? msg.task; return x.who && x.who === m?.me.pubkey && !x.done ? t('Task for you: {title}', { title: x.title }) : t('Task: {title}', { title: x.title }); };
/** With the date once it is settled */
export const meetupLine = (msg, m) => { const x = m?.meetupOf(msg) ?? { ...msg.meetup, set: msg.meetup.when.length === 1 }; return x.off ? `${t('Called off|Meetup')}: ${x.title}` : `${t('Meetup')}: ${x.title}${x.set ? `, ${spanTime(x.when[0])}` : ''}`; };
/** An amount in smallest units; without “,00” where nothing comes after it */
export const money = (sum, currency) => { const d = digitsOf(currency), n = sum % 10 ** d ? d : 0; return num(sum / 10 ** d, { style: 'currency', currency, minimumFractionDigits: n, maximumFractionDigits: n }); };
export const expenseLine = (msg, m) => { const x = m?.expenseOf(msg) ?? msg.expense; return `${x.off ? `${t('Deleted')}: ` : ''}${x.back ? t('Paid back') : x.title} · ${money(x.sum, x.cur)}`; };
