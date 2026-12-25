// =============================================================
//  lesson-store.js — where a lecturer's lessons are kept
//
//  A "lesson" is one 3D model plus whatever the lecturer attached to
//  each of its layers (articles, notes, links, files, questions).
//  There is no server: lessons are saved in this browser (IndexedDB,
//  which can hold big files such as the model), and a lesson travels
//  to students as one exported file (*.balesson, plain JSON inside).
//
//  The lesson object:
//    {
//      format: 'building-anatomy-lesson', version: 1,
//      id, title, lecturer, course, intro, created, updated,
//      model:  { name, blob },                 the .glb / .gltf file
//      layers: { "<layer key>": {
//                  label,                      name shown to students
//                  hidden,                     true: not shown to students
//                  items: [ … ] } }            see ITEM TYPES below
//    }
//  ITEM TYPES (each item also has an id):
//    { type: 'article',  slug }                an article of this site
//    { type: 'note',     text }                the lecturer's own text (Markdown)
//    { type: 'link',     url, title }          a web page, video…
//    { type: 'file',     name, mime, blob }    a PDF, image, slide deck…
//    { type: 'question', q, options: [..], answer, explain }
// =============================================================

export const FORMAT = 'building-anatomy-lesson';
export const EXT = '.balesson';

const DB_NAME = 'building-anatomy';
const STORE = 'lessons';

// The database is opened once per page and then reused.
let dbPromise = null;
function openDB() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; }; // another tab upgrades it
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Saving was cancelled (is the browser storage full?)'));
  });
}

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function newLesson({ title = '', modelName, modelBlob }) {
  const now = Date.now();
  return {
    format: FORMAT, version: 1, id: newId(),
    title, lecturer: '', course: '', intro: '',
    created: now, updated: now,
    model: { name: modelName, blob: modelBlob },
    layers: {},
  };
}

export const listLessons = async () =>
  ((await tx('readonly', s => s.getAll())) || []).sort((a, b) => b.updated - a.updated);
export const countLessons = () => tx('readonly', s => s.count());
export const getLesson = id => tx('readonly', s => s.get(id));
export const deleteLesson = id => tx('readwrite', s => s.delete(id));
export function saveLesson(lesson) {
  lesson.updated = Date.now();
  return tx('readwrite', s => s.put(lesson));
}

// The settings of one layer, created empty on first use.
export const layerOf = (lesson, key) => (lesson.layers[key] ??= { label: '', hidden: false, items: [] });

// ---------- Export / import: one self-contained file ----------
// Files (the model, attached PDFs…) are written inside as base64 text.
const blobToB64 = blob => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});
function b64ToBlob(b64, mime = 'application/octet-stream') {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export async function exportLesson(lesson) {
  const out = structuredClone({ ...lesson, model: { name: lesson.model.name } });
  out.model.data = await blobToB64(lesson.model.blob);
  for (const layer of Object.values(out.layers)) {
    for (const item of layer.items) {
      if (item.type === 'file' && item.blob) { item.data = await blobToB64(item.blob); delete item.blob; }
    }
  }
  return new Blob([JSON.stringify(out)], { type: 'application/json' });
}

// Read an exported lesson file back. Anything unexpected is dropped, since
// the file may come from anywhere.
export async function parseLessonFile(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error('not-a-lesson'); }
  if (raw?.format !== FORMAT || !raw.model?.data) throw new Error('not-a-lesson');
  const str = v => (typeof v === 'string' ? v : '');
  const lesson = {
    format: FORMAT, version: 1,
    id: str(raw.id) || newId(),
    title: str(raw.title), lecturer: str(raw.lecturer), course: str(raw.course), intro: str(raw.intro),
    created: Number(raw.created) || Date.now(), updated: Number(raw.updated) || Date.now(),
    model: { name: str(raw.model.name) || 'model.glb', blob: b64ToBlob(raw.model.data, 'model/gltf-binary') },
    layers: {},
  };
  for (const [key, l] of Object.entries(raw.layers || {})) {
    const items = [];
    for (const it of Array.isArray(l?.items) ? l.items : []) {
      const id = str(it?.id) || newId();
      if (it?.type === 'article') items.push({ id, type: 'article', slug: str(it.slug).replace(/[^\w-]/g, '') });
      else if (it?.type === 'note') items.push({ id, type: 'note', text: str(it.text) });
      else if (it?.type === 'link') items.push({ id, type: 'link', url: str(it.url), title: str(it.title) });
      else if (it?.type === 'file' && it.data) items.push({ id, type: 'file', name: str(it.name), mime: str(it.mime), blob: b64ToBlob(it.data, str(it.mime)) });
      else if (it?.type === 'question') {
        const options = (Array.isArray(it.options) ? it.options : []).map(str);
        items.push({ id, type: 'question', q: str(it.q), options, answer: Math.max(0, Number(it.answer) || 0), explain: str(it.explain) });
      }
    }
    lesson.layers[key] = { label: str(l?.label), hidden: !!l?.hidden, items };
  }
  return lesson;
}

export function download(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export const fileName = lesson =>
  (lesson.title || 'lesson').trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-').slice(0, 60) + EXT;
