import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parse, createTbt } from './src/core/tabit.mjs';
import { concat, number, compress, crc32 } from './src/core/binary.mjs';
import {
  newDraft,
  fromSong,
  toSong,
  enableTriplets,
  changeMeasure,
  addTrack,
  gridColumns,
} from './static/editor.mjs';
import { trackTextSvg } from './src/core/track-text.mjs';

// Inject independently encoded text bytes into real note blocks, not a text writer.
async function withText(bytes) {
  const { encoding: e } = await parse(bytes, 'text.tbt', true);
  const header = Uint8Array.from(e.header),
    meta = Uint8Array.from(e.metadata),
    n = header[5],
    fields = n * (header[3] >= 0x71 ? 17 : 14);
  meta[e.fieldOffset + fields - 2 * n] = 1;
  meta[e.fieldOffset + fields - n] = 1;
  const rows = e.rawnotes.map((r) => Uint8Array.from(r));
  for (const [space, line, byte] of [
    [0, 17, 73],
    [1, 17, 110],
    [2, 17, 116],
    [3, 17, 114],
    [4, 17, 111],
    [4, 18, 60],
    [5, 18, 38],
    [16, 17, 86],
    [17, 17, 32],
    [18, 17, 233],
    [31, 18, 33],
  ])
    rows[0][space * 20 + line] = byte;
  if (rows[1]) rows[1][10 * 20 + 18] = 66;
  // Legacy tempo shares a row with both text slots.
  if (header[3] <= 0x70) {
    rows[0][4 * 20 + 16] = 84;
    rows[0][4 * 20 + 19] = 150;
  }
  const runs = (raw) =>
    concat(number(raw.length, 2), ...Array.from(raw, (x) => Uint8Array.of(1, x)));
  const packed = await compress(meta),
    payload = concat(packed, await compress(concat(e.prefix, ...rows.map(runs), e.suffix)));
  header.set(number(packed.length, 4), 48);
  header.set(number(crc32(payload), 4), 52);
  header.set(number(64 + payload.length, 4), 56);
  header.set(number(crc32(header.subarray(0, 60)), 4), 60);
  return concat(header, payload);
}
async function fixture(version = 0x70, fractional = false) {
  if (version === 0x6f) {
    const result = spawnSync('python3', [
      '-c',
      `
import sys,struct,zlib
from test_tbt import fixture
original=fixture()
header=bytearray(original[:64])
struct.pack_into('<H',header,42,32)
size=int.from_bytes(header[48:52],'little')
# Two 16-space bars followed by 32 empty 20-byte note rows.
bars=bytes([2,0,16,0,16,1])
notes=bytes([3,0,255,0,255,0,130,0])
sys.stdout.buffer.write(header+original[64:64+size]+zlib.compress(bars+notes))
`,
    ]);
    assert.equal(result.status, 0, result.stderr.toString());
    return withText(result.stdout);
  }
  const d = newDraft('Text', 120, 2, true);
  if (fractional) enableTriplets(d);
  if (version >= 0x71) changeMeasure(d, 2); // modern effect container
  const bytes = await createTbt(d);
  bytes[3] = version;
  return withText(bytes);
}

test('all supported versions read top/bottom characters at their time positions, with Python parity', async () => {
  for (const version of [0x6f, 0x70, 0x71, 0x72]) {
    const bytes = await fixture(version),
      song = await parse(bytes, 'text.tbt'),
      texts = song.tracks[0].texts;
    assert.equal(
      texts
        .slice(0, 6)
        .filter((t) => t.line === 'top')
        .map((t) => t.text)
        .join(''),
      'Intro',
    );
    assert.deepEqual(
      texts.find((t) => t.space === 18),
      { space: 18, start: 18, line: 'top', text: 'é' },
    );
    assert.deepEqual(
      texts.find((t) => t.line === 'bottom'),
      { space: 4, start: 4, line: 'bottom', text: '<' },
    );
    const result = spawnSync(
      'python3',
      [
        '-c',
        "import sys,json;from tbt import parse;print(json.dumps(parse(sys.stdin.buffer.read(),'text.tbt')))",
      ],
      { input: bytes },
    );
    assert.equal(result.status, 0, result.stderr.toString());
    assert.deepEqual(song, JSON.parse(result.stdout));
    const draft = fromSong(await parse(bytes, 'text.tbt', true));
    assert.deepEqual((await parse(await createTbt(draft))).tracks[0].texts, texts);
    if (version <= 0x70) {
      draft.tracks[0].changes[0].value = 180;
      assert.deepEqual((await parse(await createTbt(draft))).tracks[0].texts, texts);
    }
  }
});
test('text survives triplets, browser restore, new tracks and measure insert/remove', async () => {
  const d = fromSong(await parse(await fixture(), 'text.tbt', true)),
    original = d.tracks[0].texts;
  assert.ok(gridColumns(d, 0, d.tracks[0], 4).some((c) => c.step === 1));
  enableTriplets(d);
  assert.deepEqual(
    d.tracks[0].texts,
    original.map((t) => ({ ...t, space: t.space * 3 })),
  );
  addTrack(d, 'bass');
  changeMeasure(d, 1);
  let saved = await parse(await createTbt(JSON.parse(JSON.stringify(d))));
  assert.deepEqual(saved.tracks[0].texts, toSong(d).tracks[0].texts);
  assert.equal(saved.tracks[0].texts.find((t) => t.text === 'V').start, 32);
  assert.equal(saved.tracks[1].texts[0].text, 'B');
  assert.deepEqual(saved.tracks[3].texts, []);
  changeMeasure(d, 1, true);
  saved = await parse(await createTbt(d));
  assert.deepEqual(
    saved.tracks[0].texts,
    original.map((t) => ({ ...t, space: t.space * 3 })),
  );
  changeMeasure(d, 1, true);
  saved = await parse(await createTbt(d));
  assert.ok(saved.tracks[0].texts.every((t) => t.start < 16));
});
test('fractional text timing follows the same mapping as notes', async () => {
  const d = fromSong(await parse(await fixture(0x70, true), 'text.tbt', true));
  assert.equal(d.tracks[0].texts.find((t) => t.space === 18).start, 6);
  assert.deepEqual((await parse(await createTbt(d))).tracks[0].texts, d.tracks[0].texts);
});
test('SVG text uses temporal positions, separates lines, escapes markup and respects measure boundaries', () => {
  const track = {
    texts: [
      { start: 4, line: 'top', text: '<' },
      { start: 8, line: 'bottom', text: '&' },
      { start: 16, line: 'top', text: 'x' },
    ],
  };
  const svg = trackTextSvg(track, { start: 0, length: 16 }, 200, 40, 170);
  assert.match(svg, /x="70" y="40"[^>]*>&lt;<\/text>/);
  assert.match(svg, /x="110" y="170"[^>]*>&amp;<\/text>/);
  assert.equal((svg.match(/class="track-text"/g) ?? []).length, 2);
  assert.equal(trackTextSvg({}, { start: 0, length: 16 }, 200, 40, 170), '');
});

test('parsed text can be saved without an imported binary container', async () => {
  const song = await parse(await fixture());
  const d = fromSong(song); // The optional Python sample endpoint provides parsed data only.
  assert.deepEqual((await parse(await createTbt(d))).tracks[0].texts, song.tracks[0].texts);
  addTrack(d, 'bass');
  assert.deepEqual((await parse(await createTbt(d))).tracks[0].texts, song.tracks[0].texts);
});
