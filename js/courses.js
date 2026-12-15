// =============================================================
//  courses.js — the course pages (courses.html)
//
//  Reads content/courses.json and draws one of three views, chosen by the
//  address after #:
//    (nothing)            the list of courses (coming-soon ones are locked)
//    #/<course>           a course: its units and your progress
//    #/<course>/<unit>    a unit: the article, a link into the 3D model and
//                         the check questions
//
//  Progress is kept in this browser (localStorage, key "courseProgress"):
//    { "<course>": { "<unit>": { "correct": [0, 2], "done": true } } }
//  There are no accounts and nothing is sent anywhere.
// =============================================================
import { marked } from 'marked';
import { t, lang, switchLanguage, translatePage } from './i18n.js';
import { icon } from './icons.js';
import { loadArticle, parseFrontMatter, enhanceArticle } from './articles.js';

translatePage();
// These pages are plain text pages, so Hebrew mirrors the whole layout.
if (lang === 'he') document.documentElement.dir = 'rtl';

const langBtn = document.getElementById('lang');
langBtn.innerHTML = `${icon('globe')}<span>${t('language')}</span>`;
langBtn.title = t('languageTip');
langBtn.onclick = switchLanguage;

const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// A field in the current language: tr(unit, 'title') reads title_he in Hebrew.
const tr = (obj, key) => (obj && obj[`${key}_${lang}`]) ?? obj?.[key];

// ---------- Progress (saved in this browser) ----------
const KEY = 'courseProgress';
let progress = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
const saveProgress = () => { try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch {} };
const unitState = (cid, uid) => ((progress[cid] ??= {})[uid] ??= { correct: [], done: false });
const isDone = (cid, uid) => !!progress[cid]?.[uid]?.done;
const doneCount = c => (c.units || []).filter(u => isDone(c.id, u.id)).length;
const started = c => Object.values(progress[c.id] || {}).some(s => s.done || s.correct?.length);

// ---------- Small pieces ----------
const metaRow = c => {
  const n = c.units ? c.units.length : c.units_planned;
  return `<ul class="meta">
    <li>${icon('clock')}${t('hours', c.hours)}</li>
    <li>${icon('units')}${t('unitsN', n)}</li>
    ${tr(c, 'level') ? `<li>${icon('cap')}${esc(tr(c, 'level'))}</li>` : ''}
  </ul>`;
};
const bar = (done, all) => `<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${all}" aria-valuenow="${done}">
  <i style="width:${all ? (100 * done / all) : 0}%"></i></div>`;
const nextUnit = c => c.units.find(u => !isDone(c.id, u.id)) || c.units[0];

// ---------- View 1: all courses ----------
function renderList(courses) {
  document.title = `${t('coursesTitle')} · ${t('brand')}`;
  const cards = courses.map(c => {
    if (c.status === 'coming-soon') {
      return `<div class="course-card locked" aria-disabled="true" title="${esc(t('comingSoon'))}">
        <div class="card-top">${icon(c.icon || 'book')}<span class="badge">${icon('lock')}${t('comingSoon')}</span></div>
        <h2>${esc(tr(c, 'title'))}</h2>
        <p>${esc(tr(c, 'description'))}</p>
        ${metaRow(c)}
      </div>`;
    }
    const done = doneCount(c), all = c.units.length;
    const cta = done === all ? t('reviewCourse') : started(c) ? t('continueCourse') : t('startCourse');
    return `<a class="course-card" href="#/${c.id}">
      <div class="card-top">${icon(c.icon || 'book')}${done === all ? `<span class="badge done">${icon('check')}${t('courseDone')}</span>` : ''}</div>
      <h2>${esc(tr(c, 'title'))}</h2>
      <p>${esc(tr(c, 'description'))}</p>
      ${metaRow(c)}
      <div class="card-foot">
        <div class="card-progress">${bar(done, all)}<small>${t('completeN', done, all)}</small></div>
        <span class="btn">${cta}${icon('arrow', 'icon flip')}</span>
      </div>
    </a>`;
  }).join('');
  app.innerHTML = `<section class="wrap">
    <nav class="crumbs"><a href="./">${t('homePage')}</a></nav>
    <h1 class="page-title">${t('coursesTitle')}</h1>
    <p class="lead">${t('coursesText')}</p>
    <div class="course-grid">${cards}</div>
    <p class="note">${t('progressNote')}</p>
  </section>`;
}

