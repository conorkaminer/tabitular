import { changeMeasure, measureGrid } from './editor.mjs';

export function stepAt(track, time) {
  if (!track.times) return Math.round(time);
  const index = track.times.findIndex((t) => t >= time - 1e-8);
  return index < 0 ? track.grid[0].length : index;
}

// Keep imported per-string articulations attached to notes during keyboard edits.
export function replaceNotes(track, string, start, values, effects = []) {
  track.grid[string].splice(start, values.length, ...values);
  if (!track.notes && !effects.length) return;
  track.notes = (track.notes ?? []).filter(
    (n) => n.string !== string || n.space < start || n.space >= start + values.length,
  );
  for (const n of effects) track.notes.push({ ...n, string, space: start + n.offset });
}

export function readNotes(track, string, start, end) {
  return {
    values: track.grid[string].slice(start, end),
    effects: (track.notes ?? [])
      .filter((n) => n.effect && n.string === string && n.space >= start && n.space < end)
      .map((n) => ({ effect: n.effect, offset: n.space - start })),
  };
}

export function moveNote(track, string, step, direction) {
  const target = string + direction;
  const note = track.grid[string][step];
  if (track.drums || note == null || track.grid[target]?.[step] !== null) return false;
  const fret =
    typeof note === 'number' ? note + track.pitches[string] - track.pitches[target] : note;
  if (typeof fret === 'number' && (fret < 0 || fret > 99)) return false;
  const { effects } = readNotes(track, string, step, step + 1);
  replaceNotes(track, string, step, [null]);
  replaceNotes(track, target, step, [fret], effects);
  return true;
}

export function shiftNotes(draft, indices, time, right, spacing) {
  const rows = indices.map((i) => {
    const track = draft.tracks[i],
      start = stepAt(track, time);
    const count = Math.max(1, stepAt(track, time + spacing) - start);
    return { track, start, count };
  });
  if (
    right &&
    rows.some(({ track, count }) =>
      track.grid.some((row) => row.slice(-count).some((v) => v != null)),
    )
  )
    changeMeasure(draft, draft.measures);
  for (const { track, start, count } of rows) {
    const end = track.grid[0].length,
      size = Math.min(count, end - start);
    if (size <= 0) continue;
    for (let i = 0; i < track.grid.length; i++) {
      const { values, effects } = readNotes(
        track,
        i,
        right ? start : start + size,
        right ? end - size : end,
      );
      const blanks = Array(size).fill(null);
      if (right) for (const n of effects) n.offset += size;
      replaceNotes(track, i, start, right ? blanks.concat(values) : values.concat(blanks), effects);
    }
  }
}

export function barFor(draft, time) {
  return Math.max(
    0,
    Array.from({ length: draft.measures }, (_, i) => measureGrid(draft, i)).findLastIndex(
      (bar) => bar.start <= time + 1e-8,
    ),
  );
}
