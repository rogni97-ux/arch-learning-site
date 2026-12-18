// =============================================================
//  landing.js — the start page (index.html): the lesson studio first,
//  Courses and Explore second. Fills in the texts and the small counts.
// =============================================================
import { t, lang, switchLanguage, translatePage } from './i18n.js';
import { icon } from './icons.js';

translatePage();
// A plain text page, so Hebrew mirrors the whole layout.
if (lang === 'he') document.documentElement.dir = 'rtl';
for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon);

const langBtn = document.getElementById('lang');
langBtn.innerHTML = `${icon('globe')}<span>${t('language')}</span>`;
langBtn.title = t('languageTip');
langBtn.onclick = switchLanguage;

// "2 open · 5 coming soon" and "11 models · 4 scales"
const getJSON = url => fetch(url, { cache: 'no-cache' }).then(r => r.json()).catch(() => null);
getJSON('content/courses.json').then(data => {
  if (!data) return;
  const all = Object.values(data.courses);
  const soon = all.filter(c => c.status === 'coming-soon').length;
  document.getElementById('courses-meta').textContent = t('coursesCount', all.length - soon, soon);
});
getJSON('content/models.json').then(data => {
  if (data) document.getElementById('explore-meta').textContent = t('exploreCount', Object.keys(data.models).length);
});

// "3 lessons in this browser", when the lecturer already has some
import('./lesson-store.js').then(s => s.listLessons()).then(list => {
  if (list.length) document.getElementById('studio-meta').textContent = t('lessonsHere', list.length);
}).catch(() => {});
