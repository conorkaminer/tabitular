import { partIndexAt, playbackSequence, scheduleWindow } from '../core/sequence.mjs';
import { tempoTimeline } from '../core/tempo.mjs';
import type { Note, Session, Track } from '../session';
import { $, error } from '../ui/dom';
import { createOutput } from './output';

const time = (seconds: number) =>
  Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');

type Cursor = (bar: number, fraction: number, playing: boolean) => void;

export function createTransport(state: Session, moveCursor: Cursor, signal: AbortSignal) {
  const output = createOutput(state);
  let sequence: ReturnType<typeof playbackSequence>['sequence'] = [];
  let timeline: ReturnType<typeof tempoTimeline>;
  let end = 0;
  let playing = false;
  let loading = false;
  let requestId = 0;
  let position = 0;
  let scheduled = 0;
  let startTime = 0;
  let playbackTrack: number | null = null;
  let playbackStart = 0;
  let rewind = false;

  function update() {
    if (!sequence.length) return;
    $('seek').value = String(position);
    $('clock').textContent = time(timeline.seconds(position));
    const part = sequence[partIndexAt(sequence, position)];
    moveCursor(part.i, (position - part.start) / part.bar.length, playing);
  }

  function refreshTempo() {
    timeline = tempoTimeline(state.song, sequence);
    $('duration').textContent = time(timeline.seconds(end));
  }

  function setSong() {
    ({ sequence, end } = playbackSequence(state.song.bars));
    $('seek').max = String(end);
    refreshTempo();
    playbackStart = Math.min(playbackStart, end);
  }

  function playButton() {
    $('play').textContent = loading ? 'Loading…' : playing ? 'Ⅱ Pause' : '▶ Play';
    $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }

  function current() {
    return playing ? Math.min(end, timeline.position(output.time - startTime)) : position;
  }

  function pause() {
    const resume = playing;
    position = current();
    requestId++;
    if (loading) $('bank-status').textContent = 'Loading cancelled';
    playing = loading = false;
    output.silence();
    playButton();
    return resume;
  }

  function stop() {
    pause();
    playbackTrack = null;
    position = 0;
    update();
  }

  function seek(target: number) {
    const resume = pause();
    position = target;
    if (resume) start();
    update();
  }

  async function start() {
    if (!state.song || loading || signal.aborted) return;
    const request = ++requestId;
    try {
      await output.resume();
      if (request !== requestId) return;
      const samples = $('output').value === 'soundbank';
      if (samples) {
        loading = true;
        playButton();
        $('bank-status').textContent = 'Loading instrument samples…';
      }
      await output.prepare(samples);
      if (request !== requestId) return;
      if (samples) $('bank-status').textContent = 'FluidR3 · samples ready';
      loading = false;
      $('error').hidden = true;
      if (position >= end) position = 0;
      scheduled = position;
      startTime = output.time - timeline.seconds(position);
      playing = true;
      playButton();
    } catch (e) {
      if (request !== requestId) return;
      playing = loading = false;
      playButton();
      $('bank-status').textContent = 'Samples unavailable';
      error(e);
    }
  }

  async function preview(note: Note, track: Track) {
    const request = ++requestId;
    try {
      await output.resume();
      if (request !== requestId) return;
      // Load only the edited pitch. A missing sample can still use the synth.
      await output
        .prepare(device.value === 'soundbank', [{ ...track, notes: [note] }])
        .catch(() => {
          if (request === requestId) return output.prepare(false);
        });
      if (request === requestId) output.play(note, track, output.time, 0.32);
    } catch (e) {
      if (request === requestId) error(e);
    }
  }

  function toggle() {
    if (playing || loading) pause();
    else start();
  }

  function playNote(note: Note, track: Track, at: number) {
    const i = track.index;
    if (note.fret === '*') return;
    if (
      playbackTrack !== null
        ? playbackTrack !== i
        : state.muted[i] || (state.solo.some(Boolean) && !state.solo[i])
    )
      return;
    const seconds = timeline.seconds(at);
    const duration = note.muted
      ? 0.015625
      : timeline.seconds(Math.min(end, at + note.duration)) - seconds;
    output.play(note, track, Math.max(output.time, startTime + seconds), duration);
  }

  function tick() {
    if (!playing) return;
    position = current();
    if (position >= end) {
      if ($('loop').getAttribute('aria-pressed') === 'true') return seek(0);
      pause();
      playbackTrack = null;
      if (rewind) position = playbackStart;
    } else {
      const until = Math.min(end, timeline.position(timeline.seconds(position) + 0.12));
      scheduleWindow(sequence, state.song.tracks, scheduled, until, playNote);
      scheduled = until;
    }
    update();
  }

  function playFromCursor(selectedOnly: boolean, time?: number) {
    pause();
    playbackTrack = selectedOnly ? state.selected : null;
    const part = sequence.find((x) => x.i === state.editMeasure);
    playbackStart = part.start + (time === undefined ? 0 : time - part.bar.start);
    position = playbackStart;
    update();
    start();
  }

  const device = $('output');
  let outputs: MIDIOutput[] = [];
  device.onchange = async () => {
    const resume = pause();
    if (device.value === 'connect') {
      try {
        if (!navigator.requestMIDIAccess)
          throw Error(
            'Web MIDI requires a compatible browser such as Chrome. Built-in playback is available.',
          );
        const access = await navigator.requestMIDIAccess();
        if (signal.aborted) return;
        outputs = [...access.outputs.values()];
        for (const output of outputs) {
          if (![...device.options].some((o) => o.value === output.id))
            device.add(new Option(output.name, output.id));
        }
        if (!outputs.length) throw Error('No MIDI output devices found.');
        device.value = outputs[0].id;
      } catch (e) {
        if (signal.aborted) return;
        device.value = 'synth';
        error(e);
      }
    }
    output.setMidi(outputs.find((o) => o.id === device.value) ?? null);
    if (resume) start();
  };
  $('play').onclick = toggle;
  $('stop').onclick = stop;
  $('seek').oninput = () => seek(+$('seek').value);
  $('loop').onclick = () => {
    const b = $('loop');
    b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
  };
  const timer = setInterval(tick, 25);
  signal.addEventListener('abort', () => {
    requestId++;
    clearInterval(timer);
    output.dispose();
  });

  return {
    setSong,
    preview,
    start,
    pause,
    stop,
    toggle,
    update,
    playFromCursor,
    refreshTempo,
    seekMeasure(i: number) {
      seek(sequence.find((part) => part.i === i).start);
    },
    changeTempo() {
      refreshTempo();
      seek(position);
    },
    remix() {
      output.silence();
      scheduled = position;
    },
    toggleRewind() {
      rewind = !rewind;
      return rewind;
    },
    stopFromKeyboard() {
      stop();
      if (rewind) seek(playbackStart);
    },
  };
}
export type Transport = ReturnType<typeof createTransport>;
