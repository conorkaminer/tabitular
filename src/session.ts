import { BANKS, defaultBank } from '../static/soundbanks.mjs';

export type Note = {
  space: number;
  start: number;
  duration: number;
  string: number;
  fret: number | 'x' | '*';
  pitch: number;
  effect?: string;
  muted?: boolean;
};
export type Track = {
  index: number;
  strings: number;
  pitches: number[];
  volume: number;
  pan: number;
  drums: boolean;
  program: number;
  notes: Note[];
  texts?: { line: string; text: string; start: number; space: number }[];
};
export type Song = {
  title: string;
  artist: string;
  filename: string;
  tempo: number;
  tracks: Track[];
  bars: { start: number; length: number; flags: number; repeats: number }[];
  warnings: string[];
};
export type Draft = {
  title: string;
  tempo: number;
  measures: number;
  source?: Partial<Song>;
  tracks: {
    kind: string;
    drums: boolean;
    pitches: number[];
    program: number;
    grid: (Note['fret'] | null)[][];
    times?: number[];
    texts?: Track['texts'];
    changes?: { space: number; start: number; effect: number; value: number }[];
  }[];
};

// Only the editable document and its UI context belong in history. The playback
// score is derived from the draft and never copied into an undo entry.
export function createSession() {
  return {
    draft: null as Draft | null,
    song: null as Song | null,
    selected: 0,
    editMeasure: 0,
    muted: [] as boolean[],
    solo: [] as boolean[],
    gains: [] as number[],
    bankChoices: [] as (string | null)[],
  };
}
export type Session = ReturnType<typeof createSession>;

export function syncMixer(state: Session, reset = false) {
  const { tracks } = state.song;
  state.muted = tracks.map((_, i) => !reset && (state.muted[i] ?? false));
  state.solo = tracks.map((_, i) => !reset && (state.solo[i] ?? false));
  state.gains = tracks.map((track, i) =>
    reset ? track.volume / 127 : (state.gains[i] ?? track.volume / 127),
  );
  state.bankChoices = tracks.map((_, i) => (reset ? null : (state.bankChoices[i] ?? null)));
}

const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const noteName = (n: number) => names[((n % 12) + 12) % 12];

export const instrument = (state: Session, t: Track) =>
  BANKS[state.bankChoices[t.index] || defaultBank(t)]?.label ||
  'MIDI instrument ' + (t.program + 1);
