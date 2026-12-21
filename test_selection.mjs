import test from 'node:test';
import assert from 'node:assert/strict';
import { editSelection, pasteSelection, selectionBounds } from './src/core/selection.mjs';
import { newDraft, enableTriplets } from './static/editor.mjs';

test('cut and paste preserves rests, string offsets and articulations on a triplet grid', () => {
  const draft = newDraft('Range', 120, 1, false);
  enableTriplets(draft);
  const track = draft.tracks[0];
  track.grid[1][1] = 4;
  track.grid[2][3] = 5;
  track.notes = [{ string: 1, space: 1, effect: 'h' }];
  const bounds = selectionBounds(
    draft,
    { track: 0, string: 1, time: 1 / 3 },
    { track: 0, string: 2, time: 1 },
  );
  const clipboard = editSelection(draft, bounds, 'cut');
  assert.equal(track.grid[1][1], null);
  assert.deepEqual(track.notes, []);
  track.grid[3][7] = 9;
  pasteSelection(draft, { track: 0, string: 4, time: 2 }, clipboard);
  assert.deepEqual(track.grid[3].slice(6, 9), [4, null, null]);
  assert.deepEqual(track.grid[4].slice(6, 9), [null, null, 5]);
  assert.equal(track.notes[0].effect, 'h');
  assert.equal(track.notes[0].space, 6);
  assert.equal(track.notes[0].string, 3);
});

test('an incompatible destination rejects the whole multi-track paste before writing', () => {
  const draft = newDraft('Band', 120, 1, true);
  draft.tracks[0].grid[0][0] = 3;
  draft.tracks[2].grid[0][0] = 36;
  const point = { track: 1, string: 0, time: 0 };
  const bounds = selectionBounds(draft, point, { ...point, all: true });
  const clipboard = editSelection(draft, bounds, 'copy');
  const dest = { ...point, time: 4 };
  const other = newDraft('One guitar', 120, 1, false);
  assert.throws(() => pasteSelection(other, dest, clipboard), /matching strings/);
  assert.equal(other.tracks[0].grid[0][4], null);
  pasteSelection(draft, dest, clipboard);
  assert.equal(draft.tracks[0].grid[0][4], 3);
  assert.equal(draft.tracks[2].grid[0][4], 36);
  assert.equal(draft.tracks[2].grid[0][0], 36);
});
