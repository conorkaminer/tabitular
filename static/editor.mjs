export const DRUMS = [
  { pitch: 36, label: 'Kick' },
  { pitch: 38, label: 'Snare' },
  { pitch: 42, label: 'Closed hat' },
  { pitch: 46, label: 'Open hat' },
  { pitch: 49, label: 'Crash' },
  { pitch: 51, label: 'Ride' },
];
export function presetPitches(kind, preset = 'standard') {
  const pitches = kind === 'bass' ? [28, 33, 38, 43] : [40, 45, 50, 55, 59, 64];
  if (preset === 'drop-d') pitches[0] -= 2;
  return pitches;
}

export function setTuning(track, pitches) {
  if (track.drums || pitches.length !== track.pitches.length)
    throw Error('Choose one pitch per string on a guitar or bass track.');
  if (pitches.some((p) => !Number.isInteger(p) || p < 0 || p > 127))
    throw Error('Open string pitches must be between C−1 and G9.');
  if (pitches.every((p, i) => p === track.pitches[i])) return false;
  track.pitches = [...pitches];
  return true;
}

export function newTrack(kind, measures) {
  const pitches = kind === 'drums' ? [0, 0, 0, 0, 0, 0] : presetPitches(kind);
  return {
    kind,
    program: kind === 'bass' ? 34 : kind === 'drums' ? 0 : 30,
    drums: kind === 'drums',
    pitches,
    grid: pitches.map(() => Array(measures * 16).fill(null)),
  };
}
export function newDraft(title, tempo, measures, band) {
  return {
    title: title.trim() || 'Untitled',
    tempo,
    measures,
    tracks: (band ? ['guitar', 'bass', 'drums'] : ['guitar']).map((kind) =>
      newTrack(kind, measures),
    ),
  };
}
export function fromSong(song) {
  const { encoding, ...source } = song;
  // Reuse uniform subdivisions when reopening a score instead of multiplying them again.
  const gridScale = [2, 3, 6].find((scale) =>
    song.tracks.every((t) => t.times?.every((time, i) => Math.abs(time - i / scale) < 1e-8)),
  );
  return {
    title: song.title || song.filename.replace(/\.tbt$/i, ''),
    tempo: song.tempo,
    measures: song.bars.length,
    ...(gridScale ? { gridScale } : {}),
    ...(encoding ? { encoding: gridScale ? { ...encoding, gridScale } : encoding } : {}),
    source,
    tracks: song.tracks.map((track) => {
      const spaces = track.times ? track.times.length - 1 : Math.ceil(track.length);
      const grid = track.pitches.map(() => Array(spaces).fill(null));
      for (const note of track.notes) grid[note.string][note.space ?? note.start] = note.fret;
      return {
        ...track,
        kind: track.drums
          ? 'drums'
          : track.program >= 32 && track.program <= 39
            ? 'bass'
            : 'guitar',
        grid,
      };
    }),
  };
}
export function measureGrid(draft, index) {
  const bar = draft.source?.bars[index];
  return bar ? { start: bar.start, length: bar.length } : { start: index * 16, length: 16 };
}
function trackTimes(track) {
  return track.times ?? Array.from({ length: track.grid[0].length + 1 }, (_, i) => i);
}

function draftLength(draft) {
  return draft.source?.length ?? draft.measures * 16;
}

function draftBars(draft) {
  return (
    draft.source?.bars ??
    Array.from({ length: draft.measures }, (_, i) => ({
      start: i * 16,
      length: 16,
      flags: 0,
      repeats: 0,
    }))
  );
}

