import { EditHistory } from '../../static/history.mjs';
import type { Session } from '../session';
import { $ } from './dom';

export const DRAFT_KEY = 'tabit-draft-v1';

export function createDraftHistory(state: Session, onRestore: () => void, signal: AbortSignal) {
  const history = new EditHistory();

  function snapshot() {
    const { draft, selected, editMeasure, muted, solo, gains, bankChoices } = state;
    return {
      draft,
      selected,
      editMeasure,
      muted,
      solo,
      gains,
      bankChoices,
      resolution: $('edit-resolution').value,
    };
  }

  function capture(event?: Event) {
    // The select already shows the new subdivision before the draft has been refined.
    if (event?.target === $('edit-resolution')) return;
    if (state.draft) history.context(snapshot());
  }
  for (const event of ['beforeinput', 'change', 'click'])
    document.addEventListener(event, capture, { capture: true, signal });

  function restore(direction: 'undo' | 'redo') {
    capture();
    const saved = history[direction]();
    if (!saved) return;
    const { resolution, ...previous } = saved;
    Object.assign(state, previous);
    $('edit-resolution').value = resolution;
    onRestore();
    save();
  }
  $('undo').onclick = () => restore('undo');
  $('redo').onclick = () => restore('redo');

  function save() {
    $('undo').disabled = !history.canUndo;
    $('redo').disabled = !history.canRedo;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(state.draft));
      $('draft-status').textContent = 'Draft saved in this browser · download .tbt to keep a file.';
    } catch {
      $('draft-status').textContent =
        'Browser storage unavailable. Download .tbt to keep your work.';
    }
  }

  return {
    capture,
    restore,
    reset() {
      history.reset(snapshot());
      save();
    },
    record() {
      history.record(snapshot());
      save();
    },
  };
}
