// @ts-nocheck
// DOM interaction controller retained during the React UI migration.
import {
  stepAt,
  replaceNotes,
  readNotes,
  moveNote,
  shiftNotes,
  barFor,
} from '../static/keyboard.mjs';
import { EditHistory } from '../static/history.mjs';
import {
  DRUMS,
  newDraft,
  fromSong,
  measureGrid,
  toSong,
  parseFret,
  enableTriplets,
  gridColumns,
  addTrack,
  changeMeasure,
  shiftBars,
  clearTrackEffects,
  removeTrack,
} from '../static/editor.mjs';
import { BANKS, programAt, defaultBank, SoundbankPlayer } from '../static/soundbanks.mjs';
import { parse, createTbt } from './core/tabit.mjs';
import { tempoTimeline, tempoChanges, tempoMarkings, tempoMarkingsSvg } from './core/tempo.mjs';
import { midi } from './core/midi.mjs';
import { trackTextSvg } from './core/track-text.mjs';
import { loadExample } from './core/sample.mjs';
export function initializeApp() {
  const $ = (id) => document.getElementById(id);
  function focusedTitle(label) {
    return label + ' (Enter when focused)';
  }
  let song,
    selected = 0,
    playing = false,
    position = 0,
    ctx,
    origin = 0,
    scheduled = 0,
    voices = [],
    muted = [],
    solo = [],
    gains = [],
    sequence = [],
    end = 0,
    midiOut = null,
    outputs = [],
    bankChoices = [],
    soundbankPlayer,
    loading = false,
    playRequest = 0,
    draft = null,
    editMeasure = 0;
  let timeline;
  const history = new EditHistory();
  let restoringHistory = false;
  const noteName = (n) =>
    ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][((n % 12) + 12) % 12];
  const instrument = (t) =>
    BANKS[bankChoices[t.index] || defaultBank(t)]?.label || 'MIDI instrument ' + (t.program + 1);
  const time = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  function error(e) {
    $('error').textContent = e.message || e;
    $('error').hidden = false;
  }
  async function load(data, name) {
    try {
      const s = await parse(data, name, true);
      draft = fromSong(s);
      $('edit-resolution').value = '1';
      editMeasure = 0;
      setup(toSong(draft));
      history.reset();
      persistDraft();
      $('export').disabled = false;
    } catch (e) {
      error(e);
    }
  }
  function setup(s) {
    anchor = null;
    stop();
    song = s;
    bankChoices = s.tracks.map(() => null);
    selected = 0;
    muted = s.tracks.map(() => false);
    solo = s.tracks.map(() => false);
    gains = s.tracks.map((t) => t.volume / 127);
    $('error').hidden = true;
    $('empty').hidden = true;
    $('workspace').hidden = false;
    document.body.classList.add('workspace-open');
    $('title').textContent = s.title || s.filename.replace(/\.tbt$/i, '');
    $('subtitle').textContent = [
      s.artist ||
        (draft?.source
          ? 'Editing your .tbt file'
          : draft
            ? 'Your new composition'
            : 'From your .tbt collection'),
      s.bars.length + ' measures',
      s.tracks.length + ' tracks',
    ].join('  ·  ');
    $('tempo').value = s.tempo;
    $('track-count').textContent = String(s.tracks.length).padStart(2, '0');
    $('notice').textContent = [
      draft
        ? 'Local FluidR3 samples · Your notes, tuning, tempo and instrument choices are included in .tbt and MIDI downloads. '
        : 'Local FluidR3 samples · Sound choices affect playback; MIDI export keeps the file’s original instruments. ',
      ...s.warnings,
    ].join(' ');
    sequence = [];
    let begin = 0;
    end = 0;
    s.bars.forEach((bar, i) => {
      if (bar.flags & 2) begin = i;
      sequence.push({ bar, i, start: end });
      end += bar.length;
      if (bar.flags & 4)
        for (let r = 1; r < bar.repeats; r++)
          for (let j = begin; j <= i; j++) {
            sequence.push({ bar: s.bars[j], i: j, start: end });
            end += s.bars[j].length;
          }
    });
    timeline = tempoTimeline(song, sequence);
    $('seek').max = end;
    renderTracks();
    renderScore();
    update();
  }
  const inlineTracks = window.matchMedia('(min-width: 541px)');
  function positionTracks() {
    const score = $('score');
    const footer = $('workspace').querySelector('.band-footer');
    if (inlineTracks.matches) {
      $('band-panel').parentElement.append(score, footer);
      score.prepend($('tracks'));
    } else {
      $('band-panel').querySelector('.band-heading').after($('tracks'));
      $('band-panel').append(footer);
      $('workspace').querySelector('.view-menu').after(score);
    }
  }
  inlineTracks.addEventListener('change', positionTracks);
  positionTracks();

  function renderTracks() {
    $('tracks').replaceChildren();
    song.tracks.forEach((t, i) => {
      const el = document.createElement('div');
      el.className = 'track' + (i === selected ? ' selected' : '');
      el.style.gridRow = String(i + 1);
      el.tabIndex = 0;
      el.title = focusedTitle('Select ' + instrument(t) + ' ' + (i + 1));
      el.setAttribute('aria-pressed', String(i === selected));
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', 'Select ' + instrument(t) + ' ' + (i + 1));
      el.innerHTML = `<div class="track-top"><span class="track-num">0${i + 1}</span><strong>${instrument(t)} ${i + 1}</strong></div><small>${t.strings} strings · ${t.drums ? 'Percussion' : t.pitches.map(noteName).join(' ')}</small><button class="${muted[i] ? 'on' : ''}" title="Mute track ${i + 1} (Enter when focused)" aria-label="Mute track ${i + 1}">M</button><button class="${solo[i] ? 'on' : ''}" title="Solo track ${i + 1} (Enter when focused)" aria-label="Solo track ${i + 1}">S</button><input aria-label="Volume track ${i + 1}" type="range" min="0" max="1" step="0.01" value="${gains[i]}">`;
      const select = () => {
        selected = i;
        renderTracks();
        renderScore();
        update();
      };
      el.onclick = select;
      el.onkeydown = (e) => {
        if (e.target === el && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          select();
        }
      };
      el.querySelectorAll('button').forEach(
        (b, j) =>
          (b.onclick = (e) => {
            e.stopPropagation();
            (j ? solo : muted)[i] = !(j ? solo : muted)[i];
            silence();
            scheduled = position;
            renderTracks();
          }),
      );
      const remove = document.createElement('button');
      remove.className = 'remove-track';
      remove.setAttribute('aria-label', 'Remove track ' + (i + 1));
      remove.title =
        draft?.tracks.length <= 1
          ? 'Keep at least one track'
          : focusedTitle('Remove ' + instrument(t) + ' ' + (i + 1));
      remove.disabled = !draft || draft.tracks.length <= 1;
      remove.innerHTML =
        '<img class="control-icon" src="icons/remix/delete-bin-line.svg" alt="" aria-hidden="true">';
      remove.onclick = (e) => {
        e.stopPropagation();
        editStructure(() => {
          removeTrack(draft, i);
          muted.splice(i, 1);
          solo.splice(i, 1);
          gains.splice(i, 1);
          bankChoices.splice(i, 1);
          if (selected > i) selected--;
          else if (selected === i) selected = Math.min(i, draft.tracks.length - 1);
        });
      };
      el.querySelector('.track-top').append(remove);
      const label = document.createElement('label');
      label.className = 'sound-label';
      label.textContent = 'SOUND';
      const selectBank = document.createElement('select');
      selectBank.className = 'sound-select';
      selectBank.setAttribute('aria-label', 'Sound for track ' + (i + 1));
      const original = document.createElement('option');
      original.value = '';
      original.textContent = 'From file · ' + (BANKS[defaultBank(t)]?.label || 'Basic synth');
      selectBank.append(original);
      for (const [name, bank] of Object.entries(BANKS)) {
        if (Boolean(bank.drums) !== t.drums) continue;
        const option = document.createElement('option');
        option.value = name;
        option.textContent = bank.label;
        selectBank.append(option);
      }
      selectBank.value = bankChoices[i] || '';
      selectBank.onclick = (e) => e.stopPropagation();
      selectBank.onkeydown = (e) => e.stopPropagation();
      selectBank.onchange = () => {
        const resume = playing;
        position = current();
        playing = false;
        playRequest++;
        loading = false;
        silence();
        bankChoices[i] = selectBank.value || null;
        if (draft) {
          draft.tracks[i].program = BANKS[bankChoices[i]]?.program ?? draft.tracks[i].program;
          song.tracks[i].program = draft.tracks[i].program;
          persistDraft();
        }
        renderTracks();
        renderScore();
        $('play').textContent = '▶ Play';
        $('play').setAttribute('aria-label', 'Play');
        if (resume) start();
      };
      label.append(selectBank);
      el.append(label);
      el.querySelector('input').onclick = (e) => e.stopPropagation();
      el.querySelector('input').oninput = (e) => (gains[i] = +e.target.value);
      $('tracks').append(el);
    });
  }
  function renderScore(refreshEditor = true) {
    const grid = $('note-grid'),
      score = $('score');
    grid.hidden = !draft;
    $('editor').hidden = !draft;
    $('save-tbt').hidden = !draft;
    if (draft && refreshEditor) renderEditor();
    grid.remove();
    if (!draft) score.after(grid);
    const zoom = +$('zoom').value / 100;
    $('tuning').textContent =
      song.tracks.length + (song.tracks.length === 1 ? ' track' : ' tracks') + ' · bars aligned';
    score.replaceChildren(...(inlineTracks.matches ? [$('tracks')] : []));
    const tempoLabels = tempoMarkings(song);
    const widths = song.bars.map((bar) =>
      Math.max(
        200,
        ...song.tracks.map((t) => {
          const slots = new Set([
            0,
            ...[...t.notes, ...(t.texts ?? [])]
              .filter((n) => n.start >= bar.start && n.start < bar.start + bar.length)
              .map((n) => n.start - bar.start),
          ]);
          return slots.size * 32 + 40;
        }),
      ),
    );
    if (draft)
      widths[editMeasure] = Math.max(
        widths[editMeasure],
        220,
        grid.querySelectorAll('tr:first-of-type th').length * 32,
      );
    song.tracks.forEach((t, trackIndex) => {
      const system = document.createElement('div');
      system.className = 'system';
      const row = document.createElement('section');
      row.className = 'score-track' + (trackIndex === selected ? ' selected' : '');
      row.style.gridRow = String(trackIndex + 1);
      row.setAttribute('aria-label', instrument(t) + ' ' + (trackIndex + 1));
      const label = document.createElement('button');
      label.className = 'score-track-label';
      label.textContent = instrument(t) + ' ' + (trackIndex + 1);
      label.title = focusedTitle('Select ' + label.textContent) + ' · PgUp/PgDn switches tracks in grid';
      label.setAttribute('aria-pressed', String(trackIndex === selected));
      label.onclick = () => {
        selected = trackIndex;
        renderTracks();
        renderScore();
        update();
      };
      row.append(label, system);
      score.append(row);
      song.bars.forEach((bar, i) => {
        const m = document.createElement('div');
        m.className = 'measure';
        m.dataset.bar = i;
        m.dataset.track = trackIndex;
        const w = widths[i],
          top = t.texts?.some((text) => text.line === 'top') ? 20 : 0,
          bottom = t.texts?.some((text) => text.line === 'bottom') ? 20 : 0,
          height = t.strings * 21 + 42 + top + bottom;
        m.style.width = w * zoom + 'px';
        let svg = `<svg viewBox="0 0 ${w} ${height}" role="img" aria-label="Measure ${i + 1}"><text x="0" y="14" class="num">${String(i + 1).padStart(2, '0')}${bar.flags & 2 ? '  𝄆' : ''}${bar.flags & 4 ? '  repeat ×' + bar.repeats : ''}</text>`;
        for (let j = 0; j < t.strings; j++) {
          let y = 36 + top + (t.strings - 1 - j) * 21;
          svg += `<line x1="20" x2="${w}" y1="${y}" y2="${y}" stroke="#cbd0c5"/><text x="0" y="${y + 4}" font-size="10">${t.drums ? '' : noteName(t.pitches[j])}</text>`;
        }
        for (const n of t.notes.filter(
          (n) => n.start >= bar.start && n.start < bar.start + bar.length,
        )) {
          const x = 30 + ((n.start - bar.start) / bar.length) * (w - 40),
            y = 36 + top + (t.strings - 1 - n.string) * 21;
          svg += `<text class="fret" x="${x}" y="${y + 4}" text-anchor="middle">${n.fret}</text>`;
          if (n.effect)
            svg += `<text x="${x + 6}" y="${y - 6}" font-size="8">${n.effect.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</text>`;
        }
        svg += `<line class="cursor" x1="30" x2="30" y1="24" y2="${height - 12}" visibility="hidden"/></svg>`;
        svg = svg.replace('</svg>', tempoMarkingsSvg(tempoLabels, bar, w) + '</svg>');
        svg = svg.replace(
          '</svg>',
          trackTextSvg(t, bar, w, 40, 36 + top + t.strings * 21 + 4) + '</svg>',
        );
        m.innerHTML = svg;
        m.querySelector('svg').setAttribute(
          'aria-label',
          instrument(t) + ' ' + (trackIndex + 1) + ', measure ' + (i + 1),
        );
        m.onclick = (e) => {
          if (e.target.closest('input,button,select')) return;
          if (draft && (editMeasure !== i || selected !== trackIndex)) {
            selected = trackIndex;
            editMeasure = i;
            renderTracks();
            renderScore();
          }
          seek(sequence.find((x) => x.i === i).start);
        };
        system.append(m);
        if (draft && trackIndex === selected && i === editMeasure) {
          m.classList.add('editing');
          m.querySelector('svg').classList.add('editing-score');
          m.append(grid);
        }
      });
    });
  }
  function current() {
    return playing
      ? Math.min(end, timeline.position(timeline.seconds(origin) + ctx.currentTime - scheduledAt))
      : position;
  }
  let scheduledAt = 0;
  const midiPrograms = new Map();
  function silence() {
    midiPrograms.clear();
    soundbankPlayer?.stop();
    for (const v of voices) {
      try {
        v.stop();
      } catch {}
    }
    voices = [];
    if (midiOut) {
      midiOut.clear();
      for (let ch = 0; ch < 16; ch++) midiOut.send([0xb0 | ch, 123, 0]);
    }
  }
  function stop() {
    playbackTrack = null;
    playRequest++;
    loading = false;
    playing = false;
    position = 0;
    silence();
    $('play').textContent = '▶ Play';
    $('play').setAttribute('aria-label', 'Play');
    if (song) update();
  }
  function seek(p) {
    const was = playing;
    playRequest++;
    loading = false;
    playing = false;
    silence();
    position = +p;
    scheduled = position;
    if (was) start();
    update();
  }
  async function start() {
    if (!song || loading) return;
    const request = ++playRequest;
    try {
      ctx ||= new AudioContext();
      await ctx.resume();
      if (request !== playRequest) return;
      if ($('output').value === 'soundbank') {
        loading = true;
        $('play').textContent = 'Loading…';
        $('bank-status').textContent = 'Loading instrument samples…';
        soundbankPlayer ||= new SoundbankPlayer(ctx);
        await soundbankPlayer.prepare(song.tracks, bankChoices);
        if (request !== playRequest) return;
        $('bank-status').textContent = 'FluidR3 · samples ready';
      }
      loading = false;
      $('error').hidden = true;
      if (position >= end) position = 0;
      origin = position;
      scheduled = position;
      scheduledAt = ctx.currentTime;
      playing = true;
      $('play').textContent = 'Ⅱ Pause';
      $('play').setAttribute('aria-label', 'Pause');
    } catch (e) {
      if (request !== playRequest) return;
      loading = false;
      playing = false;
      $('play').textContent = '▶ Play';
      $('play').setAttribute('aria-label', 'Play');
      $('bank-status').textContent = 'Samples unavailable';
      error(e);
    }
  }
  function toggle() {
    if (loading) {
      playRequest++;
      loading = false;
      $('play').textContent = '▶ Play';
      $('play').setAttribute('aria-label', 'Play');
      $('bank-status').textContent = 'Loading cancelled';
      return;
    }
    if (playing) {
      position = current();
      playing = false;
      silence();
      $('play').textContent = '▶ Play';
      $('play').setAttribute('aria-label', 'Play');
    } else start();
  }
  function playNote(n, t, when, duration) {
    const i = t.index;
    if (playbackTrack !== null && playbackTrack !== i) return;
    if (
      (playbackTrack === null && (muted[i] || (solo.some(Boolean) && !solo[i]))) ||
      n.fret === '*'
    )
      return;
    const gain = gains[i] * 0.14;
    if (midiOut) {
      let ch = t.drums ? 9 : i + (i >= 9 ? 1 : 0),
        stamp = performance.now() + Math.max(0, when - ctx.currentTime) * 1000;
      let pitch = Math.max(0, Math.min(127, n.pitch));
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
      $('output').value === 'soundbank' &&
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
    const amp = ctx.createGain();
    amp.connect(ctx.destination);
    let source;
    if (t.drums) {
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
      source.type = t.program >= 32 && t.program <= 39 ? 'triangle' : 'triangle';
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
    voices.push(source);
    source.onended = () => {
      source.disconnect();
      amp.disconnect();
      voices = voices.filter((v) => v !== source);
    };
  }
  function tick() {
    if (!playing) return;
    position = current();
    if (position >= end) {
      if ($('loop').getAttribute('aria-pressed') === 'true') {
        seek(0);
      } else {
        playing = false;
        playbackTrack = null;
        if (rewind) position = playbackStart;
        silence();
        $('play').textContent = '▶ Play';
        $('play').setAttribute('aria-label', 'Play');
      }
      update();
      return;
    }
    const until = Math.min(end, timeline.position(timeline.seconds(position) + 0.12));
    for (const part of sequence) {
      if (part.start + part.bar.length < scheduled || part.start > until) continue;
      for (const t of song.tracks)
        for (const n of t.notes) {
          if (n.start < part.bar.start || n.start >= part.bar.start + part.bar.length) continue;
          const p = part.start + n.start - part.bar.start;
          if (p >= scheduled && p < until) {
            const when = Math.max(
              ctx.currentTime,
              scheduledAt + timeline.seconds(p) - timeline.seconds(origin),
            );
            playNote(
              n,
              t,
              when,
              n.muted
                ? 0.015625
                : timeline.seconds(Math.min(end, p + n.duration)) - timeline.seconds(p),
            );
          }
        }
    }
    scheduled = until;
    update();
  }
  let lastBar = -1;
  function update() {
    if (!song) return;
    $('seek').value = position;
    $('clock').textContent = time(timeline.seconds(position));
    $('duration').textContent = time(timeline.seconds(end));
    const part =
      sequence.find((x) => position >= x.start && position < x.start + x.bar.length) ||
      sequence.at(-1);
    document.querySelectorAll('.measure').forEach((el) => {
      const active = +el.dataset.bar === part.i;
      el.classList.toggle('active', active);
      const line = el.querySelector('.cursor');
      line.setAttribute('visibility', active ? 'visible' : 'hidden');
      if (active) {
        let w = el.querySelector('svg').viewBox.baseVal.width,
          x = 30 + ((position - part.start) / part.bar.length) * (w - 40);
        line.setAttribute('x1', x);
        line.setAttribute('x2', x);
        if (playing && lastBar !== part.i && +el.dataset.track === 0) {
          const score = $('score'),
            panelWidth = inlineTracks.matches ? $('tracks').firstElementChild.offsetWidth : 0,
            left = el.offsetLeft - panelWidth;
          if (
            left < score.scrollLeft ||
            el.offsetLeft + el.offsetWidth > score.scrollLeft + score.clientWidth
          )
            score.scrollTo({ left, behavior: 'smooth' });
        }
      }
    });
    lastBar = part.i;
  }
  $('file').onchange = async (e) => {
    const f = e.target.files[0];
    if (f) await load(await f.arrayBuffer(), f.name);
    e.target.value = '';
  };
  $('sample').onclick = async () => {
    try {
      const s = await loadExample();
      draft = fromSong(s);
      $('edit-resolution').value = '1';
      editMeasure = 0;
      setup(toSong(draft));
      history.reset();
      persistDraft();
      $('export').disabled = false;
    } catch (e) {
      error(e);
    }
  };
  $('play').onclick = toggle;
  $('stop').onclick = stop;
  $('seek').oninput = (e) => seek(+e.target.value);
  $('tempo').onchange = () => {
    let v = +$('tempo').value;
    $('tempo').value = Math.max(30, Math.min(500, v || song.tempo));
    if (draft) {
      draft.tempo = +$('tempo').value;
      song.tempo = draft.tempo;
      persistDraft();
    }
    timeline = tempoTimeline(song, sequence);
    seek(position);
  };
  $('loop').onclick = () => {
    const b = $('loop');
    b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true');
  };
  $('export').onclick = async () => {
    try {
      const bytes = midi(draft ? await parse(await draftBytes(), song.filename) : song);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/midi' })),
        a = document.createElement('a');
      a.href = url;
      a.download = song.filename.replace(/\.tbt$/i, '') + '.mid';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      error(e);
    }
  };
  $('output').onchange = async (e) => {
    const resume = playing;
    position = current();
    playing = false;
    playRequest++;
    loading = false;
    silence();
    $('play').textContent = '▶ Play';
    $('play').setAttribute('aria-label', 'Play');
    if (e.target.value === 'connect') {
      try {
        if (!navigator.requestMIDIAccess)
          throw Error(
            'Web MIDI requires a compatible browser such as Chrome. Built-in playback is available.',
          );
        const access = await navigator.requestMIDIAccess();
        outputs = [...access.outputs.values()];
        for (const output of outputs) {
          const o = document.createElement('option');
          o.value = output.id;
          o.textContent = output.name;
          $('output').append(o);
        }
        if (!outputs.length) throw Error('No MIDI output devices found.');
        $('output').value = outputs[0].id;
        midiOut = outputs[0];
      } catch (e) {
        midiOut = null;
        $('output').value = 'synth';
        error(e);
      }
    } else midiOut = outputs.find((o) => o.id === e.target.value) || null;
    if (resume) start();
  };
  let anchor = null,
    clipboard = null,
    playbackTrack = null,
    rewind = false,
    playbackStart = 0;
  const cells = () => [...$('note-grid').querySelectorAll('[data-string]')];
  const cursor = (el) => ({ string: +el.dataset.string, time: +el.dataset.time, track: selected });
  function focusCell(string, time) {
    const row = cells().filter((el) => +el.dataset.string === string);
    const next = row.reduce(
      (best, el) =>
        !best || Math.abs(+el.dataset.time - time) < Math.abs(+best.dataset.time - time)
          ? el
          : best,
      null,
    );
    next?.focus();
    next?.select?.();
    return next;
  }
  function region(point) {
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
  function highlight(point) {
    const r = region(point);
    for (const el of cells())
      el.classList.toggle(
        'range',
        !!anchor &&
          +el.dataset.string >= r.low &&
          +el.dataset.string <= r.high &&
          +el.dataset.time >= r.from &&
          +el.dataset.time <= r.to,
      );
  }
  document.addEventListener('pointerdown', () => {
    if (anchor) {
      anchor = null;
      for (const el of cells()) el.classList.remove('range');
    }
  });
  function editRange(point, key) {
    const r = region(point),
      copied = [];
    if (key === 'v') {
      if (!clipboard) return;
      const writes = clipboard.map(({ row, index, data, drums }) => {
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
      return;
    }
    for (let i = r.first; i <= r.last; i++) {
      const track = draft.tracks[i],
        start = stepAt(track, r.from),
        end = Math.min(track.grid[0].length, stepAt(track, r.to) + 1);
      for (let s = r.low; s <= r.high && s < track.grid.length; s++) {
        if (start >= end) continue;
        if (key !== ' ')
          copied.push({
            row: r.first !== r.last ? s : s - Math.min(r.high, track.grid.length - 1),
            index: i - r.first,
            data: readNotes(track, s, start, end),
            drums: track.drums,
          });
        if (key !== 'c') replaceNotes(track, s, start, Array(end - start).fill(null));
      }
    }
    if (key !== ' ') {
      clipboard = copied;
      clipboard.multi = r.first !== r.last;
    }
  }
  const clipboardText=()=>clipboard.map((item)=>item.data.values.join('\t')).join('\n');
  function handleClipboard(e) {
    const point = cursor(e.currentTarget);
    if (e.type === 'paste' && (!clipboard || e.clipboardData.getData('text/plain')!==clipboardText())) return;
    e.preventDefault();
    try {
      history.context(historyState());
      editRange(point, { copy: 'c', cut: 'x', paste: 'v' }[e.type]);
      if (e.type !== 'paste')
        e.clipboardData.setData(
          'text/plain',
          clipboardText(),
        );
      if (e.type === 'copy') return;
      anchor = null;
      stop();
      song = toSong(draft);
      renderScore();
      persistDraft();
      focusCell(point.string, point.time);
      $('error').hidden = true;
    } catch (err) {
      error(err);
    }
  }
  function gridKey(e, columns, column, spacing) {
    if (e.altKey || e.isComposing || e.defaultPrevented) return;
    const key = e.key.toLowerCase(),
      ctrl = e.ctrlKey || e.metaKey,
      el = e.currentTarget;
    const point = cursor(el),
      track = draft.tracks[selected],
      { step, time: at } = columns[column];
    let { string } = point,
      target = at,
      index = selected,
      bar = editMeasure;
    const direction = ['arrowleft', 'arrowup', 'pageup', 'delete'].includes(key) ? -1 : 1;
    const horizontal = ['arrowleft', 'arrowright', 'enter'].includes(key);
    const vertical = ['arrowup', 'arrowdown'].includes(key);
    const page = ['pageup', 'pagedown'].includes(key);
    if (horizontal || (vertical && !ctrl) || page || (ctrl && ['home', 'end'].includes(key))) {
      e.preventDefault();
      if (e.shiftKey) anchor ??= point;
      else anchor = null;
      if (key === 'pagedown' && e.shiftKey) anchor.all = true;
      else if (page) index += direction;
      else if (vertical) string += track.drums ? direction : -direction;
      else if (ctrl && !horizontal) {
        target =
          key === 'home'
            ? 0
            : Math.max(
                0,
                ...track.grid.map((row) => {
                  const last = row.findLastIndex((v) => v != null);
                  return track.times?.[last] ?? last;
                }),
              );
        bar = barFor(draft, target);
      } else if (ctrl || !columns[column + direction]) {
        bar += direction;
        const dest = measureGrid(draft, bar);
        target = ctrl
          ? dest.start + at - measureGrid(draft, editMeasure).start
          : dest.start + (direction < 0 ? dest.length : 0);
      } else target = columns[column + direction].time;
      if (!draft.tracks[index] || bar < 0 || bar >= draft.measures) return;
      if (index !== selected || bar !== editMeasure) {
        selected = index;
        editMeasure = bar;
        string = Math.min(string, draft.tracks[index].grid.length - 1);
        renderTracks();
        renderScore();
      }
      const next = focusCell(string, target) ?? document.activeElement;
      if (next?.dataset.string !== undefined) highlight(cursor(next));
      return;
    }
    if ((ctrl && key === 't') || (!ctrl && key === 'f')) {
      e.preventDefault();
      const input = $('note-grid').querySelectorAll('input[type=number]')[column];
      input.focus();
      input.select();
      return;
    }
    if (ctrl && key === 'backspace') {
      e.preventDefault();
      history.context(historyState());
      clearTrackEffects(draft,selected,step);
      rebuildDraft();
      focusCell(string, at);
      return;
    }
    if (key === 'tab') { anchor=null;highlight(point);return; }
    if (key === 'escape') {
      anchor = null;
      highlight(point);
      el.select?.();
      return;
    }
    if (
      !(ctrl && (vertical || ['c', 'x', 'v'].includes(key))) &&
      !['insert', 'delete', ' '].includes(key)
    ) {
      if (!ctrl && /^[0-9x*]$/.test(key)) {
        anchor = null;
        highlight(point);
        if (el.tagName === 'BUTTON') {
          e.preventDefault();
          if (el.getAttribute('aria-pressed') === 'false') el.click();
          focusCell(string, at);
        } else if (!/^\d$/.test(key) || !/^\d+$/.test(el.value) || el.value.length >= el.maxLength)
          el.select();
      }
      return;
    }
    e.preventDefault();
    try {
      history.context(historyState());
      if (vertical) {
        if (!moveNote(track, string, step, -direction)) return;
        string -= direction;
      } else if (key === 'insert' || key === 'delete') {
        if (e.shiftKey) shiftBars(draft, editMeasure, at, key === 'insert', ctrl);
        else
          shiftNotes(
            draft,
            ctrl ? draft.tracks.map((_, i) => i) : [selected],
            at,
            key === 'insert',
            spacing,
          );
      } else {
        editRange(point, key);
        if (key === 'c') return;
      }
      anchor = null;
      stop();
      const previousBars = song.bars.length;
      song = toSong(draft);
      if (
        (e.shiftKey && (key === 'insert' || key === 'delete')) ||
        song.bars.length !== previousBars
      )
        rebuildDraft();
      else {
        renderScore();
        persistDraft();
      }
      focusCell(string, at);
      $('error').hidden = true;
    } catch (err) {
      error(err);
    }
  }
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.isComposing || $('new-dialog').open) return;
    const cell = e.target.closest('[data-string]'),
      key = e.key.toLowerCase();
    if (!cell && (e.target.isContentEditable || e.target.closest('input,select,textarea'))) return;
    if (e.ctrlKey || e.metaKey) {
      if (e.shiftKey) return;
      const id = { n: 'new-tab', o: 'file', s: 'save-tbt', g: 'edit-measure', m: 'tempo' }[key];
      if (!id || (!draft && !['n', 'o'].includes(key))) return;
      e.preventDefault();
      if (key === 'g' || key === 'm') {
        $(id).focus();
        $(id).select?.();
      } else if (!e.repeat) $(id).click();
    } else if (draft && ['f1', 'f5', 'f6', 'f8', 'f9'].includes(key)) {
      e.preventDefault();
      if (e.repeat) return;
      if (key === 'f1') {
        $('editor').querySelector('details').open = true;
        return;
      }
      if (key === 'f9') {
        rewind = !rewind;
        $('draft-status').textContent = 'Rewind after stop ' + (rewind ? 'on' : 'off');
        return;
      }
      if (key === 'f8') {
        stop();
        if (rewind) seek(playbackStart);
        return;
      }
      stop();
      playbackTrack = key === 'f5' ? selected : null;
      const part = sequence.find((x) => x.i === editMeasure);
      playbackStart = part.start + (cell ? +cell.dataset.time - part.bar.start : 0);
      seek(playbackStart);
      start();
    } else if (e.code === 'Space' && !e.target.closest('button,summary')) {
      e.preventDefault();
      if (!e.repeat) toggle();
    }
  });
  document.addEventListener('dragover', (e) => {
    e.preventDefault();
    document.body.classList.add('drag');
  });
  document.addEventListener('dragleave', () => document.body.classList.remove('drag'));
  document.addEventListener('drop', async (e) => {
    e.preventDefault();
    document.body.classList.remove('drag');
    const f = e.dataTransfer.files[0];
    if (f) {
      $('export').disabled = false;
      await load(await f.arrayBuffer(), f.name);
    }
  });
  setInterval(tick, 25);

  const DRAFT_KEY = 'tabit-draft-v1';
  function historyState() {
    return {
      draft,
      selected,
      editMeasure,
      resolution: $('edit-resolution').value,
      muted,
      solo,
      gains,
      bankChoices,
    };
  }
  function updateHistory() {
    $('undo').disabled = !history.canUndo;
    $('redo').disabled = !history.canRedo;
  }
  function restoreHistory(direction) {
    if (!draft) return;
    history.context(historyState());
    const state = history[direction]();
    if (!state) return;
    stop();
    ({ draft, selected, editMeasure, muted, solo, gains, bankChoices } = state);
    $('edit-resolution').value = state.resolution;
    restoringHistory = true;
    try {
      rebuildDraft();
      update();
    } finally {
      restoringHistory = false;
      updateHistory();
    }
  }
  $('undo').onclick = () => restoreHistory('undo');
  $('redo').onclick = () => restoreHistory('redo');
  // Capture navigation and mixer settings before an edit changes the document.
  for (const event of ['beforeinput', 'change', 'click'])
    document.addEventListener(
      event,
      () => {
        if (draft) history.context(historyState());
      },
      true,
    );
  document.addEventListener(
    'keydown',
    (e) => {
      if (!draft || e.isComposing || e.altKey || !(e.metaKey || e.ctrlKey) || $('new-dialog').open)
        return;
      const key = e.key.toLowerCase();
      const direction =
        key === 'z' ? (e.shiftKey ? 'redo' : 'undo') : key === 'y' && !e.shiftKey ? 'redo' : null;
      if (!direction) return;
      const target = e.target;
      if (
        target.isContentEditable ||
        target.closest('textarea') ||
        (target.matches(
          'input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])',
        ) &&
          !target.closest('#note-grid') &&
          target.id !== 'tempo')
      )
        return;
      e.preventDefault();
      const point = target.matches('[data-string]') ? cursor(target) : null;
      anchor = null;
      restoreHistory(direction);
      if (point) focusCell(point.string, point.time);
    },
    true,
  ); // Run before controls that stop keyboard events from bubbling.
  function persistDraft() {
    if (!draft) return;
    if (!restoringHistory) history.record(historyState());
    updateHistory();
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      $('draft-status').textContent = 'Draft saved in this browser · download .tbt to keep a file.';
    } catch {
      $('draft-status').textContent =
        'Browser storage unavailable. Download .tbt to keep your work.';
    }
  }
  function rebuildDraft() {
    const chosen = selected,
      oldMuted = muted,
      oldSolo = solo,
      oldGains = gains,
      oldBanks = bankChoices;
    setup(toSong(draft));
    selected = Math.min(chosen, draft.tracks.length - 1);
    muted = muted.map((v, i) => oldMuted[i] ?? v);
    solo = solo.map((v, i) => oldSolo[i] ?? v);
    gains = gains.map((v, i) => oldGains[i] ?? v);
    bankChoices = bankChoices.map((v, i) => oldBanks[i] ?? v);
    renderTracks();
    renderScore();
    persistDraft();
  }
  function renderEditor() {
    const track = draft.tracks[selected];
    editMeasure = Math.min(editMeasure, draft.measures - 1);
    $('edit-measure').replaceChildren(
      ...Array.from({ length: draft.measures }, (_, i) => {
        const o = document.createElement('option');
        o.value = i;
        o.textContent = i + 1;
        return o;
      }),
    );
    $('edit-measure').value = editMeasure;
    $('edit-tuning').disabled = track.drums;
    const base = track.kind === 'bass' ? [28, 33, 38, 43] : [40, 45, 50, 55, 59, 64];
    const standard = track.pitches.every((pitch, i) => pitch === base[i]);
    const dropD = track.pitches.every((pitch, i) => pitch === base[i] - (i === 0 ? 2 : 0));
    $('edit-tuning').value = standard ? 'standard' : dropD ? 'drop-d' : 'custom';
    $('add-track').disabled = draft.tracks.length >= 15;
    $('add-measure').disabled = $('insert-measure').disabled = draft.measures >= 256;
    $('remove-measure').disabled = draft.measures <= 1;
    $('edit-help').textContent =
      track.drums && !draft.source
        ? 'Click a string line to add or remove a drum hit in the selected measure.'
        : track.drums
          ? 'Enter MIDI drum notes 0–127 · * = stop · blank = let ring.'
          : 'Enter frets 0–99 · x = muted · * = stop · blank = let ring. Edit the selected measure directly; use Grid for finer notes.';
    const bar = measureGrid(draft, editMeasure);
    const resolution = $('edit-resolution').value.split('/').map(Number),
      spacing = resolution[0] / (resolution[1] || 1);
    const columns = gridColumns(draft, editMeasure, track, spacing);
    const table = document.createElement('table');
    const caption = document.createElement('caption');
    caption.textContent = 'Measure ' + (editMeasure + 1);
    table.append(caption);
    const head = document.createElement('tr');
    head.append(document.createElement('th'));
    for (const { time } of columns) {
      const col = time - bar.start,
        th = document.createElement('th');
      th.textContent =
        Math.abs(col / 4 - Math.round(col / 4)) < 1e-8
          ? Math.round(col / 4) + 1
          : resolution.length > 1
            ? '³'
            : Number.isInteger(col)
              ? ['', 'e', '&', 'a'][col % 4]
              : '·';
      head.append(th);
    }
    table.append(head);
    const tempoRow = document.createElement('tr'),
      tempoLabel = document.createElement('th');
    tempoLabel.textContent = 'BPM';
    tempoRow.append(tempoLabel);
    for (const { step, time } of columns) {
      const td = document.createElement('td'),
        input = document.createElement('input');
      const changes = tempoChanges(song).filter((c) => Math.abs(c.start - time) < 1e-8);
      input.type = 'number';
      input.min = '30';
      input.max = '500';
      input.step = '1';
      input.value = changes.at(-1)?.value ?? '';
      input.placeholder = '·';
      input.setAttribute(
        'aria-label',
        `Tempo at measure ${editMeasure + 1}, beat ${1 + (time - bar.start) / 4}`,
      );
      input.title = 'Song tempo change (30–500 BPM, ⌘T / Ctrl+T from grid). Clear to remove.';
      input.onchange = () => {
        try {
          const value = input.value === '' ? null : Number(input.value);
          if (value !== null && (!Number.isInteger(value) || value < 30 || value > 500))
            throw Error('Tempo change must be an integer from 30 to 500.');
          stop();
          for (const t of draft.tracks)
            t.changes = (t.changes ?? []).filter(
              (c) => c.effect !== 3 || Math.abs(c.start - time) > 1e-8,
            );
          if (value !== null)
            (track.changes ??= []).push({ space: step, start: time, effect: 3, value });
          song = toSong(draft);
          timeline = tempoTimeline(song, sequence);
          renderScore();
          update();
          persistDraft();
          $('error').hidden = true;
        } catch (e) {
          error(e);
        }
      };
      td.append(input);
      tempoRow.append(td);
    }
    table.append(tempoRow);
    const appendTextRow = (line) => {
      if (
        !(track.texts ?? []).some(
          (text) =>
            text.line === line && text.start >= bar.start && text.start < bar.start + bar.length,
        )
      )
        return;
      const row = document.createElement('tr'),
        label = document.createElement('th');
      row.className = 'track-text-row';
      label.textContent = line === 'top' ? 'Top' : 'Text';
      row.append(label);
      for (const { step } of columns) {
        const cell = document.createElement('td');
        cell.textContent = (track.texts ?? [])
          .filter((text) => text.line === line && text.space === step)
          .map((text) => text.text)
          .join('');
        row.append(cell);
      }
      table.append(row);
    };
    appendTextRow('top');
    const order = track.drums
      ? track.pitches.map((_, i) => i)
      : track.pitches.map((_, i) => i).reverse();
    for (const string of order) {
      const tr = document.createElement('tr'),
        label = document.createElement('th');
      label.textContent = track.drums
        ? draft.source
          ? 'Drum row ' + (string + 1)
          : DRUMS[string].label
        : noteName(track.pitches[string]);
      tr.append(label);
      for (const [columnIndex, { step, time }] of columns.entries()) {
        const col = time - bar.start,
          td = document.createElement('td');
        if (col % 4 === 0) td.className = 'beat-start';
        const drumButtons = track.drums && !draft.source;
        const control = document.createElement(drumButtons ? 'button' : 'input');
        control.disabled = step >= track.grid[string].length;
        const name =
          (track.drums
            ? draft.source
              ? 'Drum row ' + (string + 1)
              : DRUMS[string].label
            : 'String ' + (string + 1)) +
          ' column ' +
          (columnIndex + 1);
        control.setAttribute('aria-label', name);
        if (drumButtons) {
          control.type = 'button';
          control.title = name + ' (0–9, x or * to add, Space to clear)';
          control.textContent = track.grid[string][step] === null ? '·' : '●';
          control.setAttribute('aria-pressed', track.grid[string][step] !== null);
          control.onclick = () => {
            stop();
            track.grid[string][step] =
              track.grid[string][step] === null ? DRUMS[string].pitch : null;
            song = toSong(draft);
            renderScore();
            persistDraft();
          };
        } else {
          control.placeholder = ' ';
          control.value = track.grid[string][step] ?? '';
          control.maxLength = track.drums ? 3 : 2;
          control.autocomplete = 'off';
          control.spellcheck = false;
          control.onchange = () => {
            try {
              const value = parseFret(control.value, track.drums ? 127 : 99);
              stop();
              if (value === null || value === '*') replaceNotes(track, string, step, [value]);
              else track.grid[string][step] = value;
              control.value = value ?? '';
              song = toSong(draft);
              persistDraft();
              $('error').hidden = true;
            } catch (e) {
              error(e);
              control.value = track.grid[string][step] ?? '';
            }
          };
          control.oninput = control.onchange;
        }
        control.oncopy = control.onpaste = control.oncut = handleClipboard;
        control.dataset.string = string;
        control.dataset.time = time;
        control.onkeydown = (e) => gridKey(e, columns, columnIndex, spacing);
        td.append(control);
        tr.append(td);
      }
      table.append(tr);
    }
    appendTextRow('bottom');
    $('note-grid').replaceChildren(table);
  }
  $('new-tab').onclick = () => {
    try {
      $('restore-draft').hidden = !localStorage.getItem(DRAFT_KEY);
    } catch {
      $('restore-draft').hidden = true;
    }
    $('new-dialog').showModal();
  };
  $('cancel-new').onclick = () => $('new-dialog').close();
  $('new-form').onsubmit = (e) => {
    e.preventDefault();
    $('edit-resolution').value = '1';
    draft = newDraft(
      $('new-title').value,
      +$('new-tempo').value,
      +$('new-measures').value,
      $('new-template').value === 'band',
    );
    editMeasure = 0;
    selected = 0;
    setup(toSong(draft));
    history.reset();
    persistDraft();
    $('new-dialog').close();
  };
  $('restore-draft').onclick = async () => {
    try {
      const restored = JSON.parse(localStorage.getItem(DRAFT_KEY));
      await createTbt(restored);
      draft = restored;
      $('edit-resolution').value = '1';
      editMeasure = 0;
      selected = 0;
      setup(toSong(draft));
      history.reset();
      $('new-dialog').close();
      persistDraft();
    } catch (e) {
      error(e);
      $('new-dialog').close();
    }
  };
  $('edit-measure').onchange = () => {
    editMeasure = +$('edit-measure').value;
    renderScore();
    update();
  };
  $('edit-resolution').onchange = () => {
    try {
      if ($('edit-resolution').value.includes('/')) {
        enableTriplets(draft);
        song = toSong(draft);
        persistDraft();
      }
      renderScore();
      update();
    } catch (e) {
      error(e);
      $('edit-resolution').value = '1';
    }
  };
  function editStructure(action) {
    try {
      action();
      rebuildDraft();
    } catch (e) {
      error(e);
    }
  }
  $('add-measure').onclick = () =>
    editStructure(() => {
      changeMeasure(draft, draft.measures);
      editMeasure = draft.measures - 1;
    });
  $('insert-measure').onclick = () =>
    editStructure(() => {
      changeMeasure(draft, editMeasure + 1);
      editMeasure++;
    });
  $('remove-measure').onclick = () =>
    editStructure(() => {
      changeMeasure(draft, editMeasure, true);
      editMeasure = Math.min(editMeasure, draft.measures - 1);
    });
  $('add-track').onclick = () =>
    editStructure(() => {
      addTrack(draft, $('add-kind').value);
      selected = draft.tracks.length - 1;
    });
  $('edit-tuning').onchange = () => {
    const t = draft.tracks[selected],
      base = t.kind === 'bass' ? 28 : 40;
    t.pitches[0] = base - ($('edit-tuning').value === 'drop-d' ? 2 : 0);
    rebuildDraft();
  };
  async function draftBytes() {
    return createTbt(draft);
  }
  $('save-tbt').onclick = async () => {
    try {
      const bytes = await draftBytes(),
        url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' })),
        a = document.createElement('a');
      a.href = url;
      a.download = (draft.title.replace(/[\\/:*?"<>|]/g, '_') || 'Untitled') + '.tbt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      $('draft-status').textContent = 'Downloaded .tbt · your draft is also kept in this browser.';
    } catch (e) {
      error(e);
    }
  };

  function setZoom(value) {
    const zoom = Math.max(40, Math.min(200, Math.round(value / 5) * 5));
    $('zoom').value = zoom;
    $('zoom-value').value = zoom + '%';
    $('score').style.setProperty('--measure-width', (360 * zoom) / 100 + 'px');
    $('score').style.setProperty('--system-gap', (26 * zoom) / 100 + 'px');
    $('zoom-out').disabled = zoom === 40;
    $('zoom-in').disabled = zoom === 200;
    if (song) {
      renderScore();
      update();
    }
  }
  $('toggle-band').onclick = () => {
    const minimized = $('workspace').classList.toggle('band-minimized');
    $('toggle-band').setAttribute('aria-expanded', String(!minimized));
    $('toggle-band').setAttribute('aria-label', minimized ? 'Expand band' : 'Minimize band');
    $('toggle-band').title = focusedTitle(minimized ? 'Expand band' : 'Minimize band');
  };
  $('zoom').oninput = (e) => setZoom(+e.target.value);
  $('zoom-out').onclick = () => setZoom(+$('zoom').value - 10);
  $('zoom-in').onclick = () => setZoom(+$('zoom').value + 10);
  $('zoom-reset').onclick = () => setZoom(100);
  $('score').addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(+$('zoom').value + (e.deltaY < 0 ? 5 : -5));
    },
    { passive: false },
  );
  document.querySelectorAll('.icon-select select').forEach((select) => {
    const updateTitle = () => {
      select.parentElement.title =
        select.getAttribute('aria-label') + ': ' + (select.selectedOptions[0]?.textContent || '') +
        (select.id === 'edit-measure' ? ' (⌘G / Ctrl+G)' : '');
    };
    select.addEventListener('change', updateTitle);
    new MutationObserver(updateTitle).observe(select, { childList: true });
    updateTitle();
  });
  setZoom(75);
}