export function toSong(draft) {
  const length = draftLength(draft);
  const tracks = draft.tracks.map((track, index) => {
    const notes = [],
      times = trackTimes(track);
    const effects = new Map((track.notes ?? []).map((n) => [n.space + ':' + n.string, n.effect]));
    track.grid.forEach((row, string) => {
      let previous;
      row.forEach((fret, space) => {
        if (fret === null) return;
        if (previous) previous.duration = times[space] - previous.start;
        const note = {
          space,
          start: times[space],
          duration: fret === '*' ? 0 : times.at(-1) - times[space],
          string,
          fret,
          pitch:
            fret === '*'
              ? 0
              : track.drums
                ? typeof fret === 'number'
                  ? fret
                  : 0
                : track.pitches[string] + (typeof fret === 'number' ? fret : 0),
          effect: fret === '*' ? '' : (effects.get(space + ':' + string) ?? ''),
        };
        if (fret === 'x') note.muted = true;
        notes.push(note);
        previous = fret === '*' ? null : note;
      });
    });
    notes.sort((a, b) => a.start - b.start || a.string - b.string);
    if (track.cutAll) {
      let next = times.at(-1),
        onset = next;
      for (let i = notes.length - 1; i >= 0; i--) {
        const note = notes[i];
        if (note.start < onset) {
          next = onset;
          onset = note.start;
        }
        note.duration = Math.min(note.duration, next - note.start);
      }
    }
    return {
      ...track,
      index,
      strings: track.pitches.length,
      volume: track.volume ?? 96,
      pan: track.pan ?? 64,
      notes,
      changes: track.changes ?? [],
      length: times.at(-1),
    };
  });
  return {
    artist: '',
    album: '',
    transcriber: '',
    comment: '',
    ...draft.source,
    title: draft.title,
    filename: draft.source?.filename ?? draft.title + '.tbt',
    tempo: draft.tempo,
    tracks,
    length,
    bars: draftBars(draft),
    warnings: draft.source?.warnings ?? [],
  };
}
export function parseFret(text, maximum = 99) {
  const value = text.trim().toLowerCase();
  if (!value) return null;
  if (value === 'x' || value === '*') return value;
  if (!/^\d{1,3}$/.test(value) || Number(value) > maximum)
    throw Error(`Use a note from 0–${maximum}, x to mute, * to stop, or leave blank.`);
  return Number(value);
}

export function enableTriplets(draft) {
  ensureGridScale(draft, 3);
}

// Each sixteenth needs two steps for 32nds, three for triplets, or six for both.
export function ensureGridScale(draft, denominator) {
  const current = draft.gridScale ?? 1;
  if (current % denominator === 0) return false;
  const scale = [2, 3, 6].find((n) => n % current === 0 && n % denominator === 0);
  if (!scale) throw Error('Unsupported grid subdivision.');
  const factor = scale / current;
  if (draft.tracks.some((track) => track.grid[0].length * factor > 32000))
    throw Error('This track is too long for the selected subdivision.');
  for (const track of draft.tracks) {
    const times = trackTimes(track);
    const refined = [];
    for (let i = 0; i < times.length - 1; i++)
      for (let j = 0; j < factor; j++)
        refined.push(times[i] + ((times[i + 1] - times[i]) * j) / factor);
    refined.push(times.at(-1));
    track.times = refined;
    track.grid = track.grid.map((row) => {
      const cells = Array(row.length * factor).fill(null);
      row.forEach((fret, i) => (cells[i * factor] = fret));
      return cells;
    });
    if (track.rawRows)
      track.rawRows = Array.from({ length: refined.length - 1 }, (_, i) =>
        i % factor === 0 ? track.rawRows[i / factor] : Array(20).fill(0),
      );
    for (const key of ['texts', 'notes', 'changes'])
      if (track[key])
        track[key] = track[key].map((event) => ({ ...event, space: event.space * factor }));
  }
  draft.gridScale = scale;
  return true;
}

export function importedGridFactor(draft) {
  return (draft.gridScale ?? 1) / (draft.encoding?.gridScale ?? 1);
}
export function gridColumns(draft, index, track, spacing) {
  const bar = measureGrid(draft, index);
  const columns = [];
  // Only materialize cells in this bar, even for a long, subdivided score.
  for (let step = 0; step < track.grid[0].length; step++) {
    const time = track.times?.[step] ?? step;
    const offset = time - bar.start;
    if (offset < -1e-8) continue;
    if (offset >= bar.length - 1e-8) break;
    const beat = offset / spacing;
    if (
      Math.abs(beat - Math.round(beat)) < 1e-8 ||
      track.changes?.some((c) => c.effect === 4 && c.space === step) ||
      track.texts?.some((text) => text.space === step) ||
      track.grid.some((row) => row[step] != null) ||
      draft.tracks.some((t) =>
        t.changes?.some((c) => c.effect === 3 && Math.abs(c.start - time) < 1e-8),
      )
    )
      columns.push({ time, step });
  }
  return columns;
}