// ---------- The left column of a course: progress + units ----------
function unitNav(c, current) {
  const done = doneCount(c), all = c.units.length;
  const items = c.units.map((u, i) => {
    const st = progress[c.id]?.[u.id];
    const state = st?.done ? 'done' : st?.correct?.length ? 'half' : '';
    return `<li><a href="#/${c.id}/${u.id}" class="${state} ${u.id === current ? 'on' : ''}" ${u.id === current ? 'aria-current="page"' : ''}>
      <span class="dot">${st?.done ? icon('check') : i + 1}</span>
      <span><b>${esc(tr(u, 'title'))}</b><small>${t('minutes', u.minutes)}${u.questions?.length ? ' · ' + t('questionsN', u.questions.length) : ''}</small></span>
    </a></li>`;
  }).join('');
  return `<aside class="unit-nav">
    <a class="nav-course ${current ? '' : 'on'}" href="#/${c.id}">${esc(tr(c, 'title'))}</a>
    <div class="nav-progress">${bar(done, all)}<small>${done === all ? t('courseDone') : t('completeN', done, all)}</small></div>
    <div class="nav-title">${t('units')}</div>
    <ol>${items}</ol>
    <button type="button" class="link-btn" id="reset-progress">${icon('undo')}${t('resetProgress')}</button>
    <p class="note">${t('progressNote')}</p>
  </aside>`;
}

function wireReset(c, rerender) {
  const btn = document.getElementById('reset-progress');
  btn.onclick = () => {
    // Two clicks, so a stray click does not wipe the progress.
    if (!btn.classList.contains('confirm')) {
      btn.classList.add('confirm');
      btn.lastChild.textContent = t('resetConfirm');
      setTimeout(() => btn.isConnected && (btn.classList.remove('confirm'), btn.lastChild.textContent = t('resetProgress')), 3000);
      return;
    }
    delete progress[c.id];
    saveProgress();
    rerender();
  };
}

// ---------- View 2: a course overview ----------
function renderCourse(c) {
  document.title = `${tr(c, 'title')} · ${t('brand')}`;
  const done = doneCount(c), all = c.units.length;
  const go = nextUnit(c), goIndex = c.units.indexOf(go) + 1;
  const outline = c.units.map((u, i) => `<li class="${isDone(c.id, u.id) ? 'done' : ''}">
      <a href="#/${c.id}/${u.id}"><span class="num">${isDone(c.id, u.id) ? icon('check') : i + 1}</span>
      <span><b>${esc(tr(u, 'title'))}</b><small>${esc(tr(u, 'summary') || '')}</small></span>
      <em>${t('minutes', u.minutes)}</em></a></li>`).join('');
  app.innerHTML = `<div class="course-layout">
    ${unitNav(c, null)}
    <section class="course-main">
      <nav class="crumbs"><a href="./">${t('homePage')}</a> › <a href="courses.html">${t('allCourses')}</a></nav>
      <div class="course-head">
        <div class="course-icon">${icon(c.icon || 'book')}</div>
        <div>
          <h1 class="page-title">${esc(tr(c, 'title'))}</h1>
          ${metaRow(c)}
        </div>
      </div>
      <p class="lead">${esc(tr(c, 'description'))}</p>
      <div class="progress-card">
        <div>${bar(done, all)}<small>${done === all ? t('courseDone') : t('completeN', done, all)}</small></div>
        <a class="btn btn-primary" href="#/${c.id}/${go.id}">${done === all ? t('reviewCourse') : done || started(c) ? t('continueCourse') + ' · ' + t('unitN', goIndex) : t('startCourse')}${icon('arrow', 'icon flip')}</a>
      </div>
      <h2 class="section-title">${t('youWillLearn')}</h2>
      <ol class="outline">${outline}</ol>
      <div class="lecturer-box">${icon('cap')}<div><b>${t('forLecturers')}</b><p>${t('forLecturersText')}</p></div></div>
    </section>
  </div>`;
  wireReset(c, () => renderCourse(c));
}

