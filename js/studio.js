// =============================================================
//  studio.js — the lesson studio (studio.html), for lecturers
//
//  1. My lessons: start a lesson from a 3D model file, or open,
//     preview, export and delete the lessons saved in this browser.
//  2. Editing a lesson (#/<id>): the model in 3D with its layers listed.
//     Click a layer and attach content to it: articles of this site,
//     your own notes, links, files and check questions.
//  Lessons are kept by js/lesson-store.js (in this browser) and reach
//  students as an exported file, opened in lesson.html.
// =============================================================
import './page.js';
import { t, lang } from './i18n.js';
import { icon } from './icons.js';
import { esc, hashParts, getJSON, chooseFile, dropTarget, dropZone, moveTip } from './ui.js';
import {
  listLessons, getLesson, saveLesson, deleteLesson, newLesson, newId, layerOf,
  exportLesson, parseLessonFile, download, fileName, EXT,
} from './lesson-store.js';

document.title = t('studioTitle');
const app = document.getElementById('app');
const topActions = document.getElementById('top-actions');
const LTitle = a => (lang === 'he' && a.title_he) || a.title;
const fmtDate = ms => new Date(ms).toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtSize = b => b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`;
const MODEL_TYPES = '.glb,.gltf';

const LIBRARY = await getJSON('content/library.json').then(d => d.articles).catch(() => []);

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.hidden = true), 2600);
}

// A file dropped beside a drop area would make the browser leave the page.
for (const ev of ['dragover', 'drop']) addEventListener(ev, e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });

// ---------- Routing ----------
let editor = null; // the open lesson editor, if any
let routeId = 0;
async function route() {
  const me = ++routeId;
  const id = hashParts()[0];
  editor?.leave(); editor = null;
  topActions.innerHTML = '';
  if (id) {
    const lesson = await getLesson(id).catch(() => null);
    if (me !== routeId) return;
    if (lesson) {
      // Another page may be chosen while a big model is still being read.
      const opened = await openEditor(lesson, () => me === routeId);
      if (me === routeId) editor = opened; else opened.leave();
      return;
    }
    toast(t('lessonNotFound'));
    history.replaceState(null, '', 'studio.html');
  }
  document.body.classList.remove('workspace');
  showLibrary();
}
addEventListener('hashchange', route);

// =============================================================
//  1. My lessons
// =============================================================
async function showLibrary() {
  const lessons = await listLessons().catch(() => []);
  if (editor || document.body.classList.contains('workspace')) return; // a lesson was opened meanwhile
  app.innerHTML = `
    <section class="studio-hero wrap">
      <p class="eyebrow">${t('studioEyebrow')}</p>
      <h1 class="page-title">${t('studioHeading')}</h1>
      <p class="lead">${t('studioLead')}</p>
      <div class="start-grid">
        <div class="dropzone" id="drop" tabindex="0" role="button" aria-describedby="drop-help">
          <span class="dz-icon">${icon('upload')}</span>
          <strong>${t('dropModel')}</strong>
          <span class="muted" id="drop-help">${t('dropModelHelp')}</span>
          <span class="btn btn-primary">${t('chooseModel')}</span>
        </div>
        <div class="start-side">
          <button class="start-alt" id="sample" type="button">
            <span class="door-icon">${icon('building')}</span>
            <span><strong>${t('trySample')}</strong><span class="muted">${t('trySampleText')}</span></span>
          </button>
          <button class="start-alt" id="import" type="button">
            <span class="door-icon">${icon('download')}</span>
            <span><strong>${t('importLesson')}</strong><span class="muted">${t('importLessonText')}</span></span>
          </button>
        </div>
      </div>
      <ol class="steps">
        <li><b>1</b><span>${t('step1')}</span></li>
        <li><b>2</b><span>${t('step2')}</span></li>
        <li><b>3</b><span>${t('step3')}</span></li>
      </ol>
    </section>
    <section class="wrap">
      <div class="section-head"><h2>${t('myLessons')}</h2><span class="muted">${t('savedHere')}</span></div>
      <div class="lesson-grid" id="lessons">
        ${lessons.length ? '' : `<p class="empty">${t('noLessons')}</p>`}
      </div>
    </section>`;

  dropZone(document.getElementById('drop'), MODEL_TYPES, async files => {
    if (files.some(f => f.name.endsWith(EXT))) return importFiles(files);
    const f = files.find(f => /\.(glb|gltf)$/i.test(f.name));
    if (f) await createFromModel(f.name, f); else if (files.length) toast(t('notAModel'));
  });
  document.getElementById('sample').onclick = async e => {
    const b = e.currentTarget;
    b.disabled = true; // the model takes a moment to download
    try {
      const res = await fetch('model/building.glb');
      if (!res.ok) throw new Error(res.status);
      await createFromModel('building.glb', await res.blob(), t('sampleTitle'));
    } catch { toast(t('sampleFailed')); }
    b.disabled = false;
  };
  document.getElementById('import').onclick = async () => importFiles(await chooseFile(`${EXT},.json`, true));

  const grid = document.getElementById('lessons');
  for (const l of lessons) {
    const withContent = Object.values(l.layers).filter(x => x.items?.length).length;
    const card = document.createElement('article');
    card.className = 'lesson-card';
    card.innerHTML = `
      <a class="thumb" href="#/${encodeURIComponent(l.id)}">${l.thumb ? `<img src="${esc(l.thumb)}" alt="">` : icon('cube')}</a>
      <div class="lc-body">
        <h3><a href="#/${encodeURIComponent(l.id)}">${esc(l.title || t('untitled'))}</a></h3>
        <p class="muted">${esc([l.course, l.model.name].filter(Boolean).join(' · '))}</p>
        <p class="meta">${t('layersWithContent', withContent, l.layerCount ?? Object.keys(l.layers).length)} · ${t('updated', fmtDate(l.updated))}</p>
      </div>
      <div class="lc-actions">
        <a class="btn btn-small" href="#/${encodeURIComponent(l.id)}">${icon('edit')}${t('edit')}</a>
        <a class="btn btn-small" href="lesson.html?id=${encodeURIComponent(l.id)}">${icon('play')}${t('preview')}</a>
        <button class="btn btn-small" data-act="export" type="button">${icon('download')}${t('exportShort')}</button>
        <button class="link-btn" data-act="delete" type="button">${icon('trash')}<span>${t('delete')}</span></button>
      </div>`;
    card.querySelector('[data-act=export]').onclick = async () => download(await exportLesson(l), fileName(l));
    const del = card.querySelector('[data-act=delete]');
    del.onclick = async () => {
      if (!del.classList.contains('confirm')) {
        del.classList.add('confirm'); del.querySelector('span').textContent = t('deleteConfirm');
        setTimeout(() => { del.classList.remove('confirm'); del.querySelector('span').textContent = t('delete'); }, 3000);
        return;
      }
      await deleteLesson(l.id); card.remove();
      if (!grid.children.length) grid.innerHTML = `<p class="empty">${t('noLessons')}</p>`;
    };
    grid.append(card);
  }
}

async function createFromModel(name, blob, title = '') {
  const lesson = newLesson({ title: title || name.replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' '), modelName: name, modelBlob: blob });
  lesson.fresh = true; // first opening: suggest articles for the layers
  try { await saveLesson(lesson); } catch (e) { return toast(t('saveFailed')); }
  location.hash = `#/${lesson.id}`;
}

