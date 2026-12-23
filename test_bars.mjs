import test from 'node:test';
import assert from 'node:assert/strict';
import { copyBars, pasteBars } from './src/core/bars.mjs';
import { enableTriplets, newDraft } from './static/editor.mjs';

test('overlapping bar pastes preserve a snapshot including rests and articulations', () => {
  const draft = newDraft('Bars', 120, 4, true);
  const [guitar, bass] = draft.tracks;
  guitar.grid[0][0] = 0;
  guitar.grid[5][31] = 'x';
  guitar.grid[3][37] = 5;
  guitar.grid[2][48] = '*';
  guitar.notes = [
    { string: 0, space: 0, effect: 'h' },
    { string: 3, space: 37, effect: 'p' },
  ];
  bass.grid[1][16] = 8;
  const clip = copyBars(draft, 0, 2, 0, false);
  guitar.grid[0][0] = 9;
  pasteBars(draft, 1, 0, clip);
  assert.equal(guitar.grid[0][16], 0);
  assert.equal(guitar.grid[5][47], 'x');
  assert.equal(guitar.grid[3][37], null);
  assert.equal(guitar.grid[2][48], '*');
  assert.equal(bass.grid[1][16], 8);
  assert.deepEqual(
    guitar.notes.map((n) => [n.space, n.effect]),
    [
      [0, 'h'],
      [16, 'h'],
    ],
  );
  pasteBars(draft, 2, 0, clip);
  assert.equal(guitar.grid[5][63], 'x');
});

test('band paste maps notes to musical time across subdivision changes', () => {
  const draft = newDraft('Band', 120, 3, true);
  const [guitar, bass, drums] = draft.tracks;
  guitar.grid[2][15] = 12;
  bass.grid[0][1] = '*';
  drums.grid[1][4] = 38;
  const clip = copyBars(draft, 0, 1, 2, true);
  enableTriplets(draft);
  pasteBars(draft, 1, 1, clip);
  assert.equal(guitar.grid[2][93], 12);
  assert.equal(bass.grid[0][51], '*');
  assert.equal(drums.grid[1][60], 38);
  drums.grid[1][95] = 38;
  pasteBars(draft, 2, 0, copyBars(draft, 1, 1, 0, true));
  assert.equal(drums.grid[1][143], 38);
});

test('invalid lengths, tracks, timing and overflow never partially overwrite notes', () => {
  const draft = newDraft('Band', 120, 2, true);
  draft.tracks[0].grid[1][16] = 3;
  draft.tracks[2].grid[0][1] = 36;
  const clip = copyBars(draft, 0, 1, 0, true);
  draft.tracks[2].times = Array.from({ length: 33 }, (_, i) => (i === 17 ? 17.5 : i));
  const before = structuredClone(draft);
  assert.throws(() => pasteBars(draft, 1, 0, clip), /timing/);
  assert.throws(() => pasteBars(draft, 1, 0, copyBars(draft, 0, 2, 0, true)), /enough/);
  assert.throws(() => pasteBars(draft, 1, 2, copyBars(draft, 0, 1, 0, false)), /matching track/);
  assert.deepEqual(draft, before);
  draft.source = {
    bars: [
      { start: 0, length: 16 },
      { start: 16, length: 12 },
    ],
  };
  assert.throws(() => pasteBars(draft, 1, 0, clip), /lengths/);
  assert.equal(draft.tracks[0].grid[1][16], 3);
});
