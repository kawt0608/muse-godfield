import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { readBattleScreen } from './battle-ui.mjs';

test('outside-battle snapshots keep the battle fields when serialized', () => {
  const snapshot = runInNewContext(`(${readBattleScreen})()`, {
    document: { body: { innerText: 'ロビー' }, querySelectorAll: () => [] },
    window: { innerWidth: 1200, innerHeight: 900 },
  });

  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), {
    phase: 'outside-battle', mode: null, turn: null,
    viewport: { width: 1200, height: 900 }, board: null, text: 'ロビー',
    self: null, actor: null, targets: [], hand: [], cardDetail: null, players: [], actions: [], confirmation: null,
  });
});
