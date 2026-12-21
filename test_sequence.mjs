import test from 'node:test';
import assert from 'node:assert/strict';
import { playbackSequence, partIndexAt, scheduleWindow } from './src/core/sequence.mjs';
import { tempoTimeline } from './src/core/tempo.mjs';

const bars = [
  { start: 0, length: 4, flags: 0 },
  { start: 4, length: 3, flags: 2 },
  { start: 7, length: 2, flags: 4, repeats: 3 },
  { start: 9, length: 4, flags: 0 },
];

test('repeat markers expand variable-length measures in playback order', () => {
  const { sequence, end } = playbackSequence(bars);
  assert.deepEqual(
    sequence.map(({ i, start }) => [i, start]),
    [
      [0, 0],
      [1, 4],
      [2, 7],
      [1, 9],
      [2, 12],
      [1, 14],
      [2, 17],
      [3, 19],
    ],
  );
  assert.equal(end, 23);
  assert.equal(partIndexAt(sequence, 8.99), 2);
  assert.equal(partIndexAt(sequence, 9), 3);
  assert.equal(partIndexAt(sequence, end), 7);
  assert.equal(sequence[3].bar, bars[1]);
});

test('adjacent scheduling windows include chords and fractional notes once per pass', () => {
  const { sequence } = playbackSequence(bars);
  const tracks = [
    { notes: [0, 4, 4, 4.5, 7, 8.75, 9].map((start) => ({ start })) },
    { notes: [{ start: 4.5 }] },
  ];
  const played = [];
  const play = (note, track, time) => played.push([track === tracks[0] ? 0 : 1, note.start, time]);
  const boundaries = [8.75, 9, 9.5, 10, 12, 12.1];
  for (let i = 1; i < boundaries.length; i++)
    scheduleWindow(sequence, tracks, boundaries[i - 1], boundaries[i], play);
  assert.deepEqual(played, [
    [0, 8.75, 8.75],
    [0, 4, 9],
    [0, 4, 9],
    [0, 4.5, 9.5],
    [1, 4.5, 9.5],
    [0, 7, 12],
  ]);
});

test('tempo changes at a repeat boundary keep track order and apply on each pass', () => {
  const { sequence } = playbackSequence(bars);
  const song = {
    tempo: 120,
    tracks: [
      {
        changes: [
          { effect: 3, start: 4, value: 100 },
          { effect: 3, start: 7, value: 150 },
        ],
      },
      {
        changes: [
          { effect: 3, start: 4, value: 90 },
          { effect: 3, start: 9, value: 80 },
        ],
      },
    ],
  };
  const timeline = tempoTimeline(song, sequence);
  assert.deepEqual(
    sequence.map(({ start }) => timeline.bpm(start)),
    [120, 90, 150, 90, 150, 90, 150, 80],
  );
});

test('a late seek skips unrelated notes earlier in a long song', () => {
  const { sequence } = playbackSequence(
    Array.from({ length: 256 }, (_, i) => ({ start: i * 16, length: 16, flags: 0 })),
  );
  let reads = 0;
  const notes = Array.from({ length: 4096 }, (_, i) => ({
    get start() {
      reads++;
      return i;
    },
  }));
  const played = [];
  scheduleWindow(sequence, [{ notes }], 4094, 4095, (_, __, time) => played.push(time));
  assert.deepEqual(played, [4094]);
  assert.ok(reads < 100, 'the scheduler should only search for and scan the current bar');
});
