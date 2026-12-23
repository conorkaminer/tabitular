# tabitular

A React and TypeScript app for viewing `.tbt` files, playing tablature with bundled instrument samples, creating scores, and exporting `.tbt` and MIDI files. File processing runs in your browser, so the same build works on GitHub Pages and a local server. Opened files are not uploaded.

All tracks appear together with measures aligned across rows. Select a track to edit it while keeping the other tracks visible.

To copy bars, click the first bar and optionally Shift-click the last. Check **All tracks** to include the band, or leave it off to copy the selected track. Click **Copy bar**, select the destination in this song or another Tabitular tab, and click **Paste bars**. The buttons use the system clipboard and may prompt for access. You can also use Cmd/Ctrl+C and Cmd/Ctrl+V outside the grid, even if the browser blocks the buttons. All-track pastes require matching track layouts in the same order. Inside the grid they still operate on notes. Paste replaces notes and articulations in existing bars of matching lengths, leaving text, tempo, instrument changes and repeats in place. Undo reverses the entire paste.

Imported track text appears above and below the tablature at its original musical position, including in the selected measure’s editing grid. Text is preserved when saving, subdividing into triplets, or inserting and removing measures.

Choose quarter, eighth, or sixteenth **triplets** from the Compose **Grid** menu. Straight and triplet notes can share a measure; their timing is preserved in playback, browser drafts, `.tbt` downloads, and MIDI exports.

Select a guitar or bass track and choose **Tuning → Custom…** to set each open string’s note and octave. Use **−** and **+** to move by one semitone. String 1 is the top row of the tab. **Apply tuning** changes the whole track while keeping fret numbers in place. **Standard** and **Drop D** reset all strings on six-string guitar and four-string bass.

On a non-drum track, click **+** in the **Inst** row or press **I** in a fret cell. Choose a General MIDI instrument and click **Save**. Click its number to edit or remove it. **Start sound** sets the track’s initial instrument. Each change applies to notes starting there until the next change. The picker shows which local sample or synth will play.

Use **Undo** and **Redo** in the Compose toolbar to restore edits to notes, drums, tempo, tuning, instruments, tracks, and measures. Keyboard shortcuts: **Cmd/Ctrl+Z** to undo, **Cmd/Ctrl+Shift+Z** or **Ctrl+Y** to redo. History keeps the last 100 edits for the current composition and resets when you create, open, or restore a draft. Undo and redo also update the browser-saved draft.

## Local development

Requires Node.js 22+ and pnpm 11.25.0 (install with `npm install -g pnpm@11.25.0`).

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL Vite prints. Python is not needed for normal app use. Use a current browser supporting CompressionStream and DecompressionStream.
Run `pnpm format` to format the frontend and JavaScript tests with Biome. Use `pnpm format:check` to check formatting without writing files and `pnpm lint` to run the recommended correctness rules.


## Local production server

```sh
pnpm build
pnpm preview
```

Alternatively, serve `dist` with any static HTTP server, such as `python3 -m http.server 8765 --directory dist`, or use the existing Python server:

```sh
python3 server.py
# Optional custom example instead of the bundled riff:
python3 server.py --sample /path/to/song.tbt --port 8766
```

The Python server requires Python 3.9+. It retains its existing API for other clients. Vite uses the bundled example by default; the Python server’s URL uses the file supplied with `--sample`.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` tests, builds, and deploys pushes to `main`; it can also be run manually. In your repository, select **Settings → Pages → Build and deployment → Source → GitHub Actions**, then push these changes. For the current repository the expected URL is https://conorkaminer.github.io/tabitular/.

Vite emits relative asset URLs (`base: './'`), so the same `dist` works at `/`, `/tabitular/`, or a custom-domain root. Soundbanks, attribution, configuration, and the example are included. No API host, credentials, or environment variables are required. Serve the build over HTTP(S), rather than opening `index.html` as a local file.

## Modules

- `src/core/binary.mjs`: bounded compression, binary reading, Windows-1252 text, and checksums.
- `src/core/tabit.mjs`: browser `.tbt` file reader (versions 1.6–2.0) and fixed-grid writer.
- `src/core/sequence.mjs` expands repeats for playback and MIDI export. The scheduler and score view rely on notes sorted by start time, as produced by the parser and `toSong`.
- `src/core/tempo.mjs` converts between score positions and seconds. `src/core/midi.mjs` writes MIDI events.
- `static/editor.mjs`, `static/keyboard.mjs` and `src/core/selection.mjs` handle score edits, note movement and clipboard ranges without DOM dependencies.
- `src/session.ts` holds the editable draft, the derived song and mixer settings. `src/app-controller.ts` coordinates edits, rendering and playback.
- `src/ui/` contains the score, grid, mixer, keyboard shortcuts, file controls and browser draft handling. `static/history.mjs` manages undo and redo snapshots.
- `src/playback/` schedules notes and routes them to Web MIDI, the synthesizer or `static/soundbanks.mjs` for sample playback.
- `src/core/sample.mjs` loads the example. `public/` contains assets copied into the build.
- `tbt.py` and `server.py`: optional Python API and local hosting.

Opened files are ready to edit: select a measure, change notes in the grid, and download the edited `.tbt` or MIDI. Imported scores preserve their original bar layout, timing, repeats, metadata, and track settings; adding tracks and measures is available for new compositions. New compositions use fixed 4/4 time and one tempo; guitar articulations are displayed but not modeled in playback. Browser drafts are separate for each origin (local and GitHub Pages); download `.tbt` files to move between them.

## Tests

```sh
pnpm test # Requires Python 3 for cross-language codec parity tests
python3 -m unittest -v
pnpm build
```

Bundled sample attribution: [NOTICE](public/soundbanks/NOTICE.txt).
