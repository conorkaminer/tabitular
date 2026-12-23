import {
  addTrack,
  changeMeasure,
  ensureGridScale,
  removeTrack,
  toSong,
} from '../static/editor.mjs';
import { BANKS } from '../static/soundbanks.mjs';
import { createTransport } from './playback/transport';
import { createSession, syncMixer, type Draft } from './session';
import { bindBarClipboard } from './ui/bar-clipboard';
import { $, error } from './ui/dom';
import { createDraftHistory } from './ui/draft-history';
import { bindFiles } from './ui/files';
import { renderGrid, type PreviewCell } from './ui/grid';
import { createGridKeys } from './ui/grid-keys';
import { renderTracks } from './ui/mixer';
import { createScoreView } from './ui/score';
import { bindShortcuts } from './ui/shortcuts';
import { bindTuning } from './ui/tuning';
import { bindViewControls, updateTitles } from './ui/view-controls';

export function initializeApp() {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const state = createSession();
  const score = createScoreView(state, signal);
  const transport = createTransport(state, score.moveCursor, signal);
  const history = createDraftHistory(state, () => rebuild(), signal);
  const keys = createGridKeys(
    state,
    { capture: history.capture, select, commit, rebuild: commitStructure },
    signal,
  );

  const bars = bindBarClipboard(state, history.capture, commitStructure, signal);

  function renderScore() {
    if (!state.song) return;
    renderGrid(state, keys, commit);
    updateTitles();
    score.render((track, measure, extend) => {
      if (extend) return bars.update(measure);
      select(track, measure);
      if (measure !== undefined) transport.seekMeasure(measure);
    });
    bars.update();
    transport.update();
  }

  function renderWorkspace() {
    renderTracks(state, { select, remove, changeBank, remix: transport.remix });
    renderScore();
  }

  function select(track: number, measure = state.editMeasure) {
    bars.clearRange();
    if (track === state.selected && measure === state.editMeasure) return bars.update();
    const changedTrack = track !== state.selected;
    state.selected = track;
    state.editMeasure = measure;
    if (changedTrack) renderWorkspace();
    else renderScore();
  }

  function rebuild(resetMixer = false) {
    bars.clearRange();
    keys.reset();
    transport.stop();
    const { draft } = state;
    state.song = toSong(draft);
    const { song } = state;
    state.selected = Math.min(state.selected, song.tracks.length - 1);
    state.editMeasure = Math.min(state.editMeasure, draft.measures - 1);
    syncMixer(state, resetMixer);
    transport.setSong();

    $('error').hidden = true;
    $('empty').hidden = true;
    for (const id of ['workspace', 'editor', 'save-tbt', 'note-grid']) $(id).hidden = false;
    $('export').disabled = false;
    document.body.classList.add('workspace-open');
    $('title').textContent = song.title || song.filename.replace(/\.tbt$/i, '');
    $('subtitle').textContent = [
      song.artist || (draft.source ? 'Editing your .tbt file' : 'Your new composition'),
      song.bars.length + ' measures',
      song.tracks.length + ' tracks',
    ].join('  ·  ');
    $('tempo').value = String(song.tempo);
    $('track-count').textContent = String(song.tracks.length).padStart(2, '0');
    $('notice').textContent = [
      'Local FluidR3 samples · Your notes, tuning, tempo and instrument choices are included in .tbt and MIDI downloads. ',
      ...song.warnings,
    ].join(' ');
    renderWorkspace();
  }

  function open(draft: Draft) {
    $('tuning-dialog').close();
    bars.reset();
    state.draft = draft;
    state.selected = state.editMeasure = 0;
    $('edit-resolution').value = '1';
    rebuild(true);
    history.reset();
  }

  // Keep the focused input mounted while a multi-digit fret is being typed.
  function commit(mode?: 'input' | 'tempo', preview?: PreviewCell) {
    transport.stop();
    state.song = toSong(state.draft);
    if (preview) {
      const track = state.song.tracks[state.selected];
      const note = track.notes.find((n) => n.string === preview.string && n.space === preview.step);
      if (note) void transport.preview(note, track);
    }
    if (mode === 'tempo') transport.refreshTempo();
    if (mode !== 'input') renderScore();
    history.record();
    $('error').hidden = true;
  }

  function commitStructure() {
    rebuild();
    history.record();
  }

  function editStructure(action: (draft: Draft) => void) {
    try {
      action(state.draft);
      commitStructure();
    } catch (e) {
      error(e);
    }
  }

  function remove(i: number) {
    editStructure((draft) => {
      removeTrack(draft, i);
      for (const values of [state.muted, state.solo, state.gains, state.bankChoices])
        values.splice(i, 1);
      if (state.selected > i) state.selected--;
    });
  }

  function changeBank(i: number, name: string) {
    const resume = transport.pause();
    state.bankChoices[i] = name || null;
    const track = state.draft.tracks[i];
    track.program = BANKS[name]?.program ?? track.program;
    state.song.tracks[i].program = track.program;
    history.record();
    renderWorkspace();
    if (resume) transport.start();
  }

  $('tempo').onchange = () => {
    const tempo = Math.max(30, Math.min(500, +$('tempo').value || state.song.tempo));
    $('tempo').value = String(tempo);
    state.draft.tempo = state.song.tempo = tempo;
    history.record();
    transport.changeTempo();
  };

  $('edit-measure').onchange = () => select(state.selected, +$('edit-measure').value);
  $('edit-resolution').onchange = () => {
    try {
      const denominator = Number($('edit-resolution').value.split('/')[1] ?? 1);
      if (ensureGridScale(state.draft, denominator)) {
        state.song = toSong(state.draft);
        history.record();
      }
      renderScore();
    } catch (e) {
      error(e);
      $('edit-resolution').value = '1';
      renderScore();
    }
  };
  $('add-measure').onclick = () =>
    editStructure((draft) => {
      changeMeasure(draft, draft.measures);
      state.editMeasure = draft.measures - 1;
    });
  $('insert-measure').onclick = () =>
    editStructure((draft) => {
      changeMeasure(draft, state.editMeasure + 1);
      state.editMeasure++;
    });
  $('remove-measure').onclick = () =>
    editStructure((draft) => changeMeasure(draft, state.editMeasure, true));
  $('add-track').onclick = () =>
    editStructure((draft) => {
      addTrack(draft, $('add-kind').value);
      state.selected = draft.tracks.length - 1;
    });
  bindTuning(state, commitStructure);
  bindFiles(state, open, signal);
  bindShortcuts(state, transport, keys, history.restore, signal);
  bindViewControls(renderScore, signal);
  return () => {
    lifetime.abort();
    document.body.classList.remove('workspace-open', 'drag');
  };
}
