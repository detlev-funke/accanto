import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rank } from '../src/ui/find-setting.js';

const all = [
  { name: 'Datenschutz', hint: '' },
  { name: 'Lesebestätigungen', hint: 'Ihr seht beide, wann eine Nachricht gelesen wurde.', title: 'Datenschutz' },
  { name: 'Im Hintergrund erreichbar', hint: 'Das braucht etwas Akku.', title: 'Mitteilungen' },
  { name: 'Im Hintergrund erreichbar', hint: 'Das braucht etwas Akku.', title: 'Bluetooth' },
  { name: 'Spiele', hint: '', under: 'Vibration', title: 'Mitteilungen' },
  { name: 'Hintergrundbild', hint: '', title: 'Aussehen' },
];
const names = query => rank(all, query).map(x => x.name);

test('Parts of words, without accents and in any case', () => {
  assert.deepEqual(names('bestatig'), ['Lesebestätigungen']); assert.deepEqual(names('LESE'), ['Lesebestätigungen']); assert.deepEqual(names('  '), []); assert.deepEqual(names('xyz'), []);
});
test('The explanation counts too, but behind the names', () => {
  assert.deepEqual(names('akku'), ['Im Hintergrund erreichbar']); assert.equal(rank(all, 'akku')[0].inName, false);
  assert.deepEqual(names('hintergrund'), ['Hintergrundbild', 'Im Hintergrund erreichbar']);
});
test('The same switch on two pages is listed once', () => assert.equal(rank(all, 'erreichbar').length, 1));
test('Headings help along but do not bring up the whole page', () => {
  assert.deepEqual(names('datenschutz'), ['Datenschutz']); assert.deepEqual(names('vibration spiele'), ['Spiele']); assert.deepEqual(names('vibration'), []);
});
