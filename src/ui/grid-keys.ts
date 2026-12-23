import { shiftNotes, barFor, moveNote } from '../../static/keyboard.mjs';
import { clearTrackEffects, shiftBars, measureGrid } from '../../static/editor.mjs';
import { editSelection, pasteSelection, selectionBounds } from '../core/selection.mjs';
import type { Session } from '../session';
import { $, error } from './dom';

type Point = { string: number; time: number; track: number; all?: boolean };
type Actions = {
  capture: () => void;
  commit: () => void;
  rebuild: () => void;
  select: (track: number, measure: number) => void;
};
type Column = { time: number; step: number };
type RangeAction = 'copy' | 'cut' | 'paste' | 'clear';
const rangeKeys: Record<string, RangeAction> = { c: 'copy', x: 'cut', v: 'paste', ' ': 'clear' };
type Cell = HTMLInputElement | HTMLButtonElement;

export function createGridKeys(state: Session, actions: Actions, signal: AbortSignal) {
  let anchor: Point | null = null;
  let clipboard: ReturnType<typeof editSelection> | null = null;
  const cells = () => [...$('note-grid').querySelectorAll<Cell>('[data-string]')];
  const cursor = (el: HTMLElement) => ({
    string: +el.dataset.string,
    time: +el.dataset.time,
    track: state.selected,
  });
  function focusCell(string: number, time: number) {
    const row = [...$('note-grid').querySelectorAll<Cell>(`[data-string="${string}"]`)];
    const next = row.reduce<Cell>(
      (best, el) =>
        !best || Math.abs(+el.dataset.time - time) < Math.abs(+best.dataset.time - time)
          ? el
          : best,
      null,
    );
    next?.focus();
    if (next instanceof HTMLInputElement) next.select();
    return next;
  }
  function highlight(point: Point) {
    const r = selectionBounds(state.draft, point, anchor);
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
  document.addEventListener(
    'pointerdown',
    () => {
      if (anchor) {
        anchor = null;
        for (const el of cells()) el.classList.remove('range');
      }
    },
    { signal },
  );

  function editRange(point: Point, action: RangeAction) {
    const { draft } = state;
    if (action === 'paste') {
      if (clipboard) pasteSelection(draft, point, clipboard);
      return;
    }
    const rows = editSelection(draft, selectionBounds(draft, point, anchor), action);
    if (action !== 'clear') clipboard = rows;
  }

  function finishEdit(string: number, time: number, structure = false) {
    anchor = null;
    if (structure || state.draft.measures !== state.song.bars.length) actions.rebuild();
    else actions.commit();
    focusCell(string, time);
    $('error').hidden = true;
  }

  const clipboardText = () => clipboard.rows.map((item) => item.data.values.join('\t')).join('\n');
  function handleClipboard(e: ClipboardEvent) {
    const point = cursor(e.currentTarget as Cell);
    if (
      e.type === 'paste' &&
      (!clipboard || e.clipboardData.getData('text/plain') !== clipboardText())
    )
      return;
    e.preventDefault();
    try {
      actions.capture();

      editRange(point, e.type as RangeAction);
      if (e.type !== 'paste') e.clipboardData.setData('text/plain', clipboardText());
      if (e.type !== 'copy') finishEdit(point.string, point.time);
    } catch (err) {
      error(err);
    }
  }

  function navigate(
    point: Point,
    key: string,
    columns: Column[],
    column: number,
    ctrl: boolean,
    shift: boolean,
  ) {
    const { draft, selected, editMeasure } = state;
    const track = draft.tracks[selected];
    const at = point.time;
    let { string } = point,
      target = at,
      index = selected,
      bar = editMeasure;
    const direction = ['arrowleft', 'arrowup', 'pageup'].includes(key) ? -1 : 1;
    const vertical = ['arrowup', 'arrowdown'].includes(key);
    const page = ['pageup', 'pagedown'].includes(key);

    if (shift) anchor ??= point;
    else anchor = null;
    if (key === 'pagedown' && shift) anchor.all = true;
    else if (page) index += direction;
    else if (vertical) string += track.drums ? direction : -direction;
    else if (key === 'home' || key === 'end') {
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
      actions.select(index, bar);
      string = Math.min(string, draft.tracks[index].grid.length - 1);
    }
    const next = focusCell(string, target) ?? document.activeElement;
    if (next instanceof HTMLElement && next.dataset.string !== undefined) highlight(cursor(next));
  }

  function gridKey(e: KeyboardEvent, columns: Column[], column: number, spacing: number) {
    const { draft, selected, editMeasure } = state;
    if (e.altKey || e.isComposing || e.defaultPrevented) return;
    const key = e.key.toLowerCase(),
      ctrl = e.ctrlKey || e.metaKey,
      el = e.currentTarget as Cell;
    const point = cursor(el),
      track = draft.tracks[selected],
      { step, time: at } = columns[column];
    let { string } = point;
    const vertical = key === 'arrowup' || key === 'arrowdown';
    const move =
      ['arrowleft', 'arrowright', 'enter', 'pageup', 'pagedown'].includes(key) ||
      (vertical && !ctrl) ||
      (ctrl && (key === 'home' || key === 'end'));
    if (move) {
      e.preventDefault();
      navigate(point, key, columns, column, ctrl, e.shiftKey);
      return;
    }
    if (!ctrl && key === 'i' && !track.drums) {
      e.preventDefault();
      $('note-grid').querySelector<HTMLButtonElement>(`[data-instrument="${step}"]`)?.click();
      return;
    }
    if ((ctrl && key === 't') || (!ctrl && key === 'f')) {
      e.preventDefault();
      const input = $('note-grid').querySelectorAll<HTMLInputElement>('input[type=number]')[column];
      input.focus();
      input.select();
      return;
    }
    if (ctrl && key === 'backspace') {
      e.preventDefault();
      actions.capture();
      clearTrackEffects(draft, selected, step);
      actions.rebuild();
      focusCell(string, at);
      return;
    }

    if (key === 'tab' || key === 'escape') {
      anchor = null;
      highlight(point);
      if (key === 'escape' && el instanceof HTMLInputElement) el.select();
      return;
    }
    const shiftTime = key === 'insert' || key === 'delete';
    const action = ctrl || key === ' ' ? rangeKeys[key] : undefined;
    if (!shiftTime && !vertical && !action) {
      if (!ctrl && /^[0-9x*]$/.test(key)) {
        anchor = null;
        highlight(point);
        if (el instanceof HTMLButtonElement) {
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
      actions.capture();
      if (vertical) {
        const direction = key === 'arrowup' ? 1 : -1;
        if (!moveNote(track, string, step, direction)) return;
        string += direction;
      } else if (shiftTime) {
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
        editRange(point, action);
        if (action === 'copy') return;
      }
      finishEdit(string, at, e.shiftKey && shiftTime);
    } catch (err) {
      error(err);
    }
  }

  return {
    gridKey,
    handleClipboard,
    cursor,
    focusCell,
    reset() {
      anchor = null;
    },
  };
}
export type GridKeys = ReturnType<typeof createGridKeys>;
