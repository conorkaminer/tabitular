import { measureGrid } from '../../static/editor.mjs';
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

export function pasteBars(draft, first, selected, clip) {
  const range = span(draft, first, clip.lengths.length);
  if (range.lengths.some((length, i) => Math.abs(length - clip.lengths[i]) > 1e-8))
    throw Error('Choose bars with matching lengths.');
  if (clip.all && draft.tracks.length !== clip.tracks.length)
    throw Error('The band has changed. Copy the bars again.');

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
        if (positions[i] < 0) throw Error('These bars cannot fit the copied note timing.');
        notes[positions[i]] = value;
      });
      return {
        notes,
        effects: effects
          .filter((e) => values[e.offset] != null)
          .map((e) => ({ ...e, offset: positions[e.offset] })),
      };
    });
    return () =>
      mapped.forEach(({ notes, effects }, string) =>
        replaceNotes(track, string, dest.first, notes, effects),
      );
  });
  for (const write of writes) write();
}
