// =============================================================
//  lesson.js — a lesson as students see it (lesson.html)
//
//  The lecturer's 3D model with the layers that have content tinted.
//  Click a layer (in 3D or in the list) to read what the lecturer
//  attached to it: articles, notes, links, files and questions.
//  Progress (layers opened, questions answered right) is kept in this
//  browser only, like the courses.
//
//  lesson.html                choose or drop a lesson file
//  lesson.html?src=<https…>   a lesson file that is online
//  lesson.html?id=<id>        a lesson saved in this browser (studio preview)
//  lesson.html?article=<slug> one article of this site on its own
// =============================================================
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import './page.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { esc, store, dropZone, moveTip } from './ui.js';
import { readArticle, enhanceArticle, linkToExplore } from './articles.js';
import { getLesson, parseLessonFile, EXT } from './lesson-store.js';

document.title = t('lessonPageTitle');
const app = document.getElementById('app');
// Lecturer text is Markdown; it may come from any file, so it is cleaned
// of scripts before it is shown.
const md = text => DOMPurify.sanitize(marked.parse(text || ''), { ADD_ATTR: ['target'] });
const safeUrl = u => /^https?:\/\//i.test(String(u).trim()) ? String(u).trim() : null;
// Links typed without https:// ("www.example.com/page") still work.
const linkUrl = u => safeUrl(u) ?? (/^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(String(u).trim()) ? 'https://' + String(u).trim() : null);
// Questions the lecturer has not finished are not shown (and not counted).
const isReady = q => q.q.trim() && q.options.filter(o => o.trim()).length > 1 && q.options[q.answer]?.trim();

// ---------- Progress, in this browser only ----------
const PKEY = 'lessonProgress';
function progressOf(id) {
  const all = store.get(PKEY, {});
  const p = all[id] ?? { seen: [], right: [] };
  return {
    p,
    save() { store.set(PKEY, { ...store.get(PKEY, {}), [id]: p }); },
  };
}

// ---------- Which lesson? ----------
const params = new URLSearchParams(location.search);
if (params.get('article')) showArticleOnly(params.get('article'));
else if (params.get('id')) {
  const lesson = await getLesson(params.get('id')).catch(() => null);
  lesson ? openLesson(lesson, { preview: true }) : showPicker(t('lessonNotFound'));
} else if (params.get('src')) {
  const src = safeUrl(params.get('src'));
  app.innerHTML = `<p class="loading-line">${t('downloadingLesson')}</p>`;
  try {
    if (!src) throw new Error('bad address');
    const res = await fetch(src);
    if (!res.ok) throw new Error(res.status);
    openLesson(await parseLessonFile(await res.text()));
  } catch (e) {
    showPicker(t('srcFailed'));
  }
} else showPicker();

// ---------- No lesson yet: choose the file the lecturer sent ----------
function showPicker(problem = '') {
  document.body.classList.remove('workspace');
  app.innerHTML = `
    <section class="studio-hero wrap narrow">
      <p class="eyebrow">${t('forStudents')}</p>
      <h1 class="page-title">${t('openLessonTitle')}</h1>
      <p class="lead">${t('openLessonLead')}</p>
      ${problem ? `<p class="problem">${esc(problem)}</p>` : ''}
      <div class="dropzone" id="drop" tabindex="0" role="button">
        <span class="dz-icon">${icon('upload')}</span>
        <strong>${t('dropLesson')}</strong>
        <span class="muted">${t('dropLessonHelp')}</span>
        <span class="btn btn-primary">${t('chooseLesson')}</span>
      </div>
      <p class="muted small">${t('lessonPrivacy')}</p>
    </section>`;
  dropZone(document.getElementById('drop'), `${EXT},.json`, async ([f]) => {
    if (!f) return;
    let lesson;
    try { lesson = await parseLessonFile(await f.text()); } catch { return showPicker(t('notALesson', f.name)); }
    openLesson(lesson);
  });
}

// ---------- One article of the site, on its own ----------
async function showArticleOnly(slug) {
  const a = await readArticle(slug.replace(/[^\w-]/g, ''));
  document.title = `${a.title} · ${t('brand')}`;
  app.innerHTML = `<article class="wrap narrow lesson-article"><div class="article-body paper"><h1>${esc(a.title)}</h1>${a.untranslated}${a.body}</div></article>`;
  const box = app.querySelector('.article-body');
  enhanceArticle(box);
  linkToExplore(box);
}

