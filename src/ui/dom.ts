type Controls = {
  input:
    | 'bar-all'
    | 'file'
    | 'tempo'
    | 'seek'
    | 'zoom'
    | 'new-title'
    | 'new-tempo'
    | 'new-measures';
  select:
    | 'output'
    | 'new-template'
    | 'edit-measure'
    | 'edit-resolution'
    | 'edit-tuning'
    | 'add-kind';
  button:
    | 'export'
    | 'copy-bars'
    | 'paste-bars'
    | 'undo'
    | 'redo'
    | 'add-track'
    | 'add-measure'
    | 'insert-measure'
    | 'remove-measure'
    | 'zoom-out'
    | 'zoom-in';
  dialog: 'new-dialog' | 'tuning-dialog';
  output: 'zoom-value';
  form: 'new-form' | 'tuning-form';
};
type Elements = { [Tag in keyof Controls as Controls[Tag]]: HTMLElementTagNameMap[Tag] };

export function $<Id extends string>(id: Id): (Elements & Record<string, HTMLElement>)[Id] {
  return document.getElementById(id) as (Elements & Record<string, HTMLElement>)[Id];
}

export function focusedTitle(label: string) {
  return label + ' (Enter when focused)';
}

export function error(e: unknown) {
  $('error').textContent = e instanceof Error ? e.message : String(e);
  $('error').hidden = false;
}
