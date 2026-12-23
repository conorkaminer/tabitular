import type { Transport } from '../playback/transport';
import type { Session } from '../session';
import type { GridKeys } from './grid-keys';
import { $ } from './dom';

export function bindShortcuts(
  state: Session,
  transport: Transport,
  keys: GridKeys,
  restoreHistory: (direction: 'undo' | 'redo') => void,
  signal: AbortSignal,
) {
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        !state.draft ||
        e.isComposing ||
        e.altKey ||
        !(e.metaKey || e.ctrlKey) ||
        document.querySelector('dialog[open]')
      )
        return;
      const key = e.key.toLowerCase();
      const direction =
        key === 'z' ? (e.shiftKey ? 'redo' : 'undo') : key === 'y' && !e.shiftKey ? 'redo' : null;
      if (!direction) return;
      const target = e.target as HTMLElement;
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
      const point = target.matches('[data-string]') ? keys.cursor(target) : null;
      restoreHistory(direction);
      if (point) keys.focusCell(point.string, point.time);
    },
    { capture: true, signal },
  ); // Run before controls that stop keyboard events from bubbling.
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.defaultPrevented || e.altKey || e.isComposing || document.querySelector('dialog[open]'))
        return;
      const target = e.target as HTMLElement;
      const cell = target.closest<HTMLElement>('[data-string]'),
        key = e.key.toLowerCase();
      const barControl = target.matches('#bar-all, #edit-measure');
      if (
        !cell &&
        !barControl &&
        (target.isContentEditable || target.closest('input,select,textarea'))
      )
        return;
      if (e.ctrlKey || e.metaKey) {
        if (e.shiftKey) return;
        if (
          !cell &&
          state.draft &&
          (key === 'c' || key === 'v') &&
          !window.getSelection()?.toString()
        ) {
          const button = $(key === 'c' ? 'copy-bars' : 'paste-bars');
          if (button.disabled) return;
          e.preventDefault();
          if (!e.repeat) button.click();
          return;
        }
        if (barControl) return;
        const id = { n: 'new-tab', o: 'file', s: 'save-tbt', g: 'edit-measure', m: 'tempo' }[key];
        if (!id || (!state.draft && !['n', 'o'].includes(key))) return;
        e.preventDefault();
        if (key === 'g' || key === 'm') {
          $(id).focus();
          if (key === 'm') $('tempo').select();
        } else if (!e.repeat) $(id).click();
      } else if (state.draft && ['f1', 'f5', 'f6', 'f8', 'f9'].includes(key)) {
        e.preventDefault();
        if (e.repeat) return;
        if (key === 'f1') {
          $('editor').querySelector('details').open = true;
          return;
        }
        if (key === 'f9') {
          const rewind = transport.toggleRewind();
          $('draft-status').textContent = 'Rewind after stop ' + (rewind ? 'on' : 'off');
          return;
        }

        if (key === 'f8') return transport.stopFromKeyboard();
        transport.playFromCursor(key === 'f5', cell ? +cell.dataset.time : undefined);
      } else if (e.code === 'Space' && !barControl && !target.closest('button,summary')) {
        e.preventDefault();
        if (!e.repeat) transport.toggle();
      }
    },
    { signal },
  );
}
