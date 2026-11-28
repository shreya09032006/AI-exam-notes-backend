// Reads a student's Google Classroom text (announcements, materials, assignments).
// The browser gets a short-lived Google access token and sends it with each request;
// we never store it.
const { fileText } = require('../services/driveText');
const BASE = 'https://classroom.googleapis.com/v1';

async function gFetch(path, token) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const err = new Error(`Classroom API ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function sendError(res, err) {
  if (err.status === 401 || err.status === 403) {
    return res.status(400).json({
      message: 'Google access expired or Classroom permission was not granted - click Reconnect Google and allow all requested permissions.',
    });
  }
  console.error('Classroom error:', err.message);
  return res.status(502).json({ message: 'Could not read Google Classroom right now. Please try again.' });
}

const clean = (t) => String(t || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// Attachments (Drive files, links, videos) are listed by title only - their contents are not read.
function attachmentLines(materials = []) {
  return materials
    .map((m) => {
      const t = (m.driveFile && m.driveFile.driveFile && m.driveFile.driveFile.title)
        || (m.link && m.link.title) || (m.youtubeVideo && m.youtubeVideo.title) || (m.form && m.form.title);
      return t ? `[Attachment: ${t}]` : null;
    })
    .filter(Boolean);
}

const withAttachments = (text, materials) => clean([text, ...attachmentLines(materials)].filter(Boolean).join('\n'));

// Drive files attached to a post (ids only; contents are read later, only for ticked posts).
const driveFiles = (materials = []) =>
  materials
    .map((m) => m.driveFile && m.driveFile.driveFile)
    .filter((f) => f && f.id)
    .map((f) => ({ id: f.id, title: f.title || 'File' }));

exports.listCourses = async (req, res) => {
  const { accessToken } = req.body;
  if (!accessToken) return res.status(400).json({ message: 'Missing Google access token' });
  try {
    const data = await gFetch('/courses?courseStates=ACTIVE&pageSize=50', accessToken);
    res.json({ courses: (data.courses || []).map((c) => ({ id: c.id, name: c.name, section: c.section || '' })) });
  } catch (err) {
    sendError(res, err);
  }
};

exports.listContent = async (req, res) => {
  const { accessToken, courseId } = req.body;
  if (!accessToken || !courseId) return res.status(400).json({ message: 'Missing access token or course' });
  const id = encodeURIComponent(courseId);

  const [ann, work, mats] = await Promise.allSettled([
    gFetch(`/courses/${id}/announcements?pageSize=30`, accessToken),
    gFetch(`/courses/${id}/courseWork?pageSize=30`, accessToken),
    gFetch(`/courses/${id}/courseWorkMaterials?pageSize=30`, accessToken),
  ]);

  const results = [['announcements', ann], ['assignments', work], ['materials', mats]];
  const failed = results.filter(([, r]) => r.status === 'rejected').map(([name]) => name);
  if (failed.length === 3) return sendError(res, ann.reason);

  const items = [];
  if (ann.status === 'fulfilled') {
    for (const a of ann.value.announcements || []) {
      const text = withAttachments(a.text, a.materials);
      items.push({ id: `a-${a.id}`, type: 'Announcement', title: clean(a.text).split('\n')[0].slice(0, 70) || 'Announcement', text, date: a.updateTime, files: driveFiles(a.materials) });
    }
  }
  if (work.status === 'fulfilled') {
    for (const w of work.value.courseWork || []) {
      items.push({ id: `w-${w.id}`, type: 'Assignment', title: w.title || 'Assignment', text: withAttachments(w.description, w.materials), date: w.updateTime, files: driveFiles(w.materials) });
    }
  }
  if (mats.status === 'fulfilled') {
    for (const m of mats.value.courseWorkMaterial || []) {
      items.push({ id: `m-${m.id}`, type: 'Material', title: m.title || 'Material', text: withAttachments(m.description, m.materials), date: m.updateTime, files: driveFiles(m.materials) });
    }
  }

  const useful = items
    .filter((i) => i.text.length > 20)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 60);
  res.json({ items: useful, failed });
};

const friendly = (e) => {
  if (e.status === 401 || e.status === 403) return 'Drive permission missing - click Reconnect Google, tick the Drive box, and make sure the Google Drive API is enabled';
  if (e.status === 404) return 'file not found or you do not have access';
  return e.message || 'could not be read';
};

exports.extractFiles = async (req, res) => {
  const { accessToken, fileIds, topic, budget } = req.body;
  const cap = Math.min(15000, Math.max(2000, Number(budget) || 15000));
  if (!accessToken || !Array.isArray(fileIds)) return res.status(400).json({ message: 'Missing access token or files' });
  const ids = [...new Set(fileIds.filter((x) => typeof x === 'string'))].slice(0, 10);
  const files = await Promise.all(ids.map(async (id) => {
    try {
      const r = await fileText(id, accessToken, 150000);
      return { id, title: r.title, text: require('../services/classroomGather').relevant(r.text, typeof topic === 'string' ? topic : '', cap) };
    }
    catch (e) { console.warn('Drive read failed for ' + id + ': ' + e.message + ' ' + (e.detail || '')); return { id, error: require('../services/driveText').driveReason(e) }; }
  }));
  res.json({ files });
};

exports.gather = async (req, res) => {
  const { accessToken, topic } = req.body;
  if (!accessToken || typeof topic !== 'string' || !topic.trim()) return res.status(400).json({ message: 'Missing access token or topic' });
  try {
    res.json(await require('../services/classroomGather').gather(accessToken, topic.trim().slice(0, 200)));
  } catch (err) {
    if (err.userMessage) return res.status(400).json({ message: err.userMessage });
    sendError(res, err);
  }
};
