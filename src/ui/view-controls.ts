import { $, focusedTitle } from './dom';

export function updateTitles() {
  document.querySelectorAll<HTMLSelectElement>('.icon-select select').forEach((select) => {
    select.parentElement.title =
      select.getAttribute('aria-label') +
      ': ' +
      (select.selectedOptions[0]?.textContent || '') +
      (select.id === 'edit-measure' ? ' (⌘G / Ctrl+G)' : '');
  });
}

export function bindViewControls(redraw: () => void, signal: AbortSignal) {
  function setZoom(value: number) {
    const zoom = Math.max(40, Math.min(200, Math.round(value / 5) * 5));
    $('zoom').value = String(zoom);
    $('zoom-value').value = zoom + '%';
    $('score').style.setProperty('--measure-width', (360 * zoom) / 100 + 'px');
    $('score').style.setProperty('--system-gap', (26 * zoom) / 100 + 'px');
    $('zoom-out').disabled = zoom === 40;
    $('zoom-in').disabled = zoom === 200;

    redraw();
  }
  $('toggle-band').onclick = () => {
    const minimized = $('workspace').classList.toggle('band-minimized');
    $('toggle-band').setAttribute('aria-expanded', String(!minimized));
    $('toggle-band').setAttribute('aria-label', minimized ? 'Expand band' : 'Minimize band');
    $('toggle-band').title = focusedTitle(minimized ? 'Expand band' : 'Minimize band');
  };
  $('zoom').oninput = () => setZoom(+$('zoom').value);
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
    { passive: false, signal },
  );
  setZoom(75);
}