export function prepareStructure(draft) {
  if (draft.structureEdited) return;
  draft.tracks.forEach((track, index) => {
    track.sourceIndex = index;
    const original = draft.encoding?.rawnotes[index],
      factor = importedGridFactor(draft);
    if (original)
      track.rawRows = Array.from({ length: track.grid[0].length }, (_, step) =>
        step % factor === 0
          ? original.slice((step / factor) * 20, (step / factor) * 20 + 20)
          : Array(20).fill(0),
      );
  });
  draft.structureEdited = true;
}
export function addTrack(draft, kind) {
  if (draft.tracks.length >= 15) throw Error('A song can have up to 15 tracks.');
  prepareStructure(draft);
  const track = newTrack(kind, 1),
    length = draftLength(draft),
    scale = draft.gridScale || 1;
  const times = Array.from({ length: Math.ceil(length * scale) }, (_, i) => i / scale);
  times.push(length);
  track.times = times;
  track.grid = track.pitches.map(() => Array(times.length - 1).fill(null));
  track.sourceIndex = -1;
  draft.tracks.push(track);
}

// Keep the editable grid, original TBT bytes and timed events in lockstep.
// A subdivided grid can have several cells per sixteenth, so these deltas differ.
function spliceTrack(track, times, start, end, inserted, timeDelta) {
  const removed = end - start;
  const spaceDelta = inserted.length - removed;
  const blanks = Array(inserted.length).fill(null);
  for (const row of track.grid) row.splice(start, removed, ...blanks);
  track.rawRows?.splice(start, removed, ...inserted.map(() => Array(20).fill(0)));
  track.times = [
    ...times.slice(0, start),
    ...inserted,
    ...times.slice(end).map((t) => t + timeDelta),
  ];
  for (const key of ['notes', 'changes', 'texts']) {
    if (!track[key]) continue;
    track[key] = track[key]
      .filter((event) => event.space < start || event.space >= end)
      .map((event) => {
        const space = event.space < start ? event.space : event.space + spaceDelta;
        return { ...event, space, start: track.times[space] };
      });
  }
}

export function changeMeasure(draft, index, remove = false) {
  if (remove && draft.measures <= 1) throw Error('Keep at least one measure in the song.');
  if (!remove && draft.measures >= 256) throw Error('A song can have up to 256 measures.');
  if (index < 0 || index > (remove ? draft.measures - 1 : draft.measures))
    throw Error('Invalid measure.');
  prepareStructure(draft);
  const bars = draftBars(draft).map((b) => ({ ...b }));
  const start = bars[index]?.start ?? bars.at(-1).start + bars.at(-1).length;
  const length = remove ? bars[index].length : (bars[Math.max(0, index - 1)]?.length ?? 16),
    end = start + length;
  for (const track of draft.tracks) {
    const times = trackTimes(track);
    // Split a timing cell at an edit boundary without moving its existing note.
    for (const boundary of remove ? [start, end] : [start]) {
      if (boundary > times.at(-1)) {
        track.grid.forEach((row) => row.push(null));
        track.rawRows?.push(Array(20).fill(0));
        times.push(boundary);
      }
      const next = times.findIndex((t) => t > boundary + 1e-8);
      if (next > 0 && Math.abs(times[next - 1] - boundary) > 1e-8) {
        times.splice(next, 0, boundary);
        track.grid.forEach((row) => row.splice(next, 0, null));
        track.rawRows?.splice(next, 0, Array(20).fill(0));
        for (const set of [track.notes, track.changes, track.texts])
          for (const item of set ?? []) if (item.space >= next) item.space++;
      }
    }
    const a = times.findIndex((t) => Math.abs(t - start) < 1e-8),
      b = remove ? times.findIndex((t) => Math.abs(t - end) < 1e-8) : a;
    const count = remove ? 0 : Math.ceil(length * (draft.gridScale || 1));
    const inserted = Array.from({ length: count }, (_, i) => start + (i * length) / count);
    spliceTrack(track, times, a, b, inserted, remove ? -length : length);
  }
  bars.splice(index, remove ? 1 : 0, ...(remove ? [] : [{ start, length, flags: 0, repeats: 0 }]));
  let position = 0;
  for (const bar of bars) {
    bar.start = position;
    position += bar.length;
  }
  draft.measures = bars.length;
  draft.source = { ...draft.source, bars, length: position };
}

