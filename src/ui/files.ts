import { fromSong, newDraft } from '../../static/editor.mjs';
import { parse, createTbt } from '../core/tabit.mjs';
import { midi } from '../core/midi.mjs';
import { loadExample } from '../core/sample.mjs';
import type { Draft, Session } from '../session';
import { DRAFT_KEY } from './draft-history';
import { $, error } from './dom';

function download(bytes: BlobPart, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function bindFiles(state: Session, open: (draft: Draft) => void, signal: AbortSignal) {
  async function load(file?: File) {
    try {
      const song = file
        ? await parse(await file.arrayBuffer(), file.name, true)
        : await loadExample();
      if (!signal.aborted) open(fromSong(song));
    } catch (e) {
      if (!signal.aborted) error(e);
    }
  }

  $('file').onchange = async () => {
    const file = $('file').files[0];
    if (file) await load(file);
    if (!signal.aborted) $('file').value = '';
  };
  $('sample').onclick = () => load();
  document.addEventListener(
    'dragover',
    (e) => {
      e.preventDefault();
      document.body.classList.add('drag');
    },
    { signal },
  );
  document.addEventListener('dragleave', () => document.body.classList.remove('drag'), { signal });
  document.addEventListener(
    'drop',
    (e) => {
      e.preventDefault();
      document.body.classList.remove('drag');
      const file = e.dataTransfer.files[0];
      if (file) load(file);
    },
    { signal },
  );

  $('new-tab').onclick = () => {
    try {
      $('restore-draft').hidden = !localStorage.getItem(DRAFT_KEY);
    } catch {
      $('restore-draft').hidden = true;
    }
    $('new-dialog').showModal();
  };
  $('cancel-new').onclick = () => $('new-dialog').close();
  $('new-form').onsubmit = (e) => {
    e.preventDefault();
    open(
      newDraft(
        $('new-title').value,
        +$('new-tempo').value,
        +$('new-measures').value,
        $('new-template').value === 'band',
      ),
    );
    $('new-dialog').close();
  };
  $('restore-draft').onclick = async () => {
    try {
      const restored = JSON.parse(localStorage.getItem(DRAFT_KEY));
      await createTbt(restored);
      if (!signal.aborted) open(restored);
    } catch (e) {
      if (!signal.aborted) error(e);
    } finally {
      if (!signal.aborted) $('new-dialog').close();
    }
  };

  $('export').onclick = async () => {
    try {
      const { draft, song } = state;
      const bytes = midi(await parse(await createTbt(draft), song.filename));
      download(bytes, 'audio/midi', song.filename.replace(/\.tbt$/i, '') + '.mid');
    } catch (e) {
      error(e);
    }
  };

  $('save-tbt').onclick = async () => {
    try {
      const { draft } = state;
      const filename = (draft.title.replace(/[\\/:*?"<>|]/g, '_') || 'Untitled') + '.tbt';

      download(await createTbt(draft), 'application/octet-stream', filename);
      $('draft-status').textContent = 'Downloaded .tbt · your draft is also kept in this browser.';
    } catch (e) {
      error(e);
    }
  };
}
