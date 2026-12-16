// =============================================================
//  search.js — the search box in the sidebar
//  Finds parts and articles by name, tag (e.g. "SI 2378") or any
//  word in the article text.
// =============================================================
import { parseFrontMatter, loadArticle } from './articles.js';
import { t } from './i18n.js';

const input = document.getElementById('search');
const list = document.getElementById('search-results');
let index = [];   // one entry per article: { hash, title, where, tags, text }
let results = []; // what is currently shown
let active = 0;   // which result the arrow keys point at

// Build the index: download every article once, in the background.
// entries: [{ hash, file, title, where }] — one per part of every model and
// per group overview (see the end of main.js).
export async function initSearch(entries, onPreview) {
  const files = {}; // the same article can belong to several parts: download it once
  const read = f => (files[f] ??= loadArticle(f).then(a => a.text ?? ''));
  index = await Promise.all(entries.map(async e => {
    const { meta, body } = parseFrontMatter(await read(e.file));
    // Strip Markdown symbols so snippets read as plain text.
    // HTML tags (e.g. the calculators' <details>) are dropped first.
    const text = body.replace(/<[^>]+>/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[#*>|_`-]+/g, ' ').replace(/\s+/g, ' ').trim();
    return { hash: e.hash, title: e.title || meta.title || e.file, where: e.where, tags: meta.tags || '', text };
  }));

  input.addEventListener('input', () => { active = 0; update(); });
  input.addEventListener('keydown', e => {
    // On phones the list grows upwards from the search bar, so the keys swap.
    const upward = getComputedStyle(list).flexDirection === 'column-reverse';
    const key = upward ? { ArrowDown: 'ArrowUp', ArrowUp: 'ArrowDown' }[e.key] ?? e.key : e.key;
    if (key === 'ArrowDown') active = Math.min(active + 1, results.length - 1);
    else if (key === 'ArrowUp') active = Math.max(active - 1, 0);
    else if (e.key === 'Enter' && results[active]) return open(results[active]);
    else if (e.key === 'Escape') { input.value = ''; update(); return input.blur(); }
    else return;
    e.preventDefault();
    render();
  });
  // Hovering a result highlights that part in the 3D model.
  list.addEventListener('mouseover', e => {
    const li = e.target.closest('li');
    onPreview(li ? li.dataset.hash : null);
  });
  list.addEventListener('mouseleave', () => onPreview(null));
}

// Every word typed must appear somewhere; title and tag matches rank higher.
function update() {
  const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) { results = []; return render(); }
  results = index.map(a => {
    const title = a.title.toLowerCase(), tags = a.tags.toLowerCase(), text = a.text.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (title.includes(w)) score += 10;
      else if (tags.includes(w)) score += 5;
      else if (text.includes(w)) score += 1;
      else return null; // a word not found anywhere: not a result
    }
    return { ...a, score, snippet: snippet(a.text, words[0]) };
  }).filter(Boolean).sort((a, b) => b.score - a.score);
  render();
}

// A short piece of text around the first match, like a search engine shows.
function snippet(text, word) {
  const i = text.toLowerCase().indexOf(word);
  if (i < 0) return text.slice(0, 90) + '…';
  const start = Math.max(0, i - 40);
  return (start ? '…' : '') + text.slice(start, i + 60) + '…';
}

const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function render() {
  document.body.classList.toggle('searching', !!input.value.trim());
  if (!input.value.trim()) { list.innerHTML = ''; return; }
  if (!results.length) { list.innerHTML = `<li class="empty">${t('noResults')}</li>`; return; }
  list.innerHTML = results.map((r, i) => `
    <li data-hash="${esc(r.hash)}" class="${i === active ? 'active' : ''}">
      <b>${esc(r.title)}</b> <span class="where">${esc(r.where)}</span>
      <small>${esc(r.snippet)}</small>
    </li>`).join('');
  list.querySelectorAll('li[data-hash]').forEach((li, i) => (li.onclick = () => open(results[i])));
}

function open(r) {
  location.hash = '#/' + r.hash;
  input.value = '';
  update();
}
