const JSZip = require('jszip');

const decode = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, '&');

function paragraphs(xml, pTag, tTag) {
  const out = [];
  const pRe = new RegExp('<' + pTag + '[ >][\\s\\S]*?</' + pTag + '>', 'g');
  const tRe = new RegExp('<' + tTag + '(?: [^>]*)?>([\\s\\S]*?)</' + tTag + '>', 'g');
  for (const p of xml.match(pRe) || []) {
    const text = [...p.matchAll(tRe)].map((m) => decode(m[1])).join('');
    if (text.trim()) out.push(text.trim());
  }
  return out;
}

const num = (name) => Number(name.match(/(\d+)\.xml$/)[1]);

async function pptxText(buf) {
  const zip = await JSZip.loadAsync(buf);
  const slides = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => num(a) - num(b))
    .slice(0, 200);
  const out = [];
  for (const n of slides) {
    const lines = paragraphs(await zip.file(n).async('string'), 'a:p', 'a:t');
    const notesFile = zip.file('ppt/notesSlides/notesSlide' + num(n) + '.xml');
    const notes = notesFile ? paragraphs(await notesFile.async('string'), 'a:p', 'a:t').filter((l) => !/^\d+$/.test(l)) : [];
    if (lines.length || notes.length) out.push('Slide ' + num(n) + ':\n' + lines.join('\n') + (notes.length ? '\nSpeaker notes: ' + notes.join(' ') : ''));
  }
  return out.join('\n\n');
}

async function docxText(buf) {
  const zip = await JSZip.loadAsync(buf);
  const f = zip.file('word/document.xml');
  if (!f) throw new Error('not a valid Word file');
  return paragraphs(await f.async('string'), 'w:p', 'w:t').join('\n');
}

module.exports = { pptxText, docxText };
