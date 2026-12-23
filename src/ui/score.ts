import { tempoMarkings, tempoMarkingsSvg } from '../core/tempo.mjs';
import { trackTextSvg } from '../core/track-text.mjs';
import { firstAtOrAfter } from '../core/sequence.mjs';
import { instrument, noteName, type Session, type Song, type Track } from '../session';
import { $, focusedTitle } from './dom';

type Bar = Song['bars'][number];

// Both the width calculation and the SVG renderer use the same measure slices.
function contents(t: Track, bar: Bar) {
  const end = bar.start + bar.length;
  const notes = t.notes.slice(firstAtOrAfter(t.notes, bar.start), firstAtOrAfter(t.notes, end));
  const texts = t.texts?.filter((text) => text.start >= bar.start && text.start < end);
  const slots = new Set([bar.start]);
  for (const note of notes) slots.add(note.start);
  for (const text of texts ?? []) slots.add(text.start);
  return { notes, texts, width: slots.size * 32 + 40 };
}

function measureSvg(
  t: Track,
  bar: Bar,
  i: number,
  w: number,
  top: number,
  height: number,
  events: ReturnType<typeof contents>,
  tempoSvg: string,
) {
  let svg = `<svg viewBox="0 0 ${w} ${height}" role="img"><text x="0" y="14" class="num">${String(i + 1).padStart(2, '0')}${bar.flags & 2 ? '  𝄆' : ''}${bar.flags & 4 ? '  repeat ×' + bar.repeats : ''}</text>`;
  for (let j = 0; j < t.strings; j++) {
    const y = 36 + top + (t.strings - 1 - j) * 21;
    svg += `<line x1="20" x2="${w}" y1="${y}" y2="${y}" stroke="#cbd0c5"/><text x="0" y="${y + 4}" font-size="10">${t.drums ? '' : noteName(t.pitches[j])}</text>`;
  }

  for (const n of events.notes) {
    const x = 30 + ((n.start - bar.start) / bar.length) * (w - 40),
      y = 36 + top + (t.strings - 1 - n.string) * 21;
    svg += `<text class="fret" x="${x}" y="${y + 4}" text-anchor="middle">${n.fret}</text>`;
    if (n.effect)
      svg += `<text x="${x + 6}" y="${y - 6}" font-size="8">${n.effect.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</text>`;
  }
  svg += `<line class="cursor" x1="30" x2="30" y1="24" y2="${height - 12}" visibility="hidden"/>`;

  return (
    svg + tempoSvg + trackTextSvg(events, bar, w, 40, 36 + top + t.strings * 21 + 4) + '</svg>'
  );
}

type Cursor = { measure: HTMLElement; line: SVGLineElement; width: number };
export function createScoreView(state: Session, signal: AbortSignal) {
  const score = $('score');
  let cursors: Cursor[][] = [];
  let lastBar = -1;
  const inlineTracks = window.matchMedia('(min-width: 541px)');
  function positionTracks() {
    const footer = $('workspace').querySelector('.band-footer');
    if (inlineTracks.matches) {
      $('band-panel').parentElement.append(score, footer);
      score.prepend($('tracks'));
    } else {
      $('band-panel').querySelector('.band-heading').after($('tracks'));
      $('band-panel').append(footer);
      $('workspace').querySelector('.view-menu').after(score);
    }
  }
  inlineTracks.addEventListener('change', positionTracks, { signal });
  positionTracks();

  function scrollIntoView(el: HTMLElement) {
    const panelWidth = inlineTracks.matches
        ? $('tracks').querySelector<HTMLElement>('.track').offsetWidth
        : 0,
      left = el.offsetLeft - panelWidth;
    if (
      left < score.scrollLeft ||
      el.offsetLeft + el.offsetWidth > score.scrollLeft + score.clientWidth
    )
      score.scrollTo({ left, behavior: 'smooth' });
  }

  // Each tick touches only the current column. Retire the previous one on a bar change.
  function moveCursor(bar: number, fraction: number, playing: boolean) {
    if (!cursors[bar]) return;
    if (bar !== lastBar) {
      for (const { measure, line } of cursors[lastBar] ?? []) {
        measure.classList.remove('active');
        line.setAttribute('visibility', 'hidden');
      }
      for (const { measure, line } of cursors[bar]) {
        measure.classList.add('active');
        line.setAttribute('visibility', 'visible');
      }
      if (playing) scrollIntoView(cursors[bar][0].measure);
      lastBar = bar;
    }
    for (const { line, width } of cursors[bar]) {
      const x = String(30 + fraction * (width - 40));
      line.setAttribute('x1', x);
      line.setAttribute('x2', x);
    }
  }

  function render(select: (track: number, measure?: number, extend?: boolean) => void) {
    const { song, selected, editMeasure } = state;
    const grid = $('note-grid');
    grid.remove();
    lastBar = -1;
    cursors = song.bars.map(() => []);
    const zoom = +$('zoom').value / 100;
    $('tuning').textContent =
      song.tracks.length + (song.tracks.length === 1 ? ' track' : ' tracks') + ' · bars aligned';
    score.replaceChildren(...(inlineTracks.matches ? [$('tracks')] : []));
    const tempoLabels = tempoMarkings(song);

    const rows = song.tracks.map((t) => song.bars.map((bar) => contents(t, bar)));
    const widths = song.bars.map((_, i) => Math.max(200, ...rows.map((row) => row[i].width)));
    widths[editMeasure] = Math.max(
      widths[editMeasure],
      220,
      grid.querySelectorAll('tr:first-of-type th').length * 32,
    );

    const tempos = song.bars.map((bar, i) => tempoMarkingsSvg(tempoLabels, bar, widths[i]));
    song.tracks.forEach((t, trackIndex) => {
      const name = instrument(state, t) + ' ' + (trackIndex + 1);
      const top = t.texts?.some((text) => text.line === 'top') ? 20 : 0,
        bottom = t.texts?.some((text) => text.line === 'bottom') ? 20 : 0,
        height = t.strings * 21 + 42 + top + bottom;
      const system = document.createElement('div');
      system.className = 'system';
      const row = document.createElement('section');
      row.className = 'score-track' + (trackIndex === selected ? ' selected' : '');
      row.style.gridRow = String(trackIndex + 1);
      row.setAttribute('aria-label', name);
      const label = document.createElement('button');
      label.className = 'score-track-label';
      label.textContent = name;
      label.title =
        focusedTitle('Select ' + label.textContent) + ' · PgUp/PgDn switches tracks in grid';
      label.setAttribute('aria-pressed', String(trackIndex === selected));

      label.onclick = () => select(trackIndex);
      row.append(label, system);
      score.append(row);
      song.bars.forEach((bar, i) => {
        const m = document.createElement('div');
        m.className = 'measure';
        m.dataset.bar = String(i);
        m.dataset.track = String(trackIndex);

        const w = widths[i];
        m.style.width = w * zoom + 'px';
        m.innerHTML = measureSvg(t, bar, i, w, top, height, rows[trackIndex][i], tempos[i]);
        const svg = m.querySelector('svg');
        svg.setAttribute('aria-label', name + ', measure ' + (i + 1));
        cursors[i].push({ measure: m, line: svg.querySelector('.cursor'), width: w });
        m.onclick = (e) => {
          if (!(e.target as Element).closest('input,button,select'))
            select(trackIndex, i, e.shiftKey);
        };
        system.append(m);
        if (trackIndex === selected && i === editMeasure) {
          m.classList.add('editing');
          svg.classList.add('editing-score');
          m.append(grid);
        }
      });
    });
  }

  return { render, moveCursor };
}
