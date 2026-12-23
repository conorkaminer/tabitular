import { setInstrumentChange } from '../../static/editor.mjs';
import { BANKS, defaultBank, programAt } from '../../static/soundbanks.mjs';
import type { Draft } from '../session';

type Track = Draft['tracks'][number];

// General MIDI uses one-based display numbers and zero-based program bytes.
const names = [
  'Acoustic grand piano|Bright piano|Electric grand piano|Honky-tonk piano|Electric piano 1|Electric piano 2|Harpsichord|Clavinet',
  'Celesta|Glockenspiel|Music box|Vibraphone|Marimba|Xylophone|Tubular bells|Dulcimer',
  'Drawbar organ|Percussive organ|Rock organ|Church organ|Reed organ|Accordion|Harmonica|Tango accordion',
  'Nylon guitar|Steel guitar|Jazz guitar|Clean electric guitar|Muted electric guitar|Overdriven guitar|Distortion guitar|Guitar harmonics',
  'Acoustic bass|Electric bass · finger|Electric bass · pick|Fretless bass|Slap bass 1|Slap bass 2|Synth bass 1|Synth bass 2',
  'Violin|Viola|Cello|Contrabass|Tremolo strings|Pizzicato strings|Orchestral harp|Timpani',
  'String ensemble 1|String ensemble 2|Synth strings 1|Synth strings 2|Choir Aahs|Voice Oohs|Synth voice|Orchestra hit',
  'Trumpet|Trombone|Tuba|Muted trumpet|French horn|Brass section|Synth brass 1|Synth brass 2',
  'Soprano sax|Alto sax|Tenor sax|Baritone sax|Oboe|English horn|Bassoon|Clarinet',
  'Piccolo|Flute|Recorder|Pan flute|Blown bottle|Shakuhachi|Whistle|Ocarina',
  'Square lead|Sawtooth lead|Calliope lead|Chiff lead|Charang lead|Voice lead|Fifths lead|Bass + lead',
  'New age pad|Warm pad|Polysynth pad|Choir pad|Bowed pad|Metallic pad|Halo pad|Sweep pad',
  'Rain|Soundtrack|Crystal|Atmosphere|Brightness|Goblins|Echoes|Sci-fi',
  'Sitar|Banjo|Shamisen|Koto|Kalimba|Bagpipe|Fiddle|Shanai',
  'Tinkle bell|Agogo|Steel drums|Woodblock|Taiko drum|Melodic tom|Synth drum|Reverse cymbal',
  'Guitar fret noise|Breath noise|Seashore|Bird tweet|Telephone ring|Helicopter|Applause|Gunshot',
].flatMap((group) => group.split('|'));

function editInstrument(
  track: Track,
  step: number,
  position: string,
  existing: boolean,
  program: number,
  commit: () => void,
) {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'instrument-heading');
  dialog.innerHTML = `<form method="dialog">
    <h2 id="instrument-heading">${existing ? 'Edit' : 'Add'} instrument change</h2>
    <p>${position} · Applies until the next change on this track.</p>
    <label>Instrument<select autofocus></select></label>
    <p role="status"></p>
    <div class="dialog-actions">
      ${existing ? '<button value="remove">Remove</button>' : ''}
      <button value="cancel">Cancel</button>
      <button class="primary" value="save">Save</button>
    </div></form>`;
  const select = dialog.querySelector('select');
  names.forEach((name, i) => select.add(new Option(`${i + 1} · ${name}`, String(i))));
  select.value = String(program);
  const describe = () => {
    const bank = defaultBank({ program: Number(select.value) });
    dialog.querySelector('[role=status]').textContent = bank
      ? 'Local sample · ' + BANKS[bank].label
      : 'Uses the basic synth locally. MIDI uses the selected instrument.';
  };
  select.onchange = describe;
  describe();
  dialog.onclose = () => {
    dialog.remove();
    if (dialog.returnValue !== 'save' && dialog.returnValue !== 'remove') return;
    setInstrumentChange(track, step, dialog.returnValue === 'remove' ? null : Number(select.value));
    commit();
    document.querySelector<HTMLButtonElement>(`[data-instrument="${step}"]`)?.focus();
  };
  document.body.append(dialog);
  dialog.showModal();
}

export function instrumentRow(
  track: Track,
  columns: { step: number; time: number }[],
  measure: number,
  start: number,
  commit: () => void,
) {
  const row = document.createElement('tr');
  row.className = 'instrument-row';
  const label = document.createElement('th');
  label.textContent = 'Inst';
  label.title = 'Instrument changes (I from the grid)';
  row.append(label);
  for (const { step, time } of columns) {
    const cell = row.insertCell();
    const button = document.createElement('button');
    const existing = track.changes?.some((c) => c.effect === 4 && c.space === step) ?? false;
    const program = programAt(track, time);
    const beat = Number((1 + (time - start) / 4).toFixed(3));
    const position = `Measure ${measure + 1}, beat ${beat}`;
    button.type = 'button';
    button.dataset.instrument = String(step);
    button.textContent = existing ? String(program + 1) : '+';
    button.classList.toggle('has-change', existing);
    button.title = `${existing ? 'Edit' : 'Add'} instrument change · ${position} · ${names[program]}`;
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-haspopup', 'dialog');
    button.onclick = () => editInstrument(track, step, position, existing, program, commit);
    cell.append(button);
  }
  return row;
}
