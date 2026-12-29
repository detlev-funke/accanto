// “Back” should not lead through every game that was opened along the way
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { step } from '../src/ui/nav.js';

test('Below a screen there is at most one game, and the chat is not stacked on top of it', () => {
  const at = (here, ...trail) => ({ here, trail });
  assert.deepEqual(step(at('chat/a', ''), 'game/1'), { replace: false });
  assert.deepEqual(step(at('game/1', '', 'chat/a'), 'game/2'), { replace: true });
  assert.deepEqual(step(at('game/1', '', 'chat/a'), 'chat/a'), { back: 1 });
  assert.deepEqual(step(at('game/1', '', 'chat/a'), 'chat/a', true), { back: 1 });
  assert.deepEqual(step(at('game/1', '', 'chat/a/m/9'), 'chat/a'), { back: 1 });
  assert.deepEqual(step(at('game/1', ''), 'chat/a'), { replace: true });
  assert.deepEqual(step(at('game/1', '', 'chat/b'), 'chat/a'), { replace: true });
  assert.deepEqual(step(at('game/1', ''), 'chat/a/t/thema'), { replace: false });
  assert.deepEqual(step(at('chat/a/t/thema', '', 'chat/a', 'game/1'), 'game/2'), { back: 1, then: 'game/2' });
  assert.deepEqual(step(at('info/a', '', 'game/1', 'chat/a/t/x'), 'game/1'), { back: 2 });
  assert.deepEqual(step({ here: 'game/1', trail: ['', 'chat/a'], over: 1 }, 'chat/a'), { back: 2 });
  assert.deepEqual(step(at('info/a', '', 'chat/a'), 'chat/a', true), { replace: true });
});