export function removeTrack(draft, index) {
  if (draft.tracks.length <= 1) throw Error('Keep at least one track in the song.');
  if (!Number.isInteger(index) || index < 0 || index >= draft.tracks.length)
    throw Error('Invalid track.');
  prepareStructure(draft);
  draft.tracks.splice(index, 1);
}

// Bar lengths in TBT are integral sixteenth-note spaces.
export function shiftBars(draft, index, time, right, withNotes) {
  const bars = draftBars(draft).map((b) => ({ ...b })),
    delta = right ? 1 : -1;
  if (!right && bars[index].length === 1 && bars.length === 1)
    throw Error('Keep at least one space.');
  const scale = draft.gridScale || 1;
  const edits = draft.tracks.map((track) => {
    const times = trackTimes(track);
    const at = withNotes ? time : times.at(-1) - (right ? 0 : 1);
    const start = times.findIndex((t) => Math.abs(t - at) < 1e-8);
    const end = right ? start : times.findIndex((t) => Math.abs(t - at - 1) < 1e-8);
    if (start < 0 || end < start || times.length - 1 + (right ? scale : start - end) > 32000)
      throw Error('This bar shift does not fit the track timing.');
    if (
      !right &&
      !withNotes &&
      (track.grid.some((row) => row.slice(start).some((v) => v != null)) ||
        [...(track.changes ?? []), ...(track.texts ?? [])].some((n) => n.space >= start))
    )
      throw Error('Moving the bar would discard the end of the track.');
    return { track, start, end, times, at };
  });
  prepareStructure(draft);
  for (const { track, start, end, times, at } of edits) {
    const inserted = right ? Array.from({ length: scale }, (_, i) => at + i / scale) : [];
    spliceTrack(track, times, start, end, inserted, delta);
  }
  bars[index].length += delta;
  for (const bar of bars.slice(index + 1)) bar.start += delta;
  if (!bars[index].length) bars.splice(index, 1);
  draft.source = { ...draft.source, bars, length: draftLength(draft) + delta };
  draft.measures = bars.length;
}

export function clearTrackEffects(draft, index, step) {
  const track = draft.tracks[index];
  if (!track.changes?.some((c) => c.space === step)) return;
  // Imported containers otherwise re-use the original non-tempo effect records.
  if (draft.encoding) prepareStructure(draft);
  track.changes = track.changes.filter((c) => c.space !== step);
}

export function setInstrumentChange(track, space, program) {
  if (!Number.isInteger(space) || space < 0 || space >= track.grid[0].length)
    throw Error('Invalid instrument position.');
  if (program !== null && (!Number.isInteger(program) || program < 0 || program > 127))
    throw Error('Invalid MIDI program.');
  const matches = (c) => c.effect === 4 && c.space === space;
  const changes = track.changes ?? [];
  const previous = changes.findLast(matches);
  track.changes = changes.filter((c) => !matches(c));
  if (program !== null) {
    // Preserve any flags in the imported value above the seven program bits.
    const value = (previous?.value & ~127) | program;
    track.changes.push({ space, start: track.times?.[space] ?? space, effect: 4, value });
    track.changes.sort((a, b) => a.space - b.space);
  }
}
