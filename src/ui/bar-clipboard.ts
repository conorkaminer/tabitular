import { copyBars, pasteBars } from '../core/bars.mjs';
import type { Session } from '../session';
import { $, error } from './dom';

export function bindBarClipboard(state: Session, commit: () => void) {
  const copy = $('copy-bars'),
    paste = $('paste-bars'),
    all = $('bar-all');
  let clip: ReturnType<typeof copyBars> | null = null;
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
  copy.onclick = () => {
    const { draft, selected, editMeasure } = state;
    const first = Math.min(editMeasure, end ?? editMeasure);
    const last = Math.max(editMeasure, end ?? editMeasure);
    clip = copyBars(draft, first, last - first + 1, selected, all.checked);
    paste.disabled = false;
    paste.textContent =
      'Paste ' +
      (clip.all ? 'all tracks · ' : last === first ? 'bar ' : 'bars ') +
      (first + 1) +
      (last === first ? '' : '–' + (last + 1));
    $('error').hidden = true;
  };
  paste.onclick = () => {
    if (!clip) return;
    try {
      pasteBars(state.draft, state.editMeasure, state.selected, clip);
      end = null;
      commit();
    } catch (e) {
      error(e);
    }
  };
  return {
    update,
    clearRange() {
      end = null;
    },
    reset() {
      end = clip = null;
      all.checked = false;
      paste.disabled = true;
      paste.textContent = 'Paste bar';
    },
  };
}