async function importFiles(files) {
  let n = 0;
  for (const f of files) {
    let lesson;
    try { lesson = await parseLessonFile(await f.text()); } catch { toast(t('notALesson', f.name)); continue; }
    try {
      // The same lesson is already here: keep both, never write over newer work.
      if (await getLesson(lesson.id)) Object.assign(lesson, { id: newId(), title: t('importedCopy', lesson.title || t('untitled')) });
      await saveLesson(lesson);
      n++;
    } catch { toast(t('saveFailed')); }
  }
  if (n) { toast(t('imported', n)); showLibrary(); }
}

// =============================================================
//  2. Editing a lesson
// =============================================================
async function openEditor(lesson, isCurrent) {
  document.body.classList.add('workspace');
  app.innerHTML = `
    <div class="ws">
      <aside class="ws-left">
        <button class="ws-lesson" id="lesson-settings" type="button">
          <span class="muted small">${t('lesson')}</span>
          <strong id="ws-title"></strong>
          <span class="muted small" id="ws-sub"></span>
        </button>
        <div class="ws-list-head">
          <h2>${t('layers')}</h2>
          <span class="muted small" id="coverage"></span>
        </div>
        <nav id="layer-list" class="layer-list" aria-label="${esc(t('layers'))}"></nav>
      </aside>
      <section class="ws-view">
        <div id="viewer3d"></div>
        <div class="view-tools">
          <button id="fit" class="icon-btn" type="button" title="${esc(t('fitView'))}" aria-label="${esc(t('fitView'))}">${icon('fit')}</button>
        </div>
        <p class="view-hint">${t('studioHint')}</p>
        <div id="hover-tip" class="hover-tip" hidden></div>
        <div id="model-loading" class="model-loading">${t('readingModel')}</div>
      </section>
      <aside class="ws-right" id="panel-right"></aside>
    </div>`;

  topActions.innerHTML = `
    <span class="saved muted small" id="saved">${t('savedState')}</span>
    <a class="btn btn-small" href="studio.html" aria-label="${esc(t('myLessons'))}">${icon('back', 'icon flip come')}<span>${t('myLessons')}</span></a>
    <a class="btn btn-small" href="lesson.html?id=${encodeURIComponent(lesson.id)}" target="_blank" rel="noopener">${icon('play')}<span>${t('previewStudent')}</span></a>
    <button class="btn btn-small btn-primary" id="export" type="button">${icon('share')}<span>${t('shareLesson')}</span></button>`;

  const { createModelView, modelErrorKey } = await import('./model-view.js');
  const tip = document.getElementById('hover-tip');
  const view = createModelView(document.getElementById('viewer3d'), {
    onPick: key => select(key),
    onHover: (key, e) => moveTip(tip, key && labelOf(key), e),
  });

  let layers = [];
  try {
    layers = await view.load(await lesson.model.blob.arrayBuffer());
  } catch (err) {
    if (!isCurrent()) return { leave() { view.dispose(); } };
    console.error(err);
    const box = document.getElementById('model-loading');
    box.innerHTML = `<div class="model-error">
      <strong>${t('modelError')}</strong>
      <p>${t(modelErrorKey(err))}</p>
      <p class="small muted" dir="ltr">${esc(err?.message || err)}</p>
      <div class="me-actions">
        <button class="btn btn-primary btn-small" type="button" id="drop-lesson">${icon('trash')}${t('removeTryAnother')}</button>
        <a class="btn btn-small" href="studio.html">${t('myLessons')}</a>
      </div></div>`;
    box.querySelector('#drop-lesson').onclick = async () => { await deleteLesson(lesson.id); location.href = 'studio.html'; };
    return { leave() { view.dispose(); } };
  }
  if (!isCurrent()) return { leave() { view.dispose(); } };
  document.getElementById('model-loading').remove();
  const info = Object.fromEntries(layers.map(l => [l.key, l]));
  lesson.layerCount = layers.length;

  let selected = null;
  const labelOf = key => lesson.layers[key]?.label || info[key]?.name || key;
  const itemsOf = key => lesson.layers[key]?.items ?? [];

  // ----- Saving: a moment after the last change -----
  let saveTimer = null;
  const savedEl = document.getElementById('saved');
  function save(now = false) {
    savedEl.textContent = t('saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      saveTimer = null;
      try {
        lesson.thumb = view.snapshot();
        await saveLesson(lesson);
        savedEl.textContent = t('savedState');
      } catch { savedEl.textContent = t('saveFailed'); }
    }, now ? 0 : 500);
  }
  // ----- Left: the layer list, grouped like the model file -----
  function drawList() {
    const groups = new Map();
    for (const l of layers) {
      if (!groups.has(l.group)) groups.set(l.group, []);
      groups.get(l.group).push(l);
    }
    const nav = document.getElementById('layer-list');
    nav.innerHTML = [...groups].map(([g, ls]) => `
      <div class="lgroup">
        ${g ? `<div class="lgroup-title">${esc(g)}</div>` : ''}
        ${ls.map(l => {
          const n = itemsOf(l.key).length, hid = lesson.layers[l.key]?.hidden;
          return `<div class="lrow${l.key === selected ? ' active' : ''}${hid ? ' is-hidden' : ''}" data-key="${esc(l.key)}">
            <button class="lrow-main" type="button" data-pick>
              <span class="lname">${esc(labelOf(l.key))}</span>
              ${n ? `<span class="badge">${n}</span>` : `<span class="badge empty">${t('empty')}</span>`}
            </button>
            <button class="icon-btn small" type="button" data-eye title="${esc(hid ? t('showToStudents') : t('hideFromStudents'))}"
              aria-label="${esc(hid ? t('showToStudents') : t('hideFromStudents'))}: ${esc(labelOf(l.key))}">${icon(hid ? 'eyeOff' : 'eye')}</button>
          </div>`;
        }).join('')}
      </div>`).join('');
    for (const row of nav.querySelectorAll('.lrow')) {
      const key = row.dataset.key;
      row.querySelector('[data-pick]').onclick = () => select(key, true);
      row.querySelector('[data-pick]').onpointerenter = e => e.pointerType === 'mouse' && view.hover(key);
      row.querySelector('[data-pick]').onpointerleave = () => view.hover(null);
      row.querySelector('[data-eye]').onclick = () => {
        const l = layerOf(lesson, key); l.hidden = !l.hidden;
        refresh(); save();
        if (key === selected) drawPanel();
      };
    }
    const covered = layers.filter(l => itemsOf(l.key).length).length;
    document.getElementById('coverage').textContent = t('layersWithContent', covered, layers.length);
    nav.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }
  function refresh() {
    document.getElementById('ws-title').textContent = lesson.title || t('untitled');
    document.getElementById('ws-sub').textContent = [lesson.course, lesson.model.name].filter(Boolean).join(' · ');
    drawList();
  }

  function select(key, fromList = false) {
    selected = key;
    view.select(key);
    if (fromList && key) view.frame(key);
    refresh(); drawPanel();
  }

  document.getElementById('lesson-settings').onclick = () => { select(null); view.frame(null); };
  document.getElementById('fit').onclick = () => view.frame(selected);
  document.getElementById('export').onclick = () => { select(null); document.getElementById('share-box')?.scrollIntoView({ behavior: 'smooth' }); };

  // ----- Right: lesson settings, or the content of one layer -----
  const panel = document.getElementById('panel-right');
  function drawPanel() {
    panel.scrollTop = 0;
    if (!selected) return drawLessonPanel();
    const key = selected;
    const l = lesson.layers[key] ?? { items: [], label: '', hidden: false };
    const suggestions = suggestFor(info[key]).filter(a => !l.items.some(i => i.type === 'article' && i.slug === a.slug)).slice(0, 2);
    panel.innerHTML = `
      <div class="panel-head">
        <p class="crumb">${esc(info[key].group || t('layer'))}</p>
        <label class="field">
          <span>${t('layerName')}</span>
          <input id="layer-label" value="${esc(l.label)}" placeholder="${esc(info[key].name)}">
        </label>
        <label class="switch"><input type="checkbox" id="layer-hidden" ${l.hidden ? 'checked' : ''}> <span>${t('hideFromStudents')}</span></label>
      </div>
      ${suggestions.length ? `<div class="suggest">${icon('book')}<span>${t('suggested')}</span>
        ${suggestions.map(a => `<button class="chip" type="button" data-suggest="${a.slug}">${icon('plus')}${esc(LTitle(a))}</button>`).join('')}</div>` : ''}
      <h3 class="panel-sub">${t('whatStudentsSee')}</h3>
      <div id="items" class="items">
        ${l.items.length ? '' : `<p class="empty small">${t('noItems')}</p>`}
      </div>
      <div class="add-bar">
        <span class="muted small">${t('add')}</span>
        <button class="chip" type="button" data-add="article">${icon('book')}${t('typeArticle')}</button>
        <button class="chip" type="button" data-add="note">${icon('note')}${t('typeNote')}</button>
        <button class="chip" type="button" data-add="link">${icon('link')}${t('typeLink')}</button>
        <button class="chip" type="button" data-add="file">${icon('file')}${t('typeFile')}</button>
        <button class="chip" type="button" data-add="question">${icon('question')}${t('typeQuestion')}</button>
      </div>`;
    const list = panel.querySelector('#items');
    l.items.forEach((item, i) => list.append(itemEditor(key, item, i, l.items.length)));

    panel.querySelector('#layer-label').oninput = e => { layerOf(lesson, key).label = e.target.value.trim(); drawList(); save(); };
    panel.querySelector('#layer-hidden').onchange = e => { layerOf(lesson, key).hidden = e.target.checked; refresh(); save(); };
    for (const b of panel.querySelectorAll('[data-suggest]')) {
      b.onclick = () => { layerOf(lesson, key).items.push({ id: newId(), type: 'article', slug: b.dataset.suggest }); changed(true); };
    }
    for (const b of panel.querySelectorAll('[data-add]')) b.onclick = () => addItem(key, b.dataset.add);
  }
  dropTarget(panel, files => selected && addFiles(selected, files));

  // Something changed: save, update the list and (if asked) redraw the panel.
  function changed(redraw = false) {
    save(); refresh();
    if (redraw) drawPanel();
  }

  async function addItem(key, type) {
    const items = layerOf(lesson, key).items;
    if (type === 'file') return addFiles(key, await chooseFile('', true));
    const item = { id: newId(), type };
    if (type === 'article') item.slug = (suggestFor(info[key])[0] ?? LIBRARY[0])?.slug ?? '';
    if (type === 'note') item.text = '';
    if (type === 'link') Object.assign(item, { url: '', title: '' });
    if (type === 'question') Object.assign(item, { q: '', options: ['', ''], answer: 0, explain: '' });
    items.push(item);
    changed(true);
    panel.querySelector(`[data-id="${item.id}"] input, [data-id="${item.id}"] textarea, [data-id="${item.id}"] select`)?.focus();
  }

  const MAX_FILE = 25e6;
  function addFiles(key, files) {
    const items = layerOf(lesson, key).items;
    for (const f of files) {
      if (f.size > MAX_FILE) { toast(t('fileTooBig', f.name)); continue; }
      items.push({ id: newId(), type: 'file', name: f.name, mime: f.type, blob: f });
    }
    if (files.length) changed(true);
  }

  function itemEditor(key, item, i, count) {
    const items = () => layerOf(lesson, key).items;
    const el = document.createElement('div');
    el.className = `item-card item-${item.type}`;
    el.dataset.id = item.id;
    const head = `<div class="item-head">${icon({ article: 'book', note: 'note', link: 'link', file: 'file', question: 'question' }[item.type])}
      <span>${t('type' + item.type[0].toUpperCase() + item.type.slice(1))}</span>
      <span class="item-tools">
        <button class="icon-btn small" data-move="-1" type="button" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('moveUp'))}" title="${esc(t('moveUp'))}">${icon('up')}</button>
        <button class="icon-btn small" data-move="1" type="button" ${i === count - 1 ? 'disabled' : ''} aria-label="${esc(t('moveDown'))}" title="${esc(t('moveDown'))}">${icon('down')}</button>
        <button class="icon-btn small" data-remove type="button" aria-label="${esc(t('remove'))}" title="${esc(t('remove'))}">${icon('trash')}</button>
      </span></div>`;
    let body = '';
    if (item.type === 'article') {
      const groups = [...new Set(LIBRARY.map(a => a.topic))];
      body = `<select data-f="slug" aria-label="${esc(t('typeArticle'))}">${groups.map(g => `<optgroup label="${esc(t('topic_' + g))}">
        ${LIBRARY.filter(a => a.topic === g).map(a => `<option value="${a.slug}" ${a.slug === item.slug ? 'selected' : ''}>${esc(LTitle(a))}</option>`).join('')}</optgroup>`).join('')}</select>
        <a class="small" href="explore.html" data-open-article target="_blank" rel="noopener">${t('readArticle')}</a>`;
    } else if (item.type === 'note') {
      body = `<textarea data-f="text" rows="5" placeholder="${esc(t('notePlaceholder'))}">${esc(item.text)}</textarea>
        <span class="muted small">${t('markdownHint')}</span>`;
    } else if (item.type === 'link') {
      body = `<input data-f="title" value="${esc(item.title)}" placeholder="${esc(t('linkTitle'))}">
        <input data-f="url" type="url" dir="ltr" value="${esc(item.url)}" placeholder="https://…">`;
    } else if (item.type === 'file') {
      body = `<div class="file-line">${esc(item.name)} <span class="muted small">${fmtSize(item.blob?.size || 0)}</span></div>`;
    } else if (item.type === 'question') {
      body = `<input data-f="q" value="${esc(item.q)}" placeholder="${esc(t('questionText'))}">
        <div class="options">${item.options.map((o, j) => `
          <div class="opt">
            <input type="radio" name="ans-${item.id}" value="${j}" ${j === item.answer ? 'checked' : ''} aria-label="${esc(t('correctAnswer'))}" title="${esc(t('correctAnswer'))}">
            <input data-opt="${j}" value="${esc(o)}" placeholder="${esc(t('optionN', j + 1))}">
            ${item.options.length > 2 ? `<button class="icon-btn small" type="button" data-del-opt="${j}" aria-label="${esc(t('remove'))}">×</button>` : ''}
          </div>`).join('')}</div>
        ${item.options.length < 6 ? `<button class="link-btn" type="button" data-add-opt>${icon('plus')}${t('addOption')}</button>` : ''}
        <span class="muted small">${t('markCorrect')}</span>
        <input data-f="explain" value="${esc(item.explain)}" placeholder="${esc(t('explainPlaceholder'))}">`;
    }
    el.innerHTML = head + `<div class="item-body">${body}</div>`;

    for (const f of el.querySelectorAll('[data-f]')) {
      f.addEventListener(f.tagName === 'SELECT' ? 'change' : 'input', () => { item[f.dataset.f] = f.value; save(); updateArticleLink(); });
    }
    const updateArticleLink = () => {
      const a = el.querySelector('[data-open-article]');
      if (a) a.href = articleHref(item.slug);
    };
    updateArticleLink();
    for (const f of el.querySelectorAll('[data-opt]')) f.oninput = () => { item.options[+f.dataset.opt] = f.value; save(); };
    for (const r of el.querySelectorAll('input[type=radio]')) r.onchange = () => { item.answer = +r.value; save(); };
    el.querySelector('[data-add-opt]')?.addEventListener('click', () => { item.options.push(''); changed(true); });
    for (const b of el.querySelectorAll('[data-del-opt]')) b.onclick = () => {
      const j = +b.dataset.delOpt; item.options.splice(j, 1);
      if (item.answer >= item.options.length || item.answer > j) item.answer = Math.max(0, item.answer - 1);
      changed(true);
    };
    for (const b of el.querySelectorAll('[data-move]')) b.onclick = () => {
      const arr = items(), j = arr.indexOf(item), k = j + +b.dataset.move;
      [arr[j], arr[k]] = [arr[k], arr[j]]; changed(true);
    };
    el.querySelector('[data-remove]').onclick = () => { items().splice(items().indexOf(item), 1); changed(true); };
    return el;
  }

  function drawLessonPanel() {
    const studentPage = new URL('lesson.html', location.href).href;
    panel.innerHTML = `
      <div class="panel-head">
        <p class="crumb">${t('lessonDetails')}</p>
        <label class="field"><span>${t('lessonTitle')}</span><input data-l="title" value="${esc(lesson.title)}"></label>
        <div class="field-row">
          <label class="field"><span>${t('courseName')}</span><input data-l="course" value="${esc(lesson.course)}" placeholder="${esc(t('coursePlaceholder'))}"></label>
          <label class="field"><span>${t('lecturerName')}</span><input data-l="lecturer" value="${esc(lesson.lecturer)}"></label>
        </div>
        <label class="field"><span>${t('introLabel')}</span>
          <textarea data-l="intro" rows="5" placeholder="${esc(t('introPlaceholder'))}">${esc(lesson.intro)}</textarea>
          <span class="muted small">${t('markdownHint')}</span></label>
      </div>
      <div class="tip-box">${icon('pointer')}<p>${t('pickLayerTip')}</p></div>
      <div class="share-box" id="share-box">
        <h3 class="panel-sub">${t('shareTitle')}</h3>
        <ol>
          <li>${t('share1')}<br><button class="btn btn-primary btn-small" id="do-export" type="button">${icon('download')}${t('exportLesson')}</button></li>
          <li>${t('share2')}</li>
          <li>${t('share3')}<br><code dir="ltr">${esc(studentPage)}</code>
            <button class="link-btn" type="button" id="copy-page">${icon('link')}${t('copyAddress')}</button></li>
        </ol>
        <details>
          <summary>${t('shareOnline')}</summary>
          <p class="small muted">${t('shareOnlineText')}</p>
          <input id="src-url" type="url" dir="ltr" placeholder="https://…/${esc(fileName(lesson))}">
          <code dir="ltr" id="src-link" hidden></code>
          <button class="link-btn" type="button" id="copy-src" hidden>${icon('link')}${t('copyStudentLink')}</button>
        </details>
      </div>`;
    for (const f of panel.querySelectorAll('[data-l]')) f.oninput = () => { lesson[f.dataset.l] = f.value; refresh(); save(); };
    panel.querySelector('#do-export').onclick = async () => {
      const b = panel.querySelector('#do-export'); b.disabled = true;
      download(await exportLesson(lesson), fileName(lesson)); b.disabled = false;
    };
    const copy = async text => {
      try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch { prompt('', text); }
    };
    panel.querySelector('#copy-page').onclick = () => copy(studentPage);
    const srcIn = panel.querySelector('#src-url'), srcLink = panel.querySelector('#src-link'), srcCopy = panel.querySelector('#copy-src');
    srcIn.oninput = () => {
      const ok = /^https:\/\/\S+$/.test(srcIn.value.trim());
      const link = `${studentPage}?src=${encodeURIComponent(srcIn.value.trim())}`;
      srcLink.hidden = srcCopy.hidden = !ok;
      srcLink.textContent = link;
      srcCopy.onclick = () => copy(link);
    };
  }

  // First time this model is opened: attach articles whose topic matches a layer name.
  if (lesson.fresh) {
    delete lesson.fresh;
    let n = 0;
    for (const l of layers) {
      const a = suggestFor(l)[0];
      if (a) { layerOf(lesson, l.key).items.push({ id: newId(), type: 'article', slug: a.slug }); n++; }
    }
    if (n) setTimeout(() => toast(t('autoMatched', n)), 400);
    save(true);
  }

  refresh(); drawPanel();
  return {
    leave() {
      // Save a change that was still waiting; a lesson that was only looked at
      // keeps its "updated" date (and its place in My lessons).
      if (saveTimer) { clearTimeout(saveTimer); saveLesson(lesson).catch(() => {}); }
      view.dispose();
    },
  };
}

// Articles of this site whose topic matches a layer's name ("Stairs" -> Stairs).
function suggestFor(layer) {
  if (!layer) return [];
  const name = `${layer.group} ${layer.name} ${layer.key}`.toLowerCase();
  const own = layer.name.toLowerCase();
  const score = a => a.match.some(w => own.includes(w)) ? 2 : a.match.some(w => name.includes(w)) ? 1 : 0;
  return LIBRARY.map(a => ({ a, s: score(a) + (a.topic === 'Overview' ? -0.5 : 0) }))
    .filter(x => x.s > 0.5).sort((x, y) => y.s - x.s).map(x => x.a);
}

// Where an article can be read on its own: the course reader is the plainest page for it.
const articleHref = slug => `lesson.html?article=${encodeURIComponent(slug)}`;

route();
