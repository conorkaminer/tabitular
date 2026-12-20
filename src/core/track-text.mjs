// Each text character belongs to a track space, just like a note.
const escapeText = (text) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
export function trackTextSvg(track, bar, width, topY, bottomY) {
  return (track.texts ?? [])
    .filter((text) => text.start >= bar.start && text.start < bar.start + bar.length)
    .map((text) => {
      const x = 30 + ((text.start - bar.start) / bar.length) * (width - 40),
        y = text.line === 'top' ? topY : bottomY;
      return `<text class="track-text" x="${x}" y="${y}" font-size="12" text-anchor="middle" xml:space="preserve">${escapeText(text.text)}</text>`;
    })
    .join('');
}
