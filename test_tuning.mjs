import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fromSong,
  newDraft,
  newTrack,
  presetPitches,
  setTuning,
  toSong,
} from './static/editor.mjs';
import { createTbt, parse } from './src/core/tabit.mjs';
import { midi } from './src/core/midi.mjs';

test('presets restore every open pitch on guitar and bass', () => {
  for (const [kind, standard] of [
    ['guitar', [40, 45, 50, 55, 59, 64]],
    ['bass', [28, 33, 38, 43]],
  ]) {
    const track = newTrack(kind, 1);
    assert.equal(setTuning(track, standard), false);
    setTuning(
      track,
      standard.map((p) => p - 1),
    );
    setTuning(track, presetPitches(kind, 'drop-d'));
    assert.deepEqual(track.pitches, [standard[0] - 2, ...standard.slice(1)]);
    setTuning(track, presetPitches(kind, 'standard'));
    assert.deepEqual(track.pitches, standard);
  }
});

test('retuning rejects invalid pitches, string counts and drums without partial edits', () => {
  const bass = newTrack('bass', 1);
  for (const bad of [-1, 128, 30.5, NaN]) {
    assert.throws(() => setTuning(bass, [23, 33, bad, 43]));
  }
  assert.throws(() => setTuning(bass, presetPitches('guitar')));
  assert.throws(() => setTuning(newTrack('drums', 1), presetPitches('guitar')));
  assert.deepEqual(bass.pitches, [28, 33, 38, 43]);
  assert.equal(setTuning(bass, [0, 33, 38, 127]), true);
});

test('custom tunings keep frets and drive playback, saved tabs and MIDI independently', async () => {
  const draft = newDraft('Open strings', 120, 1, true);
  const [guitar, bass, drums] = draft.tracks;
  guitar.grid[0][0] = 2;
  guitar.grid[5][4] = 0;
  bass.grid[2][0] = 3;
  drums.grid[0][0] = 36;
  setTuning(guitar, [38, 45, 50, 55, 57, 62]);
  setTuning(bass, [23, 33, 37, 43]);

  const restored = JSON.parse(JSON.stringify(draft));
  const song = toSong(restored);
  const pitches = (s) => s.tracks.map((track) => track.notes.map((note) => note.pitch));
  assert.deepEqual(pitches(song), [[40, 62], [40], [36]]);
  const saved = await parse(await createTbt(restored), 'custom.tbt', true);
  assert.deepEqual(pitches(saved), pitches(song));
  assert.deepEqual(
    saved.tracks.map((t) => t.pitches),
    draft.tracks.map((t) => t.pitches),
  );
  assert.deepEqual(midi(saved), midi(song));

  const imported = fromSong(saved);
  setTuning(imported.tracks[1], [23, 33, 49, 43]);
  const reopened = await parse(await createTbt(imported));
  assert.deepEqual(pitches(reopened), [[40, 62], [52], [36]]);
  assert.equal(reopened.tracks[1].notes[0].fret, 3);
  assert.ok(Buffer.from(midi(reopened)).includes(Buffer.from([0x91, 52, 90])));
});