// ---------- View 3: a unit ----------
async function renderUnit(c, u) {
  document.title = `${tr(u, 'title')} · ${tr(c, 'title')}`;
  const i = c.units.indexOf(u);
  const prev = c.units[i - 1], next = c.units[i + 1];
  const qs = u.questions || [];
  app.innerHTML = `<div class="course-layout">
    ${unitNav(c, u.id)}
    <section class="course-main">
      <nav class="crumbs"><a href="courses.html">${t('allCourses')}</a> › <a href="#/${c.id}">${esc(tr(c, 'title'))}</a></nav>
      <p class="eyebrow">${t('unitN', i + 1)} · ${t('minutes', u.minutes)}</p>
      <h1 class="page-title">${esc(tr(u, 'title'))}</h1>
      <div class="unit-actions">
        ${u.model ? `<a class="btn btn-primary" href="explore.html#${esc(u.model)}">${icon('orbit')}${t('seeInModel')}</a>` : ''}
        <button type="button" class="btn" id="copy-link">${icon('tag')}<span>${t('copyLink')}</span></button>
      </div>
      <article id="article" class="paper"><p class="muted">…</p></article>
      <section class="check" aria-labelledby="check-title">
        <h2 id="check-title">${icon('question')}${t('checkTitle')}</h2>
        ${qs.length ? `<p class="muted">${t('checkText')}</p>` : ''}
        <ol class="questions">${qs.map((q, qi) => questionHTML(q, qi)).join('')}</ol>
        <div id="unit-status"></div>
      </section>
      <nav class="unit-pager">
        ${prev ? `<a class="btn" href="#/${c.id}/${prev.id}">${icon('back', 'icon flip')}<span><small>${t('prevUnit')}</small>${esc(tr(prev, 'title'))}</span></a>` : `<a class="btn" href="#/${c.id}">${icon('back', 'icon flip')}<span>${t('backToCourse')}</span></a>`}
        ${next ? `<a class="btn next" href="#/${c.id}/${next.id}"><span><small>${t('nextUnit')}</small>${esc(tr(next, 'title'))}</span>${icon('arrow', 'icon flip')}</a>` : `<a class="btn next" href="#/${c.id}"><span>${t('backToCourse')}</span>${icon('arrow', 'icon flip')}</a>`}
      </nav>
    </section>
  </div>`;
  window.scrollTo(0, 0);
  wireReset(c, () => renderUnit(c, u));

  const copyBtn = document.getElementById('copy-link');
  copyBtn.onclick = async () => {
    try { await navigator.clipboard.writeText(location.href); copyBtn.lastChild.textContent = t('copied'); } catch {}
  };

  wireQuestions(c, u);
  showStatus(c, u);

  // The article: same Markdown files as in Explore, without its own title.
  const box = document.getElementById('article');
  const { text, translated } = await loadArticle(u.article);
  const { meta, body } = parseFrontMatter(text ?? `---\n---\n${t('notWritten')}`);
  const tags = (meta.tags || '').split(',').map(s => s.trim()).filter(Boolean).map(s => `<span class="tag">${esc(s)}</span>`).join('');
  box.innerHTML = `${text && !translated ? `<p class="muted">${marked.parseInline(t('notTranslated'))}</p>` : ''}
    ${tags ? `<div class="tags">${tags}</div>` : ''}${marked.parse(body)}`;
  enhanceArticle(box);
  // Links into the model (#/Envelope/Walls) open the 3D view in Explore.
  for (const a of box.querySelectorAll('a[href^="#/"]')) {
    const h = a.getAttribute('href');
    a.href = 'explore.html' + h;
    if (!h.startsWith('#/article/')) a.classList.add('model-link');
  }
}

function questionHTML(q, qi) {
  const prompt = `<p class="q-text"><span class="q-num">${qi + 1}</span>${esc(tr(q, 'q'))}</p>`;
  if (!q.options) {
    return `<li class="question" data-q="${qi}">${prompt}
      <form class="q-number">
        <label><span class="sr">${t('yourAnswer')}</span><input type="text" inputmode="decimal" autocomplete="off" aria-label="${esc(t('yourAnswer'))}"><em>${esc(q.unit === 'cm' && lang === 'he' ? 'ס״מ' : q.unit === 'm' && lang === 'he' ? 'מ׳' : q.unit || '')}</em></label>
        <button type="submit" class="btn">${t('checkAnswer')}</button>
      </form>
      <div class="feedback" aria-live="polite"></div></li>`;
  }
  const opts = tr(q, 'options');
  return `<li class="question" data-q="${qi}">${prompt}
    <div class="options" role="group">${opts.map((o, oi) =>
      `<button type="button" class="option" data-o="${oi}"><span class="letter">${'ABCDEF'[oi]}</span><span dir="auto">${esc(o)}</span></button>`).join('')}</div>
    <div class="feedback" aria-live="polite"></div></li>`;
}

