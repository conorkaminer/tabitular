// Bar starts refer to the written score. Part starts include every repeat.
export function playbackSequence(bars) {
  const sequence = [];
  let repeatStart = 0;
  let end = 0;
  function append(i) {
    const bar = bars[i];
    sequence.push({ bar, i, start: end });
    end += bar.length;
  }
  bars.forEach((bar, i) => {
    if (bar.flags & 2) repeatStart = i;
    append(i);
    if (bar.flags & 4) {
      for (let r = 1; r < Math.min(255, bar.repeats); r++)
        for (let j = repeatStart; j <= i; j++) append(j);
    }
  });
  return { sequence, end };
}

// The parser and toSong both produce notes in ascending start order.
export function firstAtOrAfter(events, time) {
  let low = 0;
  let high = events.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (events[mid].start < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function partIndexAt(sequence, position) {
  let low = 0;
  let high = sequence.length;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (sequence[mid].start <= position) low = mid;
    else high = mid;
  }
  return low;
}

// Half-open windows keep notes on tick and bar boundaries from sounding twice.
export function scheduleWindow(sequence, tracks, from, until, play) {
  for (let i = partIndexAt(sequence, from); i < sequence.length; i++) {
    const { bar, start } = sequence[i];
    if (start >= until) break;
    for (const track of tracks) {
      const notes = track.notes;
      for (let j = firstAtOrAfter(notes, bar.start); j < notes.length; j++) {
        const note = notes[j];
        if (note.start >= bar.start + bar.length) break;
        const position = start + note.start - bar.start;
        if (position >= until) break;
        if (position >= from) play(note, track, position);
      }
    }
  }
}
