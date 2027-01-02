// “Back” leads one level up, not through everything that was opened along the way
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { place, step } from '../src/ui/nav.js';

const chatOf = id => ({ 1: 'a', 2: 'a', 3: 'b' })[id];
/** Goes there the way the browser would and checks on every step that the entries match. → the paths open afterwards */
function go(open, to, { over = 0, from = open } = {}) {
  const { path, below } = place(from, to, chatOf); let stack = [...open], layers = over;
  for (let i = 0; i < 4; i++) {
    const way = step({ open: stack, over: layers }, below, path);
    if (!way) break;
    if (way.back) { assert.ok(way.back <= stack.length - 1 + layers, 'never out of the app'); const left = Math.max(way.back - layers, 0); layers = 0; stack = stack.slice(0, stack.length - left); } else {
      if (way.replace && !layers) stack.pop(); // on top of a layer it takes the layer's place
      layers = 0; stack = [...stack, ...(way.push ?? way.replace)];
    }
  }
  assert.deepEqual(stack, [...below, path], `${to} from ${from}`);
  return stack.join(' > ');
}

test('Chat → overview, however many chats were open before', () => {
  assert.equal(go([''], 'chat/a'), ' > chat/a');
  assert.equal(go(['', 'chat/a'], 'chat/b'), ' > chat/b');
  assert.equal(go(['', 'chat/a', 'chat/a/t/x'], 'chat/b'), ' > chat/b');
  assert.equal(go(['', 'chat/a', 'info/a'], 'chat/b'), ' > chat/b');
  assert.equal(go(['', 'chat/a', 'info/a'], ''), '');
});

test('Thread and game → their chat', () => {
  assert.equal(go(['', 'chat/a'], 'chat/a/t/x'), ' > chat/a > chat/a/t/x');
  assert.equal(go(['', 'chat/a', 'chat/a/t/x'], 'chat/a/t/y'), ' > chat/a > chat/a/t/y');
  assert.equal(go(['', 'chat/a', 'info/a'], 'chat/a/t/y'), ' > chat/a > chat/a/t/y');
  assert.equal(go(['', 'chat/a', 'chat/a/t/x'], 'chat/a'), ' > chat/a');
  assert.equal(go(['', 'chat/a', 'game/1'], 'game/2'), ' > chat/a > game/2');
  assert.equal(go(['', 'chat/a', 'game/1'], 'game/3'), ' > chat/b > game/3', 'a game with someone else');
  assert.equal(go(['', 'chat/a', 'game/1'], 'chat/a'), ' > chat/a');
  assert.equal(go(['', 'chat/a', 'chat/a/t/x'], 'game/1'), ' > chat/a > chat/a/t/x > game/1', 'the invite was in the thread');
  assert.equal(go([''], 'game/1'), ' > chat/a > game/1');
  assert.equal(go([''], 'game/9'), ' > game/9', 'unknown game');
});

test('Whatever was opened from a list or a search leads back there', () => {
  assert.equal(go(['', 'search'], 'chat/a/m/9'), ' > search > chat/a/m/9');
  assert.equal(go(['', 'search', 'chat/a/m/9'], 'chat/a/m/7'), ' > search > chat/a/m/7');
  assert.equal(go(['', 'search', 'chat/a/m/9'], 'chat/a/t/x'), ' > search > chat/a/m/9 > chat/a/t/x');
  assert.equal(go(['', 'search', 'chat/a/m/9', 'game/1'], 'chat/a'), ' > search > chat/a/m/9', 'the place in the chat stays');
  assert.equal(go(['', 'search', 'chat/a/m/9'], 'chat/b'), ' > chat/b');
  assert.equal(go(['', 'chat/a', 'media/image/a'], 'chat/a/m/9'), ' > chat/a > media/image/a > chat/a/m/9');
  assert.equal(go(['', 'chat/a', 'media/image/a', 'chat/a/m/9'], 'media/image/a'), ' > chat/a > media/image/a');
  // What was said around a message of a thread: back leads into the thread, and the pile does not grow
  assert.equal(go(['', 'chat/a', 'chat/a/t/x'], 'chat/a/m/9'), ' > chat/a > chat/a/t/x > chat/a/m/9');
  assert.equal(go(['', 'chat/a', 'chat/a/t/x', 'chat/a/m/9'], 'chat/a/m/7'), ' > chat/a > chat/a/t/x > chat/a/m/7');
  assert.equal(go(['', 'chat/a', 'chat/a/t/x', 'chat/a/m/9'], 'chat/a/t/x'), ' > chat/a > chat/a/t/x');
  assert.equal(go(['', 'chat/a', 'chat/a/t/x', 'chat/a/m/9'], 'chat/a/t/y'), ' > chat/a > chat/a/t/y');
  assert.equal(go(['', 'tags', 'chat/a/t/x', 'chat/a/m/9'], 'chat/a/t/y'), ' > tags > chat/a/t/y');
  assert.equal(go(['', 'tags'], 'chat/a/t/x'), ' > tags > chat/a/t/x');
  assert.equal(go(['', 'tags', 'chat/a/t/x'], 'chat/a/t/y'), ' > tags > chat/a/t/y');
  assert.equal(go(['', 'games', 'game/1'], 'game/3'), ' > games > game/3');
});

test('Other pages stay on top of where they were opened, but never twice; from a notification they find their level', () => {
  assert.equal(go(['', 'chat/a'], 'contact/a'), ' > chat/a > contact/a');
  assert.equal(go(['', 'chat/a', 'contact/a'], 'chat/a'), ' > chat/a');
  assert.equal(go(['', 'settings'], 'settings/look'), ' > settings > settings/look');
  assert.equal(go([''], 'settings/notes'), ' > settings > settings/notes');
  assert.equal(go(['', 'about', 'privacy', 'tech'], 'privacy'), ' > about > privacy');
  assert.equal(go(['', 'chat/a', 'info/a'], 'game/3', { from: [''] }), ' > chat/b > game/3');
  assert.equal(go(['', 'chat/a', 'info/a'], 'meetup/3', { from: [''] }), ' > chat/b > meetup/3');
  assert.equal(go(['', 'chat/b'], 'meetup/3'), ' > chat/b > meetup/3');
  assert.equal(go(['', 'chat/b', 'expense/3'], 'expenses/b'), ' > chat/b > expense/3 > expenses/b'); assert.equal(go(['', 'chat/b', 'info/b', 'expenses/b'], 'expense/3'), ' > chat/b > info/b > expenses/b > expense/3'); assert.equal(go([''], 'expense/3'), ' > chat/b > expense/3'); assert.equal(go([''], 'expenses/b'), ' > chat/b > expenses/b');
  assert.equal(go(['chat/a'], 'chat/b'), ' > chat/b', 'direct entry without an overview below');
  assert.equal(go(['', 'add'], 'chat/a', { from: [''] }), ' > chat/a', 'replaced');
});

test('A photo viewer on top counts as an entry of its own', () => {
  assert.equal(go(['', 'chat/a'], 'chat/a/m/9', { over: 1 }), ' > chat/a/m/9');
  assert.equal(go(['', 'media/image'], 'chat/a/m/9', { over: 1 }), ' > media/image > chat/a/m/9');
  assert.equal(go(['', 'chat/a', 'game/1'], 'chat/a', { over: 1 }), ' > chat/a');
  assert.equal(go(['', 'chat/a'], 'chat/a', { over: 1 }), ' > chat/a');
});
