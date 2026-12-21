import { firstAtOrAfter } from './sequence.mjs';

// Tempo is global, even though TabIt stores changes on individual tracks.
export function tempoChanges(song) {
  return song.tracks
    .flatMap((track, trackIndex) =>
      (track.changes ?? [])
        .filter((c) => c.effect === 3 && c.value > 0)
        .map((c) => ({ ...c, trackIndex })),
    )
    .sort((a, b) => a.start - b.start || a.trackIndex - b.trackIndex);
}
// Presentation only: keep every underlying event for playback, editing and export.
export function tempoMarkings(song) {
  const byTime = new Map(
    tempoChanges(song).map((c) => [c.start, { start: c.start, value: c.value }]),
  );
  const changes = [];
  let bpm = song.tempo;
  for (const c of byTime.values())
    if (c.value !== bpm) {
      changes.push(c);
      bpm = c.value;
    }
  const markings = [];
  for (let i = 0; i < changes.length; ) {
    let end = i,
      direction = 0;
    while (end + 1 < changes.length) {
      const a = changes[end],
        b = changes[end + 1],
        step = b.value - a.value;
      // Closely spaced, modest steps indicate a gradual change. Large jumps
      // and pauses remain individual markings, even in the same direction.
      if (
        b.start - a.start > 4 ||
        Math.abs(step) > Math.max(10, Math.min(a.value, b.value) * 0.2) ||
        (direction && Math.sign(step) !== direction)
      )
        break;
      direction = Math.sign(step);
      end++;
    }
    if (end - i >= 2) {
      markings.push({ ...changes[i], end: changes[end].start, endValue: changes[end].value });
      i = end + 1;
    } else {
      markings.push(changes[i]);
      i++;
    }
  }
  return markings;
}
export function tempoMarkingsSvg(markings, bar, width) {
  const barEnd = bar.start + bar.length,
    x = (time) => 30 + ((time - bar.start) / bar.length) * (width - 40);
  return markings
    .flatMap((mark) => {
      if (mark.end === undefined) {
        if (mark.start < bar.start || mark.start >= barEnd) return [];
        const label = `♩=${mark.value}`;
        return [
          `<text class="tempo-mark" x="${Math.min(x(mark.start), width - label.length * 5.4 - 4)}" y="25" font-size="9">${label}</text>`,
        ];
      }
      if (mark.start >= barEnd || mark.end < bar.start) return [];
      const startsHere = mark.start >= bar.start,
        endsHere = mark.end < barEnd;
      const label =
        startsHere && endsHere
          ? `♩=${mark.value} → ${mark.endValue}`
          : startsHere
            ? `♩=${mark.value} →`
            : endsHere
              ? `→ ♩=${mark.endValue}`
              : '→';
      const left = startsHere ? x(mark.start) : 20,
        right = endsHere ? x(mark.end) : width - 4;
      const labelX = Math.max(
        20,
        Math.min(
          endsHere && !startsHere ? right - label.length * 5.4 : left,
          width - label.length * 5.4 - 4,
        ),
      );
      return [
        `<g class="tempo-ramp"><title>Gradual tempo ${mark.value} to ${mark.endValue} BPM</title><text x="${labelX}" y="25" font-size="9">${label}</text><path d="M ${left} 29 H ${right}" fill="none" stroke="#9aa191" stroke-dasharray="2 3"/></g>`,
      ];
    })
    .join('');
}
export function tempoTimeline(song, sequence) {
  const events = [{ start: 0, value: song.tempo }];
  const changes = tempoChanges(song);
  for (const { bar, start } of sequence) {
    for (let i = firstAtOrAfter(changes, bar.start); i < changes.length; i++) {
      const change = changes[i];
      if (change.start >= bar.start + bar.length) break;
      events.push({ start: start + change.start - bar.start, value: change.value });
    }
  }
  events.sort((a, b) => a.start - b.start);
  const segments = [];
  let seconds = 0,
    previous = 0,
    bpm = song.tempo;
  for (const event of events) {
    seconds += ((event.start - previous) * 15) / bpm;
    segments.push({ ...event, seconds });
    previous = event.start;
    bpm = event.value;
  }
  const at = (value, key) => {
    let result = segments[0];
    for (const segment of segments) {
      if (segment[key] > value) break;
      result = segment;
    }
    return result;
  };
  return {
    seconds(position) {
      const s = at(position, 'start');
      return s.seconds + ((position - s.start) * 15) / s.value;
    },
    position(seconds) {
      const s = at(seconds, 'seconds');
      return s.start + ((seconds - s.seconds) * s.value) / 15;
    },
    bpm(position) {
      return at(position, 'start').value;
    },
  };
}
