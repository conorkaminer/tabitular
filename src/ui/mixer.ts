import { BANKS, defaultBank } from '../../static/soundbanks.mjs';
import { instrument, noteName, type Session } from '../session';
import { $, focusedTitle } from './dom';

type MixerActions = {
  select: (i: number) => void;
  remove: (i: number) => void;
  changeBank: (i: number, name: string) => void;
  remix: () => void;
};

export function renderTracks(state: Session, actions: MixerActions) {
  const { song, draft, selected, muted, solo, gains, bankChoices } = state;
  $('tracks').replaceChildren();
  song.tracks.forEach((t, i) => {
    const name = instrument(state, t) + ' ' + (i + 1);
    const el = document.createElement('div');
    el.className = 'track' + (i === selected ? ' selected' : '');
    el.style.gridRow = String(i + 1);
    el.tabIndex = 0;
    el.title = focusedTitle('Select ' + name);
    el.setAttribute('aria-pressed', String(i === selected));
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', 'Select ' + name);
    el.innerHTML = `<div class="track-top"><span class="track-num">0${i + 1}</span><strong>${name}</strong></div>
<small>${t.strings} strings · ${t.drums ? 'Percussion' : t.pitches.map(noteName).join(' ')}</small>
<button data-mix="muted" class="${muted[i] ? 'on' : ''}" title="Mute track ${i + 1} (Enter when focused)" aria-label="Mute track ${i + 1}">M</button>
<button data-mix="solo" class="${solo[i] ? 'on' : ''}" title="Solo track ${i + 1} (Enter when focused)" aria-label="Solo track ${i + 1}">S</button>
<input aria-label="Volume track ${i + 1}" type="range" min="0" max="1" step="0.01" value="${gains[i]}">`;

    const select = () => actions.select(i);
    el.onclick = select;
    el.onkeydown = (e) => {
      if (e.target === el && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        select();
      }
    };

    el.querySelectorAll<HTMLButtonElement>('[data-mix]').forEach((button) => {
      const flags = button.dataset.mix === 'solo' ? solo : muted;
      button.onclick = (e) => {
        e.stopPropagation();
        flags[i] = !flags[i];
        button.classList.toggle('on', flags[i]);
        actions.remix();
      };
    });
    const remove = document.createElement('button');
    remove.className = 'remove-track';
    remove.setAttribute('aria-label', 'Remove track ' + (i + 1));
    remove.title =
      draft?.tracks.length <= 1 ? 'Keep at least one track' : focusedTitle('Remove ' + name);
    remove.disabled = !draft || draft.tracks.length <= 1;
    remove.innerHTML =
      '<img class="control-icon" src="icons/remix/delete-bin-line.svg" alt="" aria-hidden="true">';
    remove.onclick = (e) => {
      e.stopPropagation();
      actions.remove(i);
    };
    el.querySelector('.track-top').append(remove);
    const label = document.createElement('label');
    label.className = 'sound-label';
    label.textContent = 'SOUND';
    const selectBank = document.createElement('select');
    selectBank.className = 'sound-select';
    selectBank.setAttribute('aria-label', 'Sound for track ' + (i + 1));

    selectBank.add(
      new Option('From file · ' + (BANKS[defaultBank(t)]?.label || 'Basic synth'), ''),
    );
    for (const [key, bank] of Object.entries(BANKS)) {
      if (('drums' in bank && bank.drums) === t.drums) selectBank.add(new Option(bank.label, key));
    }
    selectBank.value = bankChoices[i] || '';
    selectBank.onclick = (e) => e.stopPropagation();
    selectBank.onkeydown = (e) => e.stopPropagation();

    selectBank.onchange = () => actions.changeBank(i, selectBank.value);
    label.append(selectBank);
    el.append(label);

    const volume = el.querySelector('input');
    volume.onclick = (e) => e.stopPropagation();
    volume.oninput = () => {
      gains[i] = +volume.value;
    };
    $('tracks').append(el);
  });
}
