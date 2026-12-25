// =============================================================
//  landing.js — the start page (index.html): fills in the small counts
//  under the four doors. (Texts, icons and the top bar: js/page.js.)
// =============================================================
import { t } from './i18n.js';
import { getJSON } from './ui.js';
import { countLessons } from './lesson-store.js';

const put = (id, text) => (document.getElementById(id).textContent = text);
const skip = () => {}; // a count that cannot be read is simply left out

// "2 open · 5 coming soon" and "11 models · 4 scales"
getJSON('content/courses.json').then(({ courses }) => {
  const all = Object.values(courses), soon = all.filter(c => c.status === 'coming-soon').length;
  put('courses-meta', t('coursesCount', all.length - soon, soon));
}).catch(skip);
getJSON('content/models.json').then(({ models, levels }) =>
  put('explore-meta', t('exploreCount', Object.keys(models).length, Object.keys(levels).length))).catch(skip);
// "3 lessons in this browser", when the lecturer already has some
countLessons().then(n => n && put('studio-meta', t('lessonsHere', n))).catch(skip);
