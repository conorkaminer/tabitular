import { ensureGridScale, measureGrid } from '../../static/editor.mjs';
import { readNotes, replaceNotes, stepAt } from '../../static/keyboard.mjs';

function span(draft, first, count) {
  if (first < 0 || count < 1 || first + count > draft.measures)
    throw Error('Add enough measures for the copied bars before pasting.');
  const bars = Array.from({ length: count }, (_, i) => measureGrid(draft, first + i));
  return {
    start: bars[0].start,
    end: bars.at(-1).start + bars.at(-1).length,
    lengths: bars.map((bar) => bar.length),
  };
}

function cells(track, { start, end }) {
  const first = stepAt(track, start);
  const limit = Math.min(track.grid[0].length, stepAt(track, end));
  const offsets = Array.from(
    { length: limit - first },
    (_, i) => (track.times?.[first + i] ?? first + i) - start,
  );
  return { first, limit, offsets };
}

export function copyBars(draft, first, count, selected, all) {
  const range = span(draft, first, count);
  const tracks = (all ? draft.tracks : [draft.tracks[selected]]).map((track) => {
    const { first, limit, offsets } = cells(track, range);
    return {
      drums: track.drums,
      offsets,
      rows: track.grid.map((_, string) => readNotes(track, string, first, limit)),
    };
  });
  return { all, lengths: range.lengths, tracks };
}

class TimingMismatch extends Error {}

export function pasteBars(draft, first, selected, clip) {
  try {
    writeBars(draft, first, selected, clip);
  } catch (err) {
    if (!(err instanceof TimingMismatch)) throw err;
    // Only occupied cells need to fit. Ignore spare subdivisions in the source.
    const scale = [2, 3, 6].find((n) =>
      clip.tracks.every(({ offsets, rows }) =>
        offsets.every(
          (time, i) =>
            Math.abs(time * n - Math.round(time * n)) < 1e-8 ||
            rows.every((r) => r.values[i] == null),
        ),
      ),
    );
    // Refine a copy so incompatible timing leaves the song intact.
    const refined = structuredClone(draft);
    if (!ensureGridScale(refined, scale ?? 6)) throw err;
    writeBars(refined, first, selected, clip);
    draft.tracks = refined.tracks;
    draft.gridScale = refined.gridScale;
  }
}

function writeBars(draft, first, selected, clip) {
  const range = span(draft, first, clip.lengths.length);
  if (range.lengths.some((length, i) => Math.abs(length - clip.lengths[i]) > 1e-8))
    throw Error('Choose bars with matching lengths.');
  if (clip.all && draft.tracks.length !== clip.tracks.length)
    throw Error('Pasting all tracks requires the same number of tracks in both songs.');

  // Resolve every onset before clearing anything, including on imported timing grids.
  const writes = clip.tracks.map(({ drums, offsets, rows }, index) => {
    const track = draft.tracks[clip.all ? index : selected];
    if (track.drums !== drums || track.grid.length !== rows.length)
      throw Error('Choose a matching track with the same number of strings.');
    const dest = cells(track, range);
    let j = 0;
    const positions = offsets.map((offset) => {
      while (dest.offsets[j] < offset - 1e-8) j++;
      return Math.abs(dest.offsets[j] - offset) < 1e-8 ? j : -1;
    });
    const mapped = rows.map(({ values, effects }) => {
      const notes = Array(dest.offsets.length).fill(null);
      values.forEach((value, i) => {
        if (value == null) return;
        if (positions[i] < 0)
          throw new TimingMismatch('These bars cannot fit the copied note timing.');
        notes[positions[i]] = value;
      });
      return {
        notes,
        effects: effects
          .filter((e) => values[e.offset] != null)
          .map((e) => ({ effect: e.effect, offset: positions[e.offset] })),
      };
    });
    return () =>
      mapped.forEach(({ notes, effects }, string) =>
        replaceNotes(track, string, dest.first, notes, effects),
      );
  });
  for (const write of writes) write();
}

// Plain text travels through both browser clipboard events and the OS clipboard.
const prefix = 'Tabitular bars v1\n';

export function encodeBars(clip) {
  return prefix + JSON.stringify(clip);
}

export function decodeBars(text) {
  const normalized = text.replace('\r\n', '\n');
  if (!normalized.startsWith(prefix)) throw Error('Copy bars from Tabitular first.');
  function check(ok) {
    if (!ok) throw Error('Invalid bar clipboard data. Copy the bars again.');
  }
  function list(value, max) {
    check(Array.isArray(value) && value.length > 0 && value.length <= max);
  }
  let clip;
  try {
    clip = JSON.parse(normalized.slice(prefix.length));
  } catch {
    check(false);
  }
  check(typeof clip?.all === 'boolean');
  list(clip.lengths, 32000);
  list(clip.tracks, clip.all ? 15 : 1);
  check(clip.lengths.every((n) => Number.isFinite(n) && n > 0));
  const duration = clip.lengths.reduce((a, b) => a + b, 0);
  for (const track of clip.tracks) {
    check(typeof track?.drums === 'boolean');
    const { offsets, rows } = track;
    list(rows, 8);
    check(Array.isArray(offsets) && offsets.length <= 32000);
    check(
      offsets.every(
        (t, i) => Number.isFinite(t) && t >= -1e-8 && t < duration && (!i || t > offsets[i - 1]),
      ),
    );
    for (const row of rows) {
      check(Array.isArray(row?.values) && row.values.length === offsets.length);
      check(
        row.values.every(
          (v) =>
            v === null ||
            v === 'x' ||
            v === '*' ||
            (Number.isInteger(v) && v >= 0 && v <= (track.drums ? 127 : 99)),
        ),
      );
      check(Array.isArray(row.effects) && row.effects.length <= offsets.length);
      const seen = new Set();
      for (const item of row.effects) {
        check(
          Number.isInteger(item?.offset) &&
            item.offset >= 0 &&
            item.offset < offsets.length &&
            !seen.has(item.offset),
        );
        check(
          typeof item.effect === 'string' &&
            item.effect.length === 1 &&
            item.effect.charCodeAt(0) <= 255,
        );
        seen.add(item.offset);
      }
    }
  }
  return clip;
}
