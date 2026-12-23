import test from 'node:test';
import assert from 'node:assert/strict';
import { copyBars, decodeBars, encodeBars, pasteBars } from './src/core/bars.mjs';
import { enableTriplets, ensureGridScale, newDraft, toSong } from './static/editor.mjs';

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
  draft.tracks[2].times = Array.from({ length: 33 }, (_, i) => (i === 17 ? 17.25 : i));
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

test('native clipboard transfers a triplet band between independent songs', () => {
  const source = newDraft('Source', 120, 2, true);
  enableTriplets(source);
  source.tracks[0].grid[2][49] = 7;
  source.tracks[0].notes = [{ string: 2, space: 49, effect: 'h' }];
  source.tracks[2].grid[3][55] = 46;
  const text = encodeBars(copyBars(source, 1, 1, 0, true));
  assert.ok(!text.includes('Source'));
  const draft = newDraft('Destination', 90, 4, true);
  draft.tracks[0].grid[0][3] = 4;
  pasteBars(draft, 2, 1, decodeBars(text.replace('\n', '\r\n')));
  assert.equal(draft.tracks[0].grid[2][97], 7);
  assert.equal(draft.tracks[0].notes[0].effect, 'h');
  assert.equal(draft.tracks[2].grid[3][103], 46);
  assert.equal(draft.tracks[0].grid[0][9], 4);
  assert.equal(draft.tempo, 90);
});

test('pasting 32nds into a triplet grid preserves both rhythms', () => {
  const source = newDraft('Source', 120, 1, false);
  ensureGridScale(source, 2);
  source.tracks[0].grid[0][1] = 8;
  const dest = newDraft('Destination', 120, 2, false);
  enableTriplets(dest);
  dest.tracks[0].grid[0][2] = 5;
  pasteBars(dest, 1, 0, copyBars(source, 0, 1, 0, false));
  assert.deepEqual(
    toSong(dest).tracks[0].notes.map((n) => n.start),
    [2 / 3, 16.5],
  );
});

test('plain text, broken payloads and invalid notes are rejected before paste', () => {
  const draft = newDraft('Song', 120, 1, false);
  const clip = copyBars(draft, 0, 1, 0, false);
  const text = encodeBars(clip);
  assert.throws(() => decodeBars('unrelated text'));
  assert.throws(() => decodeBars(text.slice(0, -1)));
  for (const mutate of [
    (c) => c.tracks.push(c.tracks[0]),
    (c) => (c.lengths[0] = null),
    (c) => (c.tracks[0].offsets[1] = 0),
    (c) => (c.tracks[0].rows[0].values[0] = '<svg>'),
    (c) => c.tracks[0].rows[0].values.pop(),
    (c) => c.tracks[0].rows[0].effects.push({ offset: 32, effect: 'p' }),
  ]) {
    const invalid = structuredClone(clip);
    mutate(invalid);
    assert.throws(() => decodeBars(encodeBars(invalid)), /Invalid bar/);
  }
});
