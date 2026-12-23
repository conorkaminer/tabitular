import { copyBars, decodeBars, encodeBars, pasteBars } from '../core/bars.mjs';
import type { Session } from '../session';
import { $, error } from './dom';

export function bindBarClipboard(
  state: Session,
  capture: () => void,
  commit: () => void,
  signal: AbortSignal,
) {
  const copy = $('copy-bars'),
    paste = $('paste-bars'),
    all = $('bar-all');
  let localOnly: string | null = null;
  let feedback: number;
  let end: number | null = null;

  function update(last = end) {
    end = last;
    const first = Math.min(state.editMeasure, end ?? state.editMeasure);
    const final = Math.max(state.editMeasure, end ?? state.editMeasure);
    const count = final - first + 1;
    copy.textContent = count === 1 ? 'Copy bar' : 'Copy ' + count + ' bars';
    for (const el of $('score').querySelectorAll<HTMLElement>('.measure')) {
      const bar = +el.dataset.bar;
      el.classList.toggle(
        'bar-range',
        (all.checked || +el.dataset.track === state.selected) &&
          (count > 1 || all.checked) &&
          bar >= first &&
          bar <= final,
      );
    }
  }

  all.onchange = () => update();
  function selection() {
    const { draft, selected, editMeasure } = state;
    const first = Math.min(editMeasure, end ?? editMeasure);
    const count = Math.abs(editMeasure - (end ?? editMeasure)) + 1;
    return encodeBars(copyBars(draft, first, count, selected, all.checked));
  }

  function copied(local: string | null = null) {
    localOnly = local;
    paste.textContent = local ? 'Paste local bars' : 'Paste bars';
    if (local)
      error('System clipboard unavailable. Use Cmd/Ctrl+C outside the grid to copy across tabs.');
    else $('error').hidden = true;
    copy.textContent = local ? 'Copied locally' : 'Copied!';
    window.clearTimeout(feedback);
    feedback = window.setTimeout(() => update(), 1400);
  }

  function apply(text: string, local = false) {
    try {
      const clip = decodeBars(text);
      capture();
      pasteBars(state.draft, state.editMeasure, state.selected, clip);
      if (!local) {
        localOnly = null;
        paste.textContent = 'Paste bars';
      }
      commit();
    } catch (e) {
      error(e);
    }
  }

  // Native menu and keyboard events don't require async clipboard permissions.
  function handleClipboard(event: ClipboardEvent) {
    const target = event.target as HTMLElement;
    if (
      !state.draft ||
      event.defaultPrevented ||
      !event.clipboardData ||
      document.querySelector('dialog[open]') ||
      target.isContentEditable ||
      target.closest('[data-string],textarea,input:not(#bar-all),select:not(#edit-measure)') ||
      window.getSelection()?.toString()
    )
      return;
    event.preventDefault();
    if (event.type === 'copy') {
      event.clipboardData.setData('text/plain', selection());
      copied();
    } else {
      apply(event.clipboardData.getData('text/plain'));
    }
  }
  document.addEventListener('copy', handleClipboard, { signal });
  document.addEventListener('paste', handleClipboard, { signal });
  signal.addEventListener('abort', () => window.clearTimeout(feedback));

  copy.onclick = async () => {
    const text = selection();
    try {
      await navigator.clipboard.writeText(text);
      copied();
    } catch {
      copied(text);
    }
  };
  paste.onclick = async () => {
    if (localOnly) return apply(localOnly, true);
    const { draft, selected, editMeasure } = state;
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      error('Clipboard access blocked. Select a bar and press Cmd/Ctrl+V outside the grid.');
      return;
    }
    if (
      signal.aborted ||
      draft !== state.draft ||
      selected !== state.selected ||
      editMeasure !== state.editMeasure
    )
      return;
    apply(text);
  };
  return {
    update,
    clearRange() {
      end = null;
    },
    reset() {
      end = null;
      all.checked = false;
      paste.textContent = localOnly ? 'Paste local bars' : 'Paste bars';
    },
  };
}
