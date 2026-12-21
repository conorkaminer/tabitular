import { stepAt, replaceNotes, readNotes } from '../../static/keyboard.mjs';

export function selectionBounds(draft, point, anchor) {
  const other = anchor ?? point;
  const multi = point.track !== other.track || other.all;
  return {
    first: other.all ? 0 : Math.min(point.track, other.track),
    last: other.all ? draft.tracks.length - 1 : Math.max(point.track, other.track),
    low: multi ? 0 : Math.min(point.string, other.string),
    high: multi ? 7 : Math.max(point.string, other.string),
    from: Math.min(point.time, other.time),
    to: Math.max(point.time, other.time),
  };
}

// Validate the entire destination before changing any rows.
export function pasteSelection(draft, point, clipboard) {
  const writes = clipboard.rows.map(({ row, index, data, drums }) => {
    const track = draft.tracks[clipboard.multi ? index : point.track + index],
      string = clipboard.multi ? row : point.string + row;
    if (!track?.grid[string] || track.drums !== drums)
      throw Error('Paste into matching strings and tracks.');
    const start = stepAt(track, point.time);
    if (start + data.values.length > track.grid[string].length)
      throw Error('Add a measure before pasting beyond the end.');
    return () => replaceNotes(track, string, start, data.values, data.effects);
  });
  for (const write of writes) write();
}

export function editSelection(draft, bounds, action) {
  const { first, last, low, high, from, to } = bounds;
  const rows = [];
  for (let i = first; i <= last; i++) {
    const track = draft.tracks[i],
      start = stepAt(track, from),
      end = Math.min(track.grid[0].length, stepAt(track, to) + 1);
    if (start >= end) continue;
    for (let s = low; s <= high && s < track.grid.length; s++) {
      if (action !== 'clear')
        rows.push({
          row: first !== last ? s : s - Math.min(high, track.grid.length - 1),
          index: i - first,
          data: readNotes(track, s, start, end),
          drums: track.drums,
        });
      if (action !== 'copy') replaceNotes(track, s, start, Array(end - start).fill(null));
    }
  }

  return { rows, multi: first !== last };
}
