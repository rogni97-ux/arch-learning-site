// =============================================================
//  articles.js — loads Markdown articles and shows them (all pages)
// =============================================================
import { marked } from 'marked';
import { t, lang } from './i18n.js';
import { esc } from './ui.js';

// Each article starts with a small header ("front matter") between --- lines:
//   ---
//   title: Stairs
//   category: Circulation
//   tags: SI 1918, LEED
//   ---
// This function splits that header from the article text.
export function parseFrontMatter(text) {
  const m = text.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: text.slice(m[0].length) };
}

// An article, ready to show: its title and the pieces of HTML around and
// inside it. fallback: Markdown shown when the file does not exist.
export async function readArticle(file, { title = file, fallback = t('notWritten') } = {}) {
  const { text, translated } = file ? await loadArticle(file) : { text: null, translated: true };
  const { meta, body } = parseFrontMatter(text ?? fallback);
  // Standards tags, e.g. "SI 5281, LEED" -> small pills
  const tags = (meta.tags || '').split(',').map(s => s.trim()).filter(Boolean)
    .map(s => `<span class="tag">${esc(s)}</span>`).join('');
  return {
    title: meta.title || title,
    draft: meta.status === 'draft' ? `<div class="draft">${t('draft')}</div>` : '',
    untranslated: text && !translated ? `<p class="muted">${marked.parseInline(t('notTranslated'))}</p>` : '',
    tags: tags ? `<div class="tags">${tags}</div>` : '',
    body: marked.parse(body),
  };
}

// Show an article in the side panel of Explore.
//   file     : Markdown file name in content/articles (without .md)
//   title    : title to use if the file has none / does not exist yet
//   crumb    : small "Model › Part" line above the title (HTML)
//   chips    : system / discipline links under the title (HTML)
//   fallback : text shown when the article file does not exist yet
//   after    : extra HTML added at the end (e.g. a list of parts)
// Returns false when another article was asked for in the meantime.
let latest = 0;
export async function showArticle({ file, title, crumb = '', chips = '', fallback, after = '' }) {
  const me = ++latest;
  const a = await readArticle(file, { title, fallback });
  if (me !== latest) return false;
  const box = document.getElementById('article');
  box.innerHTML = `<div class="crumb">${crumb}</div>
    <h1>${esc(a.title)}</h1>
    ${chips}${a.draft}${a.untranslated}${a.tags}${a.body}${after}`;
  enhanceArticle(box);
  const panel = document.getElementById('panel');
  panel.scrollTop = box.scrollTop = 0; // (on a phone the text scrolls inside the panel)
  panel.inert = false;
  return true;
}

export function hideArticle() {
  latest++;
  document.getElementById('panel').inert = true; // closed: Tab skips it
}

// Links to parts of our models (#/building/Envelope/Walls) inside an article
// shown outside Explore: point them there. toHref(hash) gives the address.
export function linkToExplore(box, toHref = hash => 'explore.html' + hash, newTab = false) {
  for (const a of box.querySelectorAll('a[href^="#/"]')) {
    const hash = a.getAttribute('href');
    a.href = toHref(hash);
    if (newTab) a.target = '_blank';
    if (!hash.startsWith('#/article/')) a.classList.add('model-link');
  }
}

// After an article's HTML is in place: fix image paths, wrap captioned images
// in figures and start the calculators. Also used by the course and lesson pages.
export function enhanceArticle(box) {
  // Image paths in Markdown are written relative to the article file
  // (e.g. ../images/stair.svg); fix them up for the page.
  box.querySelectorAll('img').forEach(img => {
    const src = img.getAttribute('src');
    if (src.startsWith('../')) img.src = 'content/' + src.slice(3);
    img.loading = 'lazy';    // only download images when scrolled near
    img.decoding = 'async';  // decode them without pausing scrolling
  });

  // Wrap images that have a title ("caption") in a figure, Wikipedia-style.
  box.querySelectorAll('img[title]').forEach(img => {
    const fig = document.createElement('figure');
    img.replaceWith(fig);
    fig.append(img, Object.assign(document.createElement('figcaption'), { textContent: img.title }));
    // If the image was alone in a paragraph, lift the figure out of it.
    const p = fig.parentElement;
    if (p.tagName === 'P' && p.childNodes.length === 1) p.replaceWith(fig);
  });

  // Interactive tools written in the article as <div data-calc="ramp"></div>.
  // Their code is only downloaded for the few articles that have one.
  // Returns a promise that settles once they are in place.
  if (!box.querySelector('[data-calc]')) return Promise.resolve();
  return import('./calculators.js').then(m => m.mountCalculators(box));
}

// Read an article in the current language: content/articles/he/<file>.md for
// Hebrew, falling back to the English file (with a note) if not translated yet.
// Each file is downloaded once per visit; the search box reads them too.
const files = new Map();
export function loadArticle(file) {
  if (!files.has(file)) files.set(file, fetchArticle(file).catch(err => { files.delete(file); throw err; }));
  return files.get(file);
}
async function fetchArticle(file) {
  const get = async path => {
    const res = await fetch(`content/articles/${path}.md`, { cache: 'no-cache' });
    if (!res.ok && res.status !== 404) throw new Error(`${path}.md (${res.status})`);
    return res.ok ? res.text() : null;
  };
  const own = lang === 'en' ? null : await get(`${lang}/${file}`);
  return own ? { text: own, translated: true } : { text: await get(file), translated: lang === 'en' };
}
