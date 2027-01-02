// Money in whole smallest units (cents), never in fractions: amounts as they are typed, and the currency people use where they live.
const PLAIN = 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF'.split(' '), FINE = 'BHD IQD JOD KWD LYD OMR TND'.split(' '); // ISO 4217, the same on every device whatever its browser says
/** How many decimal places a currency has */
export const digitsOf = cur => PLAIN.includes(cur) ? 0 : FINE.includes(cur) ? 3 : 2;
export const isCurrency = x => typeof x === 'string' && /^[A-Z]{3}$/.test(x);

const LANDS = Object.fromEntries(`EUR AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT|USD US AS BQ EC FM GU IO MH MP PR PW SV TC TL UM VG VI|GBP GB GG IM JE|CHF CH LI|SEK SE|NOK NO SJ BV|DKK DK FO GL|ISK IS|PLN PL|CZK CZ|HUF HU|RON RO|RSD RS|BAM BA|MKD MK|ALL AL|MDL MD|UAH UA|BYN BY|RUB RU|TRY TR|GEL GE|AMD AM|AZN AZ|GIP GI
AUD AU CC CX HM KI NF NR TV|NZD NZ CK NU PN TK|CAD CA|MXN MX|BRL BR|ARS AR|CLP CL|COP CO|PEN PE|UYU UY|PYG PY|BOB BO|VES VE|GYD GY|SRD SR|FKP FK|CRC CR|GTQ GT|HNL HN|NIO NI|PAB PA|BZD BZ|CUP CU|DOP DO|HTG HT|JMD JM|TTD TT|BBD BB|BSD BS|BMD BM|KYD KY|AWG AW|XCG CW SX|XCD AG AI DM GD KN LC MS VC
JPY JP|CNY CN|HKD HK|MOP MO|TWD TW|KRW KR|KPW KP|MNT MN|INR IN|PKR PK|BDT BD|LKR LK|NPR NP|BTN BT|MVR MV|AFN AF|THB TH|VND VN|LAK LA|KHR KH|MMK MM|MYR MY|SGD SG|IDR ID|PHP PH|BND BN|KZT KZ|KGS KG|UZS UZ|TJS TJ|TMT TM|FJD FJ|PGK PG|SBD SB|VUV VU|WST WS|TOP TO|XPF NC PF WF
ILS IL PS|AED AE|SAR SA|QAR QA|KWD KW|BHD BH|OMR OM|YER YE|IQD IQ|IRR IR|JOD JO|LBP LB|SYP SY|EGP EG|MAD MA EH|DZD DZ|TND TN|LYD LY|SDG SD|SSP SS|ETB ET|ERN ER|DJF DJ|SOS SO|KES KE|UGX UG|TZS TZ|RWF RW|BIF BI|CDF CD|AOA AO|ZAR ZA|NAD NA|BWP BW|LSL LS|SZL SZ|MZN MZ|ZMW ZM|ZWG ZW|MWK MW|MGA MG|MUR MU|SCR SC|KMF KM|NGN NG|GHS GH|GMD GM|SLE SL|LRD LR|GNF GN|CVE CV|STN ST|MRU MR|SHP SH AC|XOF BF BJ CI GW ML NE SN TG|XAF CF CG CM GA GQ TD`
  .split(/[|\n]/).flatMap(s => { const [cur, ...lands] = s.split(' '); return lands.map(l => [l, cur]); }));
export const CURRENCIES = [...new Set(Object.values(LANDS))].sort();
const ZONES = { London: 'GBP', Zurich: 'CHF', Busingen: 'EUR', Vaduz: 'CHF', Stockholm: 'SEK', Oslo: 'NOK', Copenhagen: 'DKK', Warsaw: 'PLN', Prague: 'CZK', Budapest: 'HUF', Bucharest: 'RON', Belgrade: 'RSD', Sarajevo: 'BAM', Skopje: 'MKD', Tirane: 'ALL', Chisinau: 'MDL', Kyiv: 'UAH', Kiev: 'UAH', Minsk: 'BYN', Moscow: 'RUB', Istanbul: 'TRY' };
/** Currency of a country; '' for a device in Europe whose language says nothing about where it is, then the time zone helps */
export const currencyFor = (land, zone = '') => LANDS[land] ?? ZONES[zone.replace('Europe/', '')] ?? 'EUR';

/** What someone typed, in smallest units; null if it is no amount. dec: decimal sign where they live, it only matters where “1.234” could be both */
export function parseAmount(text, cur, dec = '.') {
  const digits = digitsOf(cur), s = String(text).replace(/[\s'’\u00a0\u202f]/g, '').replace(/(?<=\d)[.,]$/, ''); if (!/^\d[\d.,]*$|^[.,]\d+$/.test(s)) return null;
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(',')), sign = s[last], after = s.length - last - 1, other = sign === '.' ? ',' : '.';
  const mixed = last >= 0 && s.includes(other), once = last >= 0 && s.indexOf(sign) === last, fraction = last >= 0 && once && after > 0 && after <= digits && (mixed || after !== 3 || sign === dec);
  const whole = fraction ? s.slice(0, last) : s;
  if (/[.,]/.test(whole) && !/^[1-9]\d{0,2}(?:\.\d{3})+$|^[1-9]\d{0,2}(?:,\d{3})+$/.test(whole)) return null;
  const n = Number(whole.replace(/[.,]/g, '') + (fraction ? s.slice(last + 1) : '').padEnd(digits, '0')); return Number.isSafeInteger(n) ? n : null;
}
/** The same the other way round, without thousands: for fields and tables */
export function plainAmount(n, cur, dec = '.') {
  const d = digitsOf(cur), s = String(n).padStart(d + 1, '0'); return d ? `${s.slice(0, -d)}${dec}${s.slice(-d)}` : s;
}
