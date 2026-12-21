import test from 'node:test';
import assert from 'node:assert/strict';
import { newDraft, shiftBars, fromSong, enableTriplets } from './static/editor.mjs';
import { moveNote, shiftNotes, readNotes, replaceNotes } from './static/keyboard.mjs';
import { createTbt, parse } from './src/core/tabit.mjs';

test('moving a note preserves pitch and articulation through export', async () => {
  const draft = newDraft('Move', 120, 1, false);
  const t = draft.tracks[0];
  t.grid[0][0] = 8;
  t.notes = [{ string: 0, space: 0, effect: 'h' }];
  assert.ok(moveNote(t, 0, 0, 1));
  assert.equal(t.grid[1][0], 3);
  assert.equal(moveNote(t, 1, 0, 1), false);
  const imported = fromSong(await parse(await createTbt(draft), 'test.tbt', true));
  shiftNotes(imported, [0], 0, true, 1);
  const saved = await parse(await createTbt(imported), 'test.tbt');
  assert.equal(saved.tracks[0].notes[0].effect, 'h');
  assert.equal(saved.tracks[0].notes[0].start, 1);
});
test('shifts keep the last note, affect all strings and respect triplet spacing', () => {
  const d = newDraft('Shift', 120, 1, true);
  for (const t of d.tracks) t.grid[0][15] = 4;
  enableTriplets(d);
  d.tracks[0].grid[0][47] = 7;
  shiftNotes(d, [0, 1], 0, true, 2 / 3);
  assert.equal(d.measures, 2);
  assert.equal(d.tracks[0].grid[0][49], 7);
  assert.equal(d.tracks[1].grid[0][47], 4);
  assert.equal(d.tracks[2].grid[0][45], 4);
  shiftNotes(d, [0, 1], 0, false, 2 / 3);
  assert.equal(d.tracks[0].grid[0][45], 4);
});
test('bar shifts with and without notes survive save', async () => {
  const d = newDraft('Bars', 120, 2, false);
  d.tracks[0].grid[0][16] = 7;
  shiftBars(d, 0, 3, true, false);
  assert.equal(d.tracks[0].grid[0][16], 7);
  shiftBars(d, 0, 3, false, true);
  const saved = await parse(await createTbt(d), 'test.tbt');
  assert.equal(saved.bars[1].start, 16);
  assert.equal(saved.tracks[0].notes[0].start, 15);
});
test('copying overlapping notes includes rests and supports repeat paste', () => {
  const t = newDraft('Copy', 120, 1, false).tracks[0];
  replaceNotes(t, 0, 0, [1, null, 3]);
  const { values, effects } = readNotes(t, 0, 0, 3);
  for (const i of [1, 4]) replaceNotes(t, 0, i, values, effects);
  assert.deepEqual(t.grid[0].slice(0, 7), [1, 1, null, 3, 1, null, 3]);
});
