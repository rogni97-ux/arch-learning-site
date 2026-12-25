// =============================================================
//  page.js — the frame shared by the plain pages (start page, lesson
//  studio, lesson, courses): language, reading direction and the top bar.
//
//  A page only needs an empty <header class="topbar" data-page="courses">;
//  data-page says which menu entry is "here". To add an entry to the menu
//  of every page, add a line to SITE below (Explore uses it too).
// =============================================================
import { t, lang, switchLanguage, translatePage } from './i18n.js';
import { icon } from './icons.js';

export const SITE = [
  { id: 'studio', href: 'studio.html', label: 'goStudio', icon: 'teach' },
  { id: 'lesson', href: 'lesson.html', label: 'goLesson', icon: 'play' },
  { id: 'courses', href: 'courses.html', label: 'goCourses', icon: 'cap' },
  { id: 'explore', href: 'explore.html', label: 'goExplore', icon: 'orbit' },
];

const header = document.querySelector('header.topbar');
if (header) {
  const here = header.dataset.page;
  header.innerHTML = `
    <a class="brand" href="./"><span class="mark">BA</span><span class="brand-name">${t('brand')}</span></a>
    <nav class="topnav" aria-label="${t('siteMenu')}">${SITE.map(p =>
      `<a href="${p.href}"${p.id === here ? ' class="on" aria-current="page"' : ''}>${t(p.label)}</a>`).join('')}</nav>
    <div id="top-actions" class="top-actions"></div>
    <button id="lang" class="topbar-btn" type="button" title="${t('languageTip')}">${icon('globe')}<span>${t('language')}</span></button>`;
  document.getElementById('lang').onclick = switchLanguage;
  translatePage();
  // These are text pages, so Hebrew mirrors the whole layout.
  if (lang === 'he') document.documentElement.dir = 'rtl';
  for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon);
}
