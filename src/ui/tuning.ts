import { presetPitches, setTuning } from '../../static/editor.mjs';
import { noteName, type Draft, type Session } from '../session';
import { $, error } from './dom';

type Track = Draft['tracks'][number];

const octave = (pitch: number) => Math.floor(pitch / 12) - 1;
const midiPitch = (note: number, octave: number) => (octave + 1) * 12 + note;

export function renderTuning(track: Track) {
  const menu = $('edit-tuning');
  menu.disabled = track.drums;
  const { kind, pitches } = track;
  const current = menu.querySelector<HTMLOptionElement>('[value=current]');
  current.textContent = track.drums
    ? 'Percussion'
    : pitches.map((p) => noteName(p) + octave(p)).join(' ');
  menu.value = 'current';
  for (const preset of ['standard', 'drop-d']) {
    const values = presetPitches(kind, preset);
    const option = menu.querySelector<HTMLOptionElement>(`[value=${preset}]`);
    // Imported tracks can have a different number of strings from our presets.
    option.disabled = values.length !== pitches.length;
    if (!option.disabled && values.every((p, i) => p === pitches[i])) menu.value = preset;
  }
  // Keep Custom… available even when the current tuning is already custom.
  current.hidden = menu.value !== 'current';
}

function stringRow(pitches: number[], index: number) {
  const row = document.createElement('div');
  row.className = 'tuning-row';
  const number = pitches.length - index;
  const label = document.createElement('span');
  label.textContent = String(number);
  const note = document.createElement('select');
  note.setAttribute('aria-label', `String ${number} note`);
  for (let i = 0; i < 12; i++) note.add(new Option(noteName(i), String(i)));
  const octaveSelect = document.createElement('select');
  octaveSelect.setAttribute('aria-label', `String ${number} octave`);
  for (let i = -1; i <= 9; i++) octaveSelect.add(new Option(String(i), String(i)));

  const steps = document.createElement('div');
  function stepButton(delta: number) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = delta < 0 ? '−' : '+';
    button.title = `${delta < 0 ? 'Lower' : 'Raise'} string ${number} by one semitone`;
    button.setAttribute('aria-label', button.title);
    button.onclick = () => update(pitches[index] + delta);
    steps.append(button);
    return button;
  }
  const lower = stepButton(-1);
  const raise = stepButton(1);

  function update(pitch: number) {
    pitches[index] = pitch;
    note.value = String(pitch % 12);
    octaveSelect.value = String(octave(pitch));
    // MIDI stops at G9, partway through the last octave.
    for (const option of note.options)
      option.disabled = midiPitch(+option.value, octave(pitch)) > 127;
    for (const option of octaveSelect.options)
      option.disabled = midiPitch(pitch % 12, +option.value) > 127;
    lower.disabled = pitch <= 0;
    raise.disabled = pitch >= 127;
  }
  note.onchange = octaveSelect.onchange = () => update(midiPitch(+note.value, +octaveSelect.value));
  update(pitches[index]);
  row.append(label, note, octaveSelect, steps);
  return row;
}

export function bindTuning(state: Session, commit: () => void) {
  const dialog = $('tuning-dialog');
  const menu = $('edit-tuning');
  $('cancel-tuning').onclick = () => dialog.close();
  menu.onchange = () => {
    const track = state.draft.tracks[state.selected];
    if (track.drums) return;
    function apply(pitches: number[]) {
      try {
        if (setTuning(track, pitches)) commit();
      } catch (e) {
        renderTuning(track);
        error(e);
      }
    }
    if (menu.value !== 'custom') {
      apply(presetPitches(track.kind, menu.value));
      return;
    }

    renderTuning(track);
    const pitches = [...track.pitches];
    $('tuning-track').textContent =
      `${track.kind === 'bass' ? 'BASS' : 'GUITAR'} · TRACK ${state.selected + 1}`;
    $('tuning-strings').replaceChildren(...pitches.map((_, i) => stringRow(pitches, i)).reverse());
    $('tuning-form').onsubmit = (event) => {
      event.preventDefault();
      dialog.close();
      apply(pitches);
    };
    dialog.showModal();
  };
}