// =============================================================
//  The lesson
// =============================================================
async function openLesson(lesson, { preview = false } = {}) {
  document.body.classList.add('workspace');
  document.title = `${lesson.title || t('untitled')} · ${t('brand')}`;
  const prog = progressOf(lesson.id);
  app.innerHTML = `
    ${preview ? `<div class="preview-bar">${icon('eye')}<span>${t('previewBanner')}</span>
      <a href="studio.html#/${encodeURIComponent(lesson.id)}">${t('backToEditing')}</a></div>` : ''}
    <div class="ws">
      <aside class="ws-left">
        <button class="ws-lesson" id="overview" type="button">
          <span class="muted small">${esc(lesson.course || t('lesson'))}</span>
          <strong>${esc(lesson.title || t('untitled'))}</strong>
          ${lesson.lecturer ? `<span class="muted small">${esc(lesson.lecturer)}</span>` : ''}
        </button>
        <div class="progress-block">
          <div class="bar"><span id="bar"></span></div>
          <span class="muted small" id="progress-text"></span>
        </div>
        <div class="ws-list-head"><h2>${t('partsToStudy')}</h2></div>
        <nav id="layer-list" class="layer-list" aria-label="${esc(t('partsToStudy'))}"></nav>
      </aside>
      <section class="ws-view">
        <div id="viewer3d"></div>
        <div class="view-tools">
          <button id="fit" class="icon-btn" type="button" title="${esc(t('fitView'))}" aria-label="${esc(t('fitView'))}">${icon('fit')}</button>
        </div>
        <p class="view-hint">${t('lessonHint')}</p>
        <div id="hover-tip" class="hover-tip" hidden></div>
        <div id="model-loading" class="model-loading">${t('readingModel')}</div>
      </section>
      <aside class="ws-right" id="panel-right"></aside>
    </div>`;

  const { createModelView } = await import('./model-view.js');
  const tip = document.getElementById('hover-tip');
  const view = createModelView(document.getElementById('viewer3d'), {
    onPick: key => select(key && visible.has(key) ? key : null),
    onHover: (key, e) => {
      const n = key ? items(key).length : 0;
      moveTip(tip, key && labelOf(key) + (n ? ` · ${t('itemsN', n)}` : ''), e);
    },
  });
  let layers;
  try { layers = await view.load(await lesson.model.blob.arrayBuffer()); }
  catch (err) {
    console.error(err);
    document.getElementById('model-loading').innerHTML = `<div class="model-error"><strong>${t('modelError')}</strong>
      <p>${t('errStudent')}</p><p class="small muted" dir="ltr">${esc(err?.message || err)}</p></div>`;
    return;
  }
  document.getElementById('model-loading').remove();

  const info = Object.fromEntries(layers.map(l => [l.key, l]));
  const items = key => lesson.layers[key]?.items ?? [];
  const labelOf = key => lesson.layers[key]?.label || info[key]?.name || key;
  const visible = new Set(layers.filter(l => !lesson.layers[l.key]?.hidden).map(l => l.key));
  const withContent = layers.filter(l => visible.has(l.key) && items(l.key).length).map(l => l.key);
  const questions = withContent.flatMap(k => items(k).filter(i => i.type === 'question' && isReady(i)).map(i => i.id));
  view.setHidden(layers.filter(l => !visible.has(l.key)).map(l => l.key));
  view.setMarked(withContent);
  view.frame(null);
  let selected = null;

  function drawProgress() {
    const seen = withContent.filter(k => prog.p.seen.includes(k)).length;
    const right = questions.filter(id => prog.p.right.includes(id)).length;
    const total = withContent.length + questions.length;
    document.getElementById('bar').style.width = total ? `${(100 * (seen + right)) / total}%` : '0';
    document.getElementById('progress-text').textContent =
      t('lessonProgress', seen, withContent.length) + (questions.length ? ` · ${t('questionsRight', right, questions.length)}` : '');
  }

  function drawList() {
    // Parts with content first, in the model's order; the rest folded below.
    const row = k => `<div class="lrow${k === selected ? ' active' : ''}${items(k).length ? '' : ' no-content'}" data-key="${esc(k)}">
      <button class="lrow-main" type="button">
        ${prog.p.seen.includes(k) && items(k).length ? `<span class="seen">${icon('check')}</span>` : '<span class="dot"></span>'}
        <span class="lname">${esc(labelOf(k))}</span>
        ${items(k).length ? `<span class="badge">${items(k).length}</span>` : ''}
      </button></div>`;
    const rest = layers.filter(l => visible.has(l.key) && !items(l.key).length).map(l => l.key);
    const nav = document.getElementById('layer-list');
    nav.innerHTML = withContent.map(row).join('') +
      (rest.length ? `<details class="other-parts"${rest.includes(selected) ? ' open' : ''}><summary>${t('otherParts', rest.length)}</summary>${rest.map(row).join('')}</details>` : '') +
      (withContent.length ? '' : `<p class="empty small">${t('lessonEmpty')}</p>`);
    for (const r of nav.querySelectorAll('.lrow')) {
      const b = r.querySelector('button');
      b.onclick = () => {
        select(r.dataset.key); view.frame(r.dataset.key);
        if (innerWidth <= 860) panel.scrollIntoView({ behavior: 'smooth' }); // phone: the content is below the list
      };
      b.onpointerenter = e => e.pointerType === 'mouse' && view.hover(r.dataset.key);
      b.onpointerleave = () => view.hover(null);
    }
    nav.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }

  function select(key) {
    selected = key;
    view.select(key);
    if (key && items(key).length && !prog.p.seen.includes(key)) { prog.p.seen.push(key); prog.save(); }
    drawList(); drawProgress(); drawPanel();
  }

  const panel = document.getElementById('panel-right');
  // One address per attached file, made once (not again on every visit to its part).
  const fileUrls = new Map();
  const fileUrl = (item, type) => {
    if (!fileUrls.has(item.id)) fileUrls.set(item.id, URL.createObjectURL(new Blob([item.blob], { type })));
    return fileUrls.get(item.id);
  };
  async function drawPanel() {
    panel.scrollTop = 0;
    if (!selected) {
      const next = withContent.find(k => !prog.p.seen.includes(k)) ?? withContent[0];
      panel.innerHTML = `<div class="reader">
        <p class="crumb">${esc([lesson.course, lesson.lecturer].filter(Boolean).join(' · ') || t('lesson'))}</p>
        <h1>${esc(lesson.title || t('untitled'))}</h1>
        ${lesson.intro ? `<div class="md">${md(lesson.intro)}</div>` : ''}
        <div class="tip-box">${icon('pointer')}<p>${t('lessonStartTip', withContent.length)}</p></div>
        ${next ? `<button class="btn btn-primary" id="start" type="button">${t('startWith', esc(labelOf(next)))}${icon('arrow', 'icon flip go')}</button>` : ''}
      </div>`;
      panel.querySelector('#start')?.addEventListener('click', () => { select(next); view.frame(next); });
      return;
    }
    const key = selected;
    const list = items(key);
    const idx = withContent.indexOf(key);
    const nextKey = idx >= 0 ? withContent[idx + 1] : null;
    panel.innerHTML = `<div class="reader">
      <p class="crumb"><a href="#" id="to-overview">${esc(lesson.title || t('lesson'))}</a>${info[key].group ? ` › ${esc(info[key].group)}` : ''}</p>
      <h1>${esc(labelOf(key))}</h1>
      ${list.length ? '' : `<p class="muted">${t('nothingHere')}</p>`}
      <div id="blocks"></div>
      ${nextKey ? `<button class="btn" id="next" type="button">${t('nextPart', esc(labelOf(nextKey)))}${icon('arrow', 'icon flip go')}</button>` : ''}
    </div>`;
    panel.querySelector('#to-overview').onclick = e => { e.preventDefault(); select(null); view.frame(null); };
    panel.querySelector('#next')?.addEventListener('click', () => { select(nextKey); view.frame(nextKey); });
    const blocks = panel.querySelector('#blocks');
    for (const item of list) {
      const el = document.createElement('section');
      el.className = `block block-${item.type}`;
      blocks.append(el);
      await renderItem(el, item);
      if (selected !== key) return; // the student moved on while an article loaded
    }
  }

  async function renderItem(el, item) {
    if (item.type === 'article') {
      const a = await readArticle(item.slug);
      el.innerHTML = `<div class="block-label">${icon('book')}${t('typeArticle')}</div>
        <div class="article-body"><h2>${esc(a.title)}</h2>${a.untranslated}${a.body}</div>`;
      const art = el.querySelector('.article-body');
      await enhanceArticle(art);
      // Links to parts of our own models open in Explore, in a new tab.
      linkToExplore(art, undefined, true);
      if (art.scrollHeight > 520) {
        art.classList.add('folded');
        const more = Object.assign(document.createElement('button'), { type: 'button', className: 'link-btn unfold' });
        more.innerHTML = `${icon('down')}${t('readWhole')}`;
        more.onclick = () => { art.classList.remove('folded'); more.remove(); };
        art.after(more);
      }
    } else if (item.type === 'note') {
      el.innerHTML = `<div class="block-label">${icon('note')}${t('lecturerNote')}</div><div class="md">${md(item.text)}</div>`;
    } else if (item.type === 'link') {
      const url = linkUrl(item.url);
      if (!url) return el.remove();
      el.innerHTML = `<a class="link-card" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon('link')}
        <span><strong>${esc(item.title || url)}</strong><span class="muted small" dir="ltr">${esc(new URL(url).hostname)}</span></span>${icon('arrow', 'icon flip go')}</a>`;
    } else if (item.type === 'file') {
      // Only pictures and PDFs open in the page; every other file is downloaded.
      const isImg = /^image\/(png|jpe?g|gif|webp)$/.test(item.mime);
      const isPdf = item.mime === 'application/pdf';
      const url = fileUrl(item, isImg || isPdf ? item.mime : 'application/octet-stream');
      el.innerHTML = `${isImg ? `<img class="file-img" src="${url}" alt="${esc(item.name)}">` : ''}
        <a class="link-card" href="${url}" ${isPdf ? 'target="_blank" rel="noopener"' : `download="${esc(item.name)}"`}>${icon('file')}
        <span><strong>${esc(item.name)}</strong><span class="muted small">${isPdf ? t('openPdf') : t('downloadFile')}</span></span>${icon(isPdf ? 'arrow' : 'download', isPdf ? 'icon flip go' : 'icon')}</a>`;
    } else if (item.type === 'question') {
      const opts = item.options.map((o, j) => ({ o, j })).filter(x => x.o.trim());
      if (!isReady(item)) return el.remove();
      const done = prog.p.right.includes(item.id);
      el.innerHTML = `<div class="block-label">${icon('question')}${t('checkTitle')}</div>
        <fieldset class="question${done ? ' is-right' : ''}">
          <legend>${esc(item.q)}</legend>
          ${opts.map(({ o, j }) => `<label class="option"><input type="radio" name="q-${item.id}" value="${j}" ${done && j === item.answer ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}
          <div class="q-foot"><button class="btn btn-small" type="button">${t('checkAnswer')}</button><span class="feedback" aria-live="polite">${done ? t('correct') : ''}</span></div>
          ${done && item.explain ? `<p class="explain">${esc(item.explain)}</p>` : ''}
        </fieldset>`;
      const fs = el.querySelector('fieldset');
      el.querySelector('button').onclick = () => {
        const pick = fs.querySelector('input:checked');
        const fb = fs.querySelector('.feedback');
        if (!pick) { fb.textContent = t('pickAnswer'); return; }
        const right = +pick.value === item.answer;
        fs.classList.toggle('is-right', right); fs.classList.toggle('is-wrong', !right);
        fb.textContent = right ? t('correct') : t('wrong');
        fs.querySelector('.explain')?.remove();
        if (right && item.explain) fs.insertAdjacentHTML('beforeend', `<p class="explain">${esc(item.explain)}</p>`);
        if (right && !prog.p.right.includes(item.id)) { prog.p.right.push(item.id); prog.save(); drawProgress(); }
      };
    }
  }

  document.getElementById('overview').onclick = () => { select(null); view.frame(null); };
  document.getElementById('fit').onclick = () => view.frame(selected);
  drawList(); drawProgress(); drawPanel();
}
