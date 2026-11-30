// Reads the text of a Drive file the student can open (Google Docs/Slides/Sheets and PDFs).
const DRIVE = 'https://www.googleapis.com/drive/v3';
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_CHARS_PER_FILE = 15000;

async function dFetch(path, token, asBuffer) {
  const res = await fetch(DRIVE + path, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    let detail = '';
    try { detail = ((await res.json()).error || {}).message || ''; } catch { /* ignore */ }
    const err = new Error('Drive ' + res.status);
    err.status = res.status;
    err.detail = String(detail).slice(0, 200);
    throw err;
  }
  return asBuffer ? Buffer.from(await res.arrayBuffer()) : res.json();
}

const clean = (t) => String(t || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

async function fileText(id, token, maxChars = MAX_CHARS_PER_FILE) {
  const fid = encodeURIComponent(id);
  const meta = await dFetch(`/files/${fid}?fields=name,mimeType,size&supportsAllDrives=true`, token);
  const mt = meta.mimeType;
  let text;
  if (mt === 'application/vnd.google-apps.document' || mt === 'application/vnd.google-apps.presentation') {
    text = (await dFetch(`/files/${fid}/export?mimeType=text/plain`, token, true)).toString('utf8');
  } else if (mt === 'application/vnd.google-apps.spreadsheet') {
    text = (await dFetch(`/files/${fid}/export?mimeType=text/csv`, token, true)).toString('utf8');
  } else if (mt === 'application/pdf') {
    if (Number(meta.size) > MAX_BYTES) throw new Error('PDF is larger than 15 MB');
    const buf = await dFetch(`/files/${fid}?alt=media&supportsAllDrives=true`, token, true);
    try {
      const { PDFParse } = require('pdf-parse'); // v2 (needs Node 20.16+ / 22.3+)
      const parser = new PDFParse({ data: buf });
      try { text = (await parser.getText({ pageJoiner: '' })).text; } finally { await parser.destroy(); }
    } catch (e) { text = ''; }
    if (clean(text).length < 30) text = await require('./visionText').visionText(buf, 'application/pdf'); // scanned PDF
  } else if (/^image\/(png|jpeg|webp|heic|heif)$/.test(mt)) {
    if (Number(meta.size) > 10 * 1024 * 1024) throw new Error('image is larger than 10 MB');
    const buf = await dFetch(`/files/${fid}?alt=media&supportsAllDrives=true`, token, true);
    text = await require('./visionText').visionText(buf, mt);
  } else if (mt === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    || mt === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    if (Number(meta.size) > 25 * 1024 * 1024) throw new Error('file is larger than 25 MB');
    const buf = await dFetch(`/files/${fid}?alt=media&supportsAllDrives=true`, token, true);
    const office = require('./officeText');
    text = mt.includes('presentationml') ? await office.pptxText(buf) : await office.docxText(buf);
  } else if (mt === 'text/plain') {
    text = (await dFetch(`/files/${fid}?alt=media&supportsAllDrives=true`, token, true)).toString('utf8');
  } else {
    throw new Error('this file type is not supported yet (' + mt + ') - PDF, Google Docs/Slides/Sheets, PPTX, DOCX, images and text files work');
  }
  text = clean(text);
  if (text.length < 30) throw new Error('no readable text found (a scanned/image-only file?)');
  return { title: meta.name, text: text.slice(0, maxChars) };
}

function driveReason(e) {
  const d = String(e.detail || '');
  if (e.status === 401 || e.status === 403) {
    if (/has not been used|disabled|accessNotConfigured|not enabled/i.test(d)) {
      return 'the Google Drive API is not enabled in your Google Cloud project (APIs & Services > Library > Google Drive API > Enable)';
    }
    if (/insufficient|scope/i.test(d)) {
      return 'Drive permission was not granted - click Connect Google Classroom and tick the Drive checkbox';
    }
    return 'Google refused access to this file' + (d ? ' (' + d + ')' : '');
  }
  if (e.status === 404) return 'file not found, or your account cannot open it';
  return e.message || 'could not be read';
}

module.exports = { fileText, driveReason };
