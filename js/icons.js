// =============================================================
//  icons.js — small line icons used in the sidebar (24 x 24, drawn as SVG)
//  To give a model or a list its own icon, add a name here and use it
//  as "icon" in content/models.json or content/taxonomies.json.
// =============================================================
const PATHS = {
  building:   '<path d="M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3"/>',
  city:       '<path d="M3 21h18M4 21V11h5v10M9 21V5h6v16M15 21v-8h5v8M11.5 9h1M11.5 13h1"/>',
  detail:     '<path d="M3 20h4v-4h4v-4h4V8h4V4h2"/><path d="M5 13l12-9" stroke-dasharray="2 2"/>',
  layers:     '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  helmet:     '<path d="M3 17h18M5 17v-2a7 7 0 0 1 14 0v2M10 8v4M14 8v4"/>',
  tag:        '<path d="M3 12V3h9l9 9-9 9-9-9z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  search:     '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  home:       '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',
  recenter:   '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="2.5"/>',
  list:       '<path d="M9 6h12M9 12h12M9 18h12M4 6h.5M4 12h.5M4 18h.5"/>',
  chevron:    '<path d="M9 6l6 6-6 6"/>',
  rotate:     '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/>',
  zoom:       '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M8 11h6M11 8v6"/>',
  pointer:    '<path d="M6 3l12 7-5.5 1.5L10 17z"/><path d="M13 13l5 5"/>',
  palette:    '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-2 0-3 4 0 5-1 2-3 2-4a9 9 0 0 0-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  xray:       '<circle cx="12" cy="12" r="8" stroke-dasharray="3 2"/><circle cx="12" cy="12" r="3"/>',
  globe:      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  section:    '<path d="M4 15l8-4 8 4-8 4z"/><path d="M4 9l8-4 8 4" stroke-dasharray="2 2"/><path d="M2 12h20"/>',
  fill:       '<rect x="4" y="4" width="16" height="16"/><path d="M4 12l8-8M4 20L20 4M12 20l8-8"/>',
  flip:       '<path d="M7 4v16M17 4v16M7 8h10M14 5l3 3-3 3"/>',
  tower:      '<path d="M8 21V3h8v18M5 21h14M10.5 6h3M10.5 9.5h3M10.5 13h3M10.5 16.5h3"/>',
  house:      '<path d="M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-5h4v5"/>',
  public:     '<path d="M3 9l9-5 9 5M4 9h16M6 9v9M10 9v9M14 9v9M18 9v9M3 21h18M4 18h16"/>',
  floor:      '<path d="M3 5h18v14H3zM10 5v6H3M14 19v-6h7M10 15v4"/>',
  facade:     '<path d="M4 3v18M9 3v18M9 7h11M9 12h11M9 17h11M14 3v4M17 7v5M14 12v5M17 17v4"/>',
  furniture:  '<path d="M4 11h16M6 11v9M18 11v9M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/>',
  landscape:  '<path d="M3 20h18M12 20v-6"/><circle cx="12" cy="9" r="5"/><path d="M5 20v-3h4v3"/>',
  zoomOut:    '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M8 11h6"/>',
  calc:       '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h1M11.5 11h1M15 11h1M8 14.5h1M11.5 14.5h1M15 14.5h1M8 18h1M11.5 18h1M15 18h1"/>',
  pen:        '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
  undo:       '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  trash:      '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  download:   '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  check:      '<path d="M5 12l5 5 9-10"/>',
  back:       '<path d="M10 6l-6 6 6 6M4 12h16"/>',
  arrow:      '<path d="M14 6l6 6-6 6M20 12H4"/>',
  clock:      '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  lock:       '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  book:       '<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2V5z"/><path d="M4 20a2 2 0 0 0 2 2h13v-4M8 7h7M8 10.5h5"/>',
  units:      '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  question:   '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/>',
  cap:        '<path d="M2 9l10-5 10 5-10 5-10-5z"/><path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5M22 9v6"/>',
  orbit:      '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/><ellipse cx="12" cy="12" rx="11" ry="4" stroke-dasharray="2 2.5"/>',
  upload:     '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
  plus:       '<path d="M12 5v14M5 12h14"/>',
  eye:        '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:     '<path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.2 3.9M6.6 7.6C3.8 9.4 2 12 2 12s3.5 6 10 6c1.6 0 3-.4 4.3-1"/><path d="M9.9 10a3 3 0 0 0 4.2 4.1"/>',
  note:       '<path d="M5 3h10l4 4v14H5z"/><path d="M15 3v4h4M8 11h8M8 15h8M8 19h5"/>',
  link:       '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  file:       '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>',
  up:         '<path d="M6 15l6-6 6 6"/>',
  down:       '<path d="M6 9l6 6 6-6"/>',
  play:       '<path d="M7 4l13 8-13 8z"/>',
  share:      '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>',
  explode:    '<path d="M12 8l5 2.5-5 2.5-5-2.5z"/><path d="M12 2l5 2.5L12 7 7 4.5z"/><path d="M12 14l5 2.5-5 2.5-5-2.5z"/><path d="M21 8V3M19.5 4.5L21 3l1.5 1.5M21 14v5M19.5 17.5L21 19l1.5-1.5"/>',
  fit:        '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  teach:      '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/><path d="M7 12l3-3 2 2 4-4"/>',
  cube:       '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
};

// The same drawing under a second name
const SAME = { stairs: 'detail', zoomIn: 'zoom', edit: 'pen' };

export function icon(name, cls = 'icon') {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[SAME[name] ?? name] ?? PATHS.cube}</svg>`;
}
