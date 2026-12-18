// =============================================================
//  articles.js — loads a Markdown article and shows it in the panel
// =============================================================
import { marked } from 'marked';
import { t, lang } from './i18n.js';

const panel = document.getElementById('panel');
const box = document.getElementById('article');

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

// Show an article in the side panel.
//   file     : Markdown file name in content/articles (without .md)
//   title    : title to use if the file has none / does not exist yet
//   crumb    : small "Model › Part" line above the title (HTML)
//   chips    : system / discipline links under the title (HTML)
//   fallback : text shown when the article file does not exist yet
//   after    : extra HTML added at the end (e.g. a list of parts)
export async function showArticle({ file, title = '', crumb = '', chips = '', fallback = t('notWritten'), after = '' }) {
  const { text, translated } = file ? await loadArticle(file) : { text: null, translated: true };
  const { meta, body } = parseFrontMatter(text ?? `---\ntitle: ${title}\n---\n${fallback}`);
  const note = text && !translated ? `<p class="muted">${marked.parseInline(t('notTranslated'))}</p>` : '';

  // Standards tags, e.g. "SI 5281, LEED" -> small pills
  const tags = (meta.tags || '').split(',').map(t => t.trim()).filter(Boolean)
    .map(t => `<span class="tag">${t}</span>`).join('');

  box.innerHTML = `
    <div class="crumb">${crumb}</div>
    <h1>${meta.title || title || file}</h1>
    ${chips}
    ${meta.status === 'draft' ? `<div class="draft">${t('draft')}</div>` : ''}
    ${note}
    ${tags ? `<div class="tags">${tags}</div>` : ''}
    ${marked.parse(body)}
    ${after}`;

  enhanceArticle(box);

  panel.scrollTop = 0;
  panel.setAttribute('aria-hidden', 'false');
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
export async function loadArticle(file) {
  if (lang !== 'en') {
    const res = await fetch(`content/articles/${lang}/${file}.md`, { cache: 'no-cache' });
    if (res.ok) return { text: await res.text(), translated: true };
  }
  const res = await fetch(`content/articles/${file}.md`, { cache: 'no-cache' });
  return { text: res.ok ? await res.text() : null, translated: lang === 'en' };
}

export function hideArticle() {
  panel.setAttribute('aria-hidden', 'true');
}
