import test from 'node:test';
import assert from 'node:assert/strict';
import { createTbt, parse } from './src/core/tabit.mjs';
import { midi } from './src/core/midi.mjs';
import {
  newDraft,
  fromSong,
  gridColumns,
  enableTriplets,
  setInstrumentChange,
  toSong,
} from './static/editor.mjs';
import { programAt } from './static/soundbanks.mjs';

const reopen = async (draft) =>
  fromSong(await parse(await createTbt(draft), 'instruments.tbt', true));

test('instrument changes survive legacy saves, remain visible and edit independently per track', async () => {
  let draft = newDraft('Solo', 120, 2, true);
  setInstrumentChange(draft.tracks[0], 16, 30);
  setInstrumentChange(draft.tracks[0], 3, 27);
  draft = await reopen(draft);
  assert.equal(draft.encoding.header[3], 0x70);
  const track = draft.tracks[0];
  assert.equal(programAt(track, 2), 30);
  assert.equal(programAt(track, 3), 27);
  assert.equal(programAt(track, 16), 30);
  assert.ok(gridColumns(draft, 0, track, 4).some((c) => c.step === 3));
  assert.ok(!gridColumns(draft, 0, draft.tracks[1], 4).some((c) => c.step === 3));
  setInstrumentChange(track, 3, 0);
  setInstrumentChange(track, 16, null);
  draft = await reopen(draft);
  assert.deepEqual(draft.tracks[0].changes, [{ space: 3, start: 3, effect: 4, value: 0 }]);
  assert.ok(Buffer.from(midi(toSong(draft))).includes(Buffer.from([0x82, 0x68, 0xc0, 0])));
});

test('overlapping effects survive modern edits, triplets and removal', async () => {
  let draft = newDraft('Bridge', 120, 1, false);
  const tempo = { space: 4, start: 4, effect: 3, value: 100 };
  draft.tracks[0].changes = [tempo];
  draft = await reopen(draft);
  setInstrumentChange(draft.tracks[0], 4, 29);
  const before = structuredClone(draft);
  const upgraded = await reopen(draft);
  assert.deepEqual(draft, before);
  assert.equal(upgraded.encoding.header[3], 0x71);
  assert.equal(programAt(upgraded.tracks[0], 4), 29);
  enableTriplets(upgraded);
  setInstrumentChange(upgraded.tracks[0], 12, 127);
  setInstrumentChange(upgraded.tracks[0], 13, 28);
  draft = await reopen(upgraded);
  const track = draft.tracks[0];
  assert.equal(programAt(track, 4.1), 127);
  assert.equal(programAt(track, 4.4), 28);
  setInstrumentChange(track, 12, null);
  setInstrumentChange(track, 13, null);
  assert.deepEqual((await reopen(draft)).tracks[0].changes, [{ ...tempo, space: 12 }]);
});

test('editing an imported program preserves flags and unrelated changes', () => {
  const track = newDraft('', 120, 1, false).tracks[0];
  const volume = { space: 0, start: 0, effect: 5, value: 80 };
  track.changes = [volume, { space: 0, start: 0, effect: 4, value: 128 + 27 }];
  setInstrumentChange(track, 0, 30);
  assert.equal(track.changes[1].value, 158);
  assert.throws(() => setInstrumentChange(track, 0, 128));
  setInstrumentChange(track, 0, null);
  assert.deepEqual(track.changes, [volume]);
});
