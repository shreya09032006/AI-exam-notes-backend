// Finds the Google Classroom material (posts + Drive files) that matches a topic,
// across all of the student's active classes, and returns it as source text for note generation.
const { fileText, driveReason } = require('./driveText');

const BASE = 'https://classroom.googleapis.com/v1';
const BUDGET = 18000;      // total characters of source text we return
const MAX_FILES = 6;       // Drive files read per request
const STOP = new Set(('the and for with from that this these those what how why when which who are was were not but you your our ' +
  'about into onto over under between explain notes note make give create write generate topic please').split(' '));

const userErr = (m) => Object.assign(new Error(m), { userMessage: m });

async function gFetch(path, token) {
  const res = await fetch(BASE + path, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const err = new Error('Classroom API ' + res.status);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

const clean = (t) => String(t || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

function stemsOf(topic) {
  const words = String(topic).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const keep = words.filter((w) => w.length >= 3 && !STOP.has(w));
  return [...new Set(keep.map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w)))];
}

// 5 points for every topic word that appears, plus 1 per occurrence (max 10)
function scoreOf(text, stems) {
  const low = String(text || '').toLowerCase();
  let s = 0;
  for (const st of stems) {
    const n = low.split(st).length - 1;
    if (n) s += 5 + Math.min(n, 10);
  }
  return s;
}

function attachmentInfo(materials = []) {
  const files = [];
  const names = [];
  for (const m of materials) {
    const d = m.driveFile && m.driveFile.driveFile;
    if (d && d.id) { files.push({ id: d.id, title: d.title || 'File' }); names.push(d.title || ''); }
    else {
      const t = (m.link && m.link.title) || (m.youtubeVideo && m.youtubeVideo.title) || (m.form && m.form.title);
      if (t) names.push(t);
    }
  }
  return { files, names };
}

function chunksOf(text, size = 1000) {
  const out = [];
  let cur = '';
  for (const line of text.split('\n')) {
    if (cur && cur.length + line.length > size) { out.push(cur); cur = ''; }
    cur += line + '\n';
  }
  if (cur.trim()) out.push(cur);
  return out;
}

const reason = (msg) => (/^Drive (401|403)/.test(msg) ? 'Drive permission missing' : msg);

async function gather(token, topic) {
  const stems = stemsOf(topic);
  if (!stems.length) throw userErr('Type a more specific topic, for example "TCP congestion control".');

  const { courses = [] } = await gFetch('/courses?courseStates=ACTIVE&pageSize=50', token);
  if (!courses.length) throw userErr('No active Google Classroom classes were found on this Google account.');

  const perCourse = await Promise.all(courses.slice(0, 12).map(async (c) => {
    const id = encodeURIComponent(c.id);
    const [ann, work, mats] = await Promise.allSettled([
      gFetch(`/courses/${id}/announcements?pageSize=30`, token),
      gFetch(`/courses/${id}/courseWork?pageSize=30`, token),
      gFetch(`/courses/${id}/courseWorkMaterials?pageSize=30`, token),
    ]);
    const items = [];
    const add = (type, rawId, title, text, materials, date) => {
      const { files, names } = attachmentInfo(materials);
      items.push({ id: `${c.id}-${rawId}`, course: c.name, type, title: clean(title).slice(0, 80) || type, text: clean(text), files, names, date });
    };
    if (ann.status === 'fulfilled') for (const a of ann.value.announcements || []) add('Announcement', 'a' + a.id, clean(a.text).split('\n')[0], a.text, a.materials, a.updateTime);
    if (work.status === 'fulfilled') for (const w of work.value.courseWork || []) add('Assignment', 'w' + w.id, w.title, w.description, w.materials, w.updateTime);
    if (mats.status === 'fulfilled') for (const m of mats.value.courseWorkMaterial || []) add('Material', 'm' + m.id, m.title, m.description, m.materials, m.updateTime);
    return { items, failed: [ann, work, mats].every((r) => r.status === 'rejected') ? (ann.reason || new Error('Classroom error')) : null };
  }));

  if (perCourse.every((p) => p.failed)) throw perCourse[0].failed;
  const ranked = perCourse.flatMap((p) => p.items)
    .map((i) => ({ ...i, score: scoreOf(i.title, stems) * 3 + scoreOf(i.text, stems) + scoreOf(i.names.join(' '), stems) * 2 }))
    .sort((a, b) => b.score - a.score);

  // Which Drive files to read: those on matching posts first, then a few recent file posts
  const wanted = [];
  const seen = new Set();
  const addFiles = (it) => {
    for (const f of it.files) {
      if (wanted.length < MAX_FILES && !seen.has(f.id)) { seen.add(f.id); wanted.push({ ...f, course: it.course }); }
    }
  };
  ranked.filter((i) => i.score > 0).forEach(addFiles);
  ranked.filter((i) => i.score === 0 && i.files.length)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 4).forEach(addFiles);

  const read = [];
  const skipped = [];
  for (let i = 0; i < wanted.length; i += 3) {
    const got = await Promise.all(wanted.slice(i, i + 3).map(async (f) => {
      try { return { f, r: await fileText(f.id, token, 150000) }; }
      catch (e) { console.warn('Drive read failed for ' + f.title + ': ' + e.message + ' ' + (e.detail || '')); return { f, err: driveReason(e) }; }
    }));
    for (const g of got) (g.r ? read : skipped).push(g.r ? g : `${g.f.title} (${g.err})`);
  }

  const pieces = [];
  for (const it of ranked) {
    if (it.score > 0 && it.text.length > 20) {
      pieces.push({ key: 'p-' + it.id, header: `### [${it.course}] ${it.type}: ${it.title}`, text: it.text.slice(0, 2000), score: it.score, order: 0, course: it.course, title: it.title });
    }
  }
  for (const { f, r } of read) {
    const cs = chunksOf(r.text);
    const scores = cs.map((c) => scoreOf(c, stems));
    cs.forEach((c, idx) => {
      const near = (scores[idx - 1] || 0) > 0 || (scores[idx + 1] || 0) > 0; // neighbours continue the explanation
      if (scores[idx] > 0 || near) pieces.push({ key: 'f-' + f.id, header: `### [${f.course}] File: ${r.title || f.title}`, text: c.slice(0, 1500), score: scores[idx] > 0 ? scores[idx] + 1 : 0.5, order: idx, course: f.course, title: r.title || f.title });
    });
  }

  if (!pieces.length) {
    const why = skipped.length ? ` (${skipped.length} file(s) could not be read: ${skipped.slice(0, 3).join('; ')})` : '';
    throw userErr(`Nothing in your Classroom matches "${topic}". Try the words your teacher used, such as the unit or chapter name.${why}`);
  }

  pieces.sort((a, b) => b.score - a.score);
  let used = 0;
  const chosen = [];
  for (const p of pieces) {
    if (used + p.text.length > BUDGET) continue;
    chosen.push(p);
    used += p.text.length;
  }

  const groups = new Map();
  for (const p of chosen) {
    if (!groups.has(p.key)) groups.set(p.key, { header: p.header, parts: [] });
    groups.get(p.key).parts.push(p);
  }
  const sourceContent = [...groups.values()]
    .map((g) => g.header + '\n' + g.parts.sort((a, b) => a.order - b.order).map((p) => clean(p.text)).join('\n...\n'))
    .join('\n\n');

  return {
    subject: chosen[0].course,
    sourceContent,
    sources: [...new Map(chosen.map((p) => [p.key, { course: p.course, title: p.title }])).values()].slice(0, 8),
    skipped,
  };
}

function relevant(text, topic, budget) {
  if (text.length <= budget) return text;
  const stems = stemsOf(topic || '');
  if (!stems.length) return text.slice(0, budget);
  const cs = chunksOf(text);
  const scores = cs.map((c) => scoreOf(c, stems));
  if (!scores.some((x) => x > 0)) return text.slice(0, budget);
  const cand = [];
  cs.forEach((c, i) => {
    const near = (scores[i - 1] || 0) > 0 || (scores[i + 1] || 0) > 0;
    if (scores[i] > 0 || near) cand.push({ i, c: c.slice(0, 1500), s: scores[i] > 0 ? scores[i] : 0.5 });
  });
  cand.sort((a, b) => b.s - a.s);
  let used = 0;
  const pick = [];
  for (const p of cand) {
    if (used + p.c.length > budget) continue;
    pick.push(p);
    used += p.c.length;
  }
  return pick.sort((a, b) => a.i - b.i).map((p) => p.c.trim()).join('\n...\n');
}

module.exports = { gather, relevant };
