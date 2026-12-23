import { DRUMS, parseFret, gridColumns, measureGrid } from '../../static/editor.mjs';
import { replaceNotes } from '../../static/keyboard.mjs';
import { tempoChanges } from '../core/tempo.mjs';
import { noteName, type Session, type Draft } from '../session';
import { $, error } from './dom';
import type { GridKeys } from './grid-keys';
import { instrumentRow } from './instruments';
import { renderTuning } from './tuning';

type Track = Draft['tracks'][number];
type Column = { step: number; time: number };
export type PreviewCell = { string: number; step: number };
type Commit = (mode?: 'input' | 'tempo', preview?: PreviewCell) => void;

function renderToolbar(draft: Draft, track: Track, editMeasure: number) {
  const measures = $('edit-measure');
  if (measures.options.length !== draft.measures)
    measures.replaceChildren(
      ...Array.from({ length: draft.measures }, (_, i) => new Option(String(i + 1), String(i))),
    );
  measures.value = String(editMeasure);
  renderTuning(track);
  $('add-track').disabled = draft.tracks.length >= 15;
  $('add-measure').disabled = $('insert-measure').disabled = draft.measures >= 256;
  $('remove-measure').disabled = draft.measures <= 1;
  $('edit-help').textContent =
    track.drums && !draft.source
      ? 'Click a string line to add or remove a drum hit in the selected measure.'
      : track.drums
        ? 'Enter MIDI drum notes 0–127 · * = stop · blank = let ring.'
        : 'Enter frets 0–99 · x = muted · * = stop · blank = let ring. Edit the selected measure directly; use Grid for finer notes.';
}

function renderTempoRow(state: Session, columns: Column[], start: number, commit: Commit) {
  const { draft, selected, song, editMeasure } = state;
  const track = draft.tracks[selected];
  const changes = tempoChanges(song);
  const tempoRow = document.createElement('tr'),
    tempoLabel = document.createElement('th');
  tempoLabel.textContent = 'BPM';
  tempoRow.append(tempoLabel);
  for (const { step, time } of columns) {
    const td = document.createElement('td'),
      input = document.createElement('input');
    input.type = 'number';
    input.min = '30';
    input.max = '500';
    input.step = '1';
    input.value = String(changes.findLast((c) => Math.abs(c.start - time) < 1e-8)?.value ?? '');
    input.placeholder = '·';
    input.setAttribute(
      'aria-label',
      `Tempo at measure ${editMeasure + 1}, beat ${1 + (time - start) / 4}`,
    );
    input.title = 'Song tempo change (30–500 BPM, ⌘T / Ctrl+T from grid). Clear to remove.';
    input.onchange = () => {
      try {
        const value = input.value === '' ? null : Number(input.value);
        if (value !== null && (!Number.isInteger(value) || value < 30 || value > 500))
          throw Error('Tempo change must be an integer from 30 to 500.');
        for (const t of draft.tracks)
          t.changes = (t.changes ?? []).filter(
            (c) => c.effect !== 3 || Math.abs(c.start - time) > 1e-8,
          );
        if (value !== null)
          (track.changes ??= []).push({ space: step, start: time, effect: 3, value });

        commit('tempo');
      } catch (e) {
        error(e);
      }
    };
    td.append(input);
    tempoRow.append(td);
  }

  return tempoRow;
}

function noteControl(
  track: Track,
  string: number,
  step: number,
  name: string,
  drumButtons: boolean,
  commit: Commit,
) {
  if (drumButtons) {
    const control = document.createElement('button');
    control.type = 'button';
    control.title = name + ' (0–9, x or * to add, Space to clear)';
    control.textContent = track.grid[string][step] === null ? '·' : '●';
    control.setAttribute('aria-pressed', String(track.grid[string][step] !== null));
    control.onclick = () => {
      track.grid[string][step] = track.grid[string][step] === null ? DRUMS[string].pitch : null;

      commit(undefined, track.grid[string][step] === null ? undefined : { string, step });
    };
    return control;
  }
  const control = document.createElement('input');
  control.placeholder = ' ';
  control.value = String(track.grid[string][step] ?? '');
  control.maxLength = track.drums ? 3 : 2;
  control.autocomplete = 'off';
  control.spellcheck = false;
  const edit = () => {
    try {
      const value = parseFret(control.value, track.drums ? 127 : 99);
      const changed = value !== track.grid[string][step];
      if (value === null || value === '*') replaceNotes(track, string, step, [value]);
      else track.grid[string][step] = value;
      control.value = String(value ?? '');

      commit('input', changed && typeof value === 'number' ? { string, step } : undefined);
    } catch (e) {
      error(e);
      control.value = String(track.grid[string][step] ?? '');
    }
  };

  control.oninput = edit;
  control.onchange = () => {
    // Some input methods only emit change. Avoid recording the same input twice on blur.
    if (control.value !== String(track.grid[string][step] ?? '')) edit();
  };
  return control;
}

export function renderGrid(state: Session, keys: GridKeys, commit: Commit) {
  const { draft, selected, editMeasure } = state;
  const track = draft.tracks[selected];
  renderToolbar(draft, track, editMeasure);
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
        ? String(Math.round(col / 4) + 1)
        : resolution.length > 1
          ? '³'
          : Number.isInteger(col)
            ? ['', 'e', '&', 'a'][col % 4]
            : '·';
    head.append(th);
  }
  table.append(head);

  table.append(renderTempoRow(state, columns, bar.start, commit));
  if (!track.drums) table.append(instrumentRow(track, columns, editMeasure, bar.start, commit));
  const appendTextRow = (line: string) => {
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

      const name =
        (track.drums ? label.textContent : 'String ' + (track.pitches.length - string)) +
        ' column ' +
        (columnIndex + 1);
      const control = noteControl(track, string, step, name, drumButtons, commit);
      control.disabled = step >= track.grid[string].length;
      control.setAttribute('aria-label', name);
      control.oncopy = control.onpaste = control.oncut = keys.handleClipboard;
      control.dataset.string = String(string);
      control.dataset.time = String(time);
      control.onkeydown = (e) => keys.gridKey(e, columns, columnIndex, spacing);
      td.append(control);
      tr.append(td);
    }
    table.append(tr);
  }
  appendTextRow('bottom');
  $('note-grid').replaceChildren(table);
}
