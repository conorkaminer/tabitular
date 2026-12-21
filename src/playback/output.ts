import { BANKS, defaultBank, programAt, SoundbankPlayer } from '../../static/soundbanks.mjs';
import type { Note, Session, Track } from '../session';

export function createOutput(state: Session) {
  let ctx: AudioContext;
  let soundbankPlayer: SoundbankPlayer;
  let midiOut: MIDIOutput | null = null;
  let samples = false;
  const voices = new Set<AudioScheduledSourceNode>();
  const midiPrograms = new Map<number, number>();

  async function resume() {
    ctx ??= new AudioContext();
    await ctx.resume();
  }

  async function prepare(useSamples: boolean) {
    samples = useSamples;
    if (!samples) return;
    soundbankPlayer ??= new SoundbankPlayer(ctx);
    await soundbankPlayer.prepare(state.song.tracks, state.bankChoices);
  }

  function silence() {
    midiPrograms.clear();
    soundbankPlayer?.stop();
    for (const v of voices) {
      try {
        v.stop();
      } catch {}
    }
    voices.clear();
    if (midiOut) {
      // Some Web MIDI implementations omit the pending-message queue API.
      if ('clear' in midiOut && typeof midiOut.clear === 'function') midiOut.clear();
      for (let ch = 0; ch < 16; ch++) midiOut.send([0xb0 | ch, 123, 0]);
    }
  }

  function play(n: Note, t: Track, when: number, duration: number) {
    const { bankChoices, gains } = state;
    const i = t.index;
    if (midiOut) {
      const ch = t.drums ? 9 : i + (i >= 9 ? 1 : 0),
        stamp = performance.now() + Math.max(0, when - ctx.currentTime) * 1000;
      const pitch = Math.max(0, Math.min(127, n.pitch));
      const program = BANKS[bankChoices[i]]?.program ?? programAt(t, n.start);
      if (midiPrograms.get(ch) !== program) {
        midiOut.send([0xc0 | ch, program], stamp);
        midiPrograms.set(ch, program);
      }
      midiOut.send([0x90 | ch, pitch, Math.round(gains[i] * 100)], stamp);
      midiOut.send([0x80 | ch, pitch, 0], stamp + duration * 1000);
      return;
    }
    if (
      samples &&
      soundbankPlayer?.play(
        bankChoices[i] || defaultBank(t, n.start),
        n.pitch,
        when,
        duration,
        gains[i],
        (t.pan - 64) / 64,
        Boolean(n.muted),
        i,
      )
    )
      return;

    synth(n, t.drums, when, duration, gains[i] * 0.14);
  }

  function synth(n: Note, drums: boolean, when: number, duration: number, gain: number) {
    const amp = ctx.createGain();
    amp.connect(ctx.destination);
    let source;
    if (drums) {
      const length = Math.min(duration, 0.16),
        buf = ctx.createBuffer(1, Math.max(1, Math.ceil(ctx.sampleRate * length)), ctx.sampleRate),
        a = buf.getChannelData(0);
      for (let k = 0; k < a.length; k++)
        a[k] = (Math.random() * 2 - 1) * Math.exp((-k / a.length) * 6);
      source = ctx.createBufferSource();
      source.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = n.pitch < 42 ? 'lowpass' : 'highpass';
      filter.frequency.value = n.pitch < 42 ? 180 : 6000;
      source.connect(filter);
      filter.connect(amp);
      duration = length;
    } else {
      source = ctx.createOscillator();
      source.type = 'triangle';
      source.frequency.value = 440 * 2 ** ((n.pitch - 69) / 12);
      source.connect(amp);
    }
    duration = Math.max(0.02, duration);
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(gain, when + 0.004);
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain * 0.15), when + duration * 0.8);
    amp.gain.linearRampToValueAtTime(0, when + duration);
    source.start(when);
    source.stop(when + duration + 0.01);
    voices.add(source);
    source.onended = () => {
      source.disconnect();
      amp.disconnect();
      voices.delete(source);
    };
  }

  return {
    resume,
    prepare,
    play,
    silence,
    get time() {
      return ctx.currentTime;
    },
    setMidi(device: MIDIOutput | null) {
      midiOut = device;
    },
    dispose() {
      silence();
      void ctx?.close();
    },
  };
}