function wireQuestions(c, u) {
  const st = unitState(c.id, u.id);
  for (const li of document.querySelectorAll('.question')) {
    const qi = +li.dataset.q, q = u.questions[qi];
    const fb = li.querySelector('.feedback');
    const right = () => {
      li.classList.add('solved'); li.classList.remove('wrong');
      fb.innerHTML = `<p class="ok">${icon('check')}<b>${t('correct')}</b> ${esc(tr(q, 'explain') || '')}</p>`;
      li.querySelectorAll('button, input').forEach(el => (el.disabled = true));
    };
    const wrongAnswer = () => {
      li.classList.add('wrong');
      fb.innerHTML = `<p class="bad">${t('wrong')}</p>`;
    };
    const record = ok => {
      if (ok) { if (!st.correct.includes(qi)) st.correct.push(qi); right(); }
      else wrongAnswer();
      st.done = st.done || st.correct.length === u.questions.length;
      saveProgress();
      showStatus(c, u);
      refreshNav(c, u);
    };

    if (q.options) {
      const buttons = li.querySelectorAll('.option');
      buttons.forEach(b => (b.onclick = () => {
        buttons.forEach(x => x.classList.remove('chosen-wrong'));
        const ok = +b.dataset.o === q.answer;
        b.classList.add(ok ? 'chosen-right' : 'chosen-wrong');
        record(ok);
      }));
      if (st.correct.includes(qi)) { buttons[q.answer].classList.add('chosen-right'); right(); }
    } else {
      const input = li.querySelector('input');
      li.querySelector('form').onsubmit = e => {
        e.preventDefault();
        const v = parseFloat(input.value.replace(',', '.'));
        if (Number.isNaN(v)) return input.focus();
        record(Math.abs(v - q.answer) <= (q.tolerance ?? 0) + 1e-9);
      };
      if (st.correct.includes(qi)) { input.value = q.answer; right(); }
    }
  }
}

// The line under the questions: "Unit complete" or a "Mark as complete" button
// for units without questions.
function showStatus(c, u) {
  const el = document.getElementById('unit-status');
  const st = unitState(c.id, u.id);
  const n = u.questions?.length || 0;
  if (st.done) {
    const i = c.units.indexOf(u), next = c.units[i + 1];
    el.innerHTML = `<div class="unit-done">${icon('check')}<b>${t('unitDone')}</b>
      ${next ? `<a class="btn btn-primary" href="#/${c.id}/${next.id}">${t('nextUnit')}${icon('arrow', 'icon flip')}</a>` : `<a class="btn btn-primary" href="#/${c.id}">${t('backToCourse')}${icon('arrow', 'icon flip')}</a>`}</div>`;
  } else if (!n) {
    el.innerHTML = `<button type="button" class="btn btn-primary" id="mark-done">${icon('check')}${t('markDone')}</button>`;
    document.getElementById('mark-done').onclick = () => { st.done = true; saveProgress(); showStatus(c, u); refreshNav(c, u); };
  } else {
    el.innerHTML = `<div class="score">${bar(st.correct.length, n)}<small dir="ltr">${st.correct.length} / ${n}</small></div>`;
  }
}

// Update the left column after an answer, without redrawing the article.
function refreshNav(c, u) {
  const nav = document.querySelector('.unit-nav');
  const tmp = document.createElement('div');
  tmp.innerHTML = unitNav(c, u.id);
  nav.replaceWith(tmp.firstElementChild);
  wireReset(c, () => renderUnit(c, u));
}

// ---------- Start: load the courses and follow the address ----------
let courses = [];
async function route() {
  const [cid, uid] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (!cid) return renderList(courses);
  const c = courses.find(x => x.id === cid);
  if (!c || c.status === 'coming-soon') {
    app.innerHTML = `<section class="wrap"><h1 class="page-title">${t('courseNotFound')}</h1>
      <a class="btn" href="courses.html">${icon('back', 'icon flip')}${t('allCourses')}</a></section>`;
    return;
  }
  const u = uid && c.units.find(x => x.id === uid);
  if (u) return renderUnit(c, u);
  renderCourse(c);
  window.scrollTo(0, 0);
}

try {
  const data = await fetch('content/courses.json').then(r => r.json());
  courses = Object.entries(data.courses).map(([id, c]) => ({ id, ...c }));
  window.addEventListener('hashchange', route);
  route();
} catch (err) {
  app.innerHTML = `<section class="wrap"><p>${esc(t('startError') + err.message)}</p></section>`;
}
