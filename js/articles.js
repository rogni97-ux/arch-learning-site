// =============================================================
//  articles.js — loads a Markdown article and shows it in the panel
// =============================================================
import { marked } from 'marked';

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

export async function showArticle(name, layerKey, config) {
  const res = await fetch(`content/articles/${name}.md`);
  const text = res.ok ? await res.text() : `---\ntitle: ${name}\n---\n*This article has not been written yet.*`;
  const { meta, body } = parseFrontMatter(text);

  // Breadcrumb: Category › Layer (the category name links to its overview)
  const catKey = layerKey ? layerKey.split('/')[0] : null;
  const crumb = catKey
    ? `<a href="#/${catKey}">${config.categories[catKey].label}</a> › ${config.layers[layerKey].label}`
    : 'Category overview';

  // Standards tags, e.g. "SI 5281, LEED" -> small pills
  const tags = (meta.tags || '').split(',').map(t => t.trim()).filter(Boolean)
    .map(t => `<span class="tag">${t}</span>`).join('');

  box.innerHTML = `
    <div class="crumb">${crumb}</div>
    <h1>${meta.title || name}</h1>
    ${meta.status === 'draft' ? '<div class="draft">Draft — content not yet reviewed</div>' : ''}
    ${tags ? `<div class="tags">${tags}</div>` : ''}
    ${marked.parse(body)}`;

  // Image paths in Markdown are written relative to the article file
  // (e.g. ../images/stair.svg); fix them up for the page.
  box.querySelectorAll('img').forEach(img => {
    const src = img.getAttribute('src');
    if (src.startsWith('../')) img.src = 'content/' + src.slice(3);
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

  panel.scrollTop = 0;
  panel.setAttribute('aria-hidden', 'false');
}

export function hideArticle() {
  panel.setAttribute('aria-hidden', 'true');
}
