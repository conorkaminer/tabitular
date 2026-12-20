import test from 'node:test';
import assert from 'node:assert/strict';
import { tempoTimeline, tempoMarkings, tempoMarkingsSvg } from './src/core/tempo.mjs';
import { createTbt, parse } from './src/core/tabit.mjs';
import { newDraft, fromSong, enableTriplets } from './static/editor.mjs';

const tempoSong = (events) => ({
  tempo: 120,
  tracks: [{ changes: events.map(([start, value]) => ({ start, value, effect: 3 })) }],
});
test('gradual tempo labels retain endpoints across measures without changing playback events', () => {
  const song = tempoSong([
    [8, 115],
    [10, 110],
    [11, 105],
    [12, 100],
    [13, 95],
    [14, 90],
    [16, 85],
    [20, 80],
    [22, 75],
    [24, 70],
    [25, 65],
    [26, 60],
    [27, 55],
    [28, 50],
    [32, 160],
  ]);
  const original = structuredClone(song),
    marks = tempoMarkings(song);
  assert.deepEqual(marks, [
    { start: 8, value: 115, end: 28, endValue: 50 },
    { start: 32, value: 160 },
  ]);
  assert.deepEqual(song, original);
  const first = tempoMarkingsSvg(marks, { start: 0, length: 16 }, 300);
  const last = tempoMarkingsSvg(marks, { start: 16, length: 16 }, 300);
  assert.match(first, /♩=115 →/);
  assert.doesNotMatch(first, /♩=110/);
  assert.match(last, /→ ♩=50/);
  assert.doesNotMatch(last, /♩=85/);
  assert.match(first, /stroke-dasharray/);
  assert.match(tempoMarkingsSvg(marks, { start: 32, length: 16 }, 200), /♩=160/);
});
test('tempo display handles acceleration, duplicate tracks, pauses and sudden changes', () => {
  const song = tempoSong([
    [0, 120],
    [4, 100],
    [5, 105],
    [6, 110],
    [7, 110],
    [8, 160],
    [14, 165],
    [15, 170],
  ]);
  song.tracks.push({ changes: [{ start: 5, value: 105, effect: 3 }] });
  assert.deepEqual(tempoMarkings(song), [
    { start: 4, value: 100, end: 6, endValue: 110 },
    { start: 8, value: 160 },
    { start: 14, value: 165 },
    { start: 15, value: 170 },
  ]);
  const svg = tempoMarkingsSvg(tempoMarkings(song), { start: 0, length: 16 }, 200);
  assert.match(svg, /♩=100 → 110/);
  assert.deepEqual(tempoMarkings(tempoSong([])), []);
});
test('tempo direction reversals retain the turning point and ramp boundaries respect bar edges', () => {
  const marks = tempoMarkings(
    tempoSong([
      [10, 100],
      [11, 105],
      [12, 110],
      [13, 105],
      [14, 100],
      [16, 95],
    ]),
  );
  assert.deepEqual(marks, [
    { start: 10, value: 100, end: 12, endValue: 110 },
    { start: 13, value: 105, end: 16, endValue: 95 },
  ]);
  assert.doesNotMatch(tempoMarkingsSvg(marks, { start: 0, length: 16 }, 200), /→ ♩=95/);
  assert.match(tempoMarkingsSvg(marks, { start: 16, length: 16 }, 200), /→ ♩=95/);
  assert.equal(tempoMarkingsSvg(marks, { start: 32, length: 16 }, 200), '');
});

test('tempo timeline integrates sustained notes, seeks and repeated changes across tracks', () => {
  const song = {
    tempo: 120,
    tracks: [
      { changes: [{ start: 8, effect: 3, value: 60 }] },
      { changes: [{ start: 12, effect: 3, value: 240 }] },
    ],
  };
  const timeline = tempoTimeline(song, [
    { start: 0, bar: { start: 0, length: 16 } },
    { start: 16, bar: { start: 0, length: 16 } },
  ]);
  assert.equal(timeline.seconds(8), 1);
  assert.equal(timeline.seconds(12), 2);
  assert.equal(timeline.seconds(16), 2.25);
  assert.equal(timeline.seconds(24), 2.75);
  assert.equal(timeline.seconds(32), 4);
  for (const p of [0, 4, 8, 10, 12, 16, 23, 24, 28, 32])
    assert.equal(timeline.position(timeline.seconds(p)), p);
});

test('tempo changes add, edit and remove through legacy saves and triplet conversion', async () => {
  let draft = newDraft('Tempo', 120, 2, true);
  draft.tracks[1].changes = [
    { space: 4, start: 4, effect: 3, value: 500 },
    { space: 16, start: 16, effect: 3, value: 60 },
  ];
  let song = await parse(await createTbt(draft), 'tempo.tbt', true);
  assert.deepEqual(song.tracks[1].changes, draft.tracks[1].changes);
  draft = fromSong(song);
  draft.tracks[1].changes[0].value = 200;
  draft.tracks[1].changes.splice(1, 1);
  enableTriplets(draft);
  song = await parse(await createTbt(draft), 'tempo.tbt', true);
  assert.deepEqual(song.tracks[1].changes, [{ space: 12, start: 4, effect: 3, value: 200 }]);
  draft = fromSong(song);
  draft.tracks[1].changes = [];
  assert.deepEqual((await parse(await createTbt(draft))).tracks[1].changes, []);
});
