// =============================================================
//  calculators.js — small interactive tools inside articles
//
//  To put a calculator in an article, add this line to its Markdown:
//      <div data-calc="ramp"></div>      (or "stair", "drainage")
//  articles.js finds these after the article loads and calls mountCalculators.
//
//  Each calculator has a few number fields. Change any field and the others
//  update; a drawing underneath shows the result to scale.
//  Typical limits are shown as hints. They are for learning only: always
//  check the current regulations (marked "verify" in the text).
// =============================================================
import { lang } from './i18n.js';

// Interface text in both languages.
const TXT = {
  en: {
    rise: 'Height difference', run: 'Horizontal length', slope: 'Slope', length: 'Ramp length (along the slope)',
    angle: 'Angle', ratio: 'Ratio',
    rampOk: 'Gentle walkway: under 5% usually does not count as a ramp.',
    rampRamp: 'Accessible ramp range (up to 1:12 ≈ 8.3%). Needs handrails and landings.',
    rampSteep: 'Too steep for wheelchair users (over 1:12). Only for short service ramps.',
    rampTooSteep: 'Very steep: over 12.5% is not a walking ramp.',
    storey: 'Storey height (floor to floor)', maxRiser: 'Max riser height', tread: 'Tread depth (going)',
    risers: 'Number of risers', treads: 'Number of treads', riser: 'Actual riser height', flight: 'Flight length (plan)',
    blondel: '2R + G', pitch: 'Pitch',
    blondelOk: 'Comfortable: 2R + G is within 60–65 cm.',
    blondelBad: 'Uncomfortable: aim for 2R + G between 60 and 65 cm.',
    longFlight: 'Long flight: consider a landing halfway (check the maximum steps per flight).',
    start: 'Start height (at the drain)', distance: 'Distance to the high point', end: 'End height (high point)',
    drainLow: 'Below 1.5%: water may pond. Most flat roofs use 1.5–2% or more.',
    drainOk: 'Usual flat-roof slope range.',
    thick: 'Thick screed: check the extra weight and the door threshold / parapet heights.',
    cm: 'cm', m: 'm', pct: '%', deg: '°',
    drain: 'drain', water: 'water flow', slab: 'roof slab', screed: 'sloped screed',
    span: 'Span (clear length)', material: 'Material', concrete: 'Reinforced concrete', steel: 'Steel',
    ratioIn: 'Depth = span ÷', depth: 'Beam depth', width: 'Suggested width', profile: 'Nearest steel profile',
    beamNote: 'Rule of thumb for a first sketch only. The real size comes from the structural engineer (loads, supports, deflection).',
    beamLong: 'Long span: consider a deeper beam, a frame, or an extra support.',
  },
  he: {
    rise: 'הפרש גובה', run: 'אורך אופקי', slope: 'שיפוע', length: 'אורך הרמפה (לאורך השיפוע)',
    angle: 'זווית', ratio: 'יחס',
    rampOk: 'שביל מתון: פחות מ־5% בדרך כלל אינו נחשב רמפה.',
    rampRamp: 'טווח רמפה נגישה (עד 1:12 ≈ 8.3%). נדרשים מאחזי יד ומשטחי מנוחה.',
    rampSteep: 'תלול מדי למשתמשי כיסא גלגלים (מעל 1:12). רק לרמפות שירות קצרות.',
    rampTooSteep: 'תלול מאוד: מעל 12.5% אינה רמפת הליכה.',
    storey: 'גובה קומה (רצפה לרצפה)', maxRiser: 'רום מרבי', tread: 'שלח (עומק מדרך)',
    risers: 'מספר רומים', treads: 'מספר שלחים', riser: 'רום בפועל', flight: 'אורך המהלך (בתכנית)',
    blondel: '2R + G', pitch: 'שיפוע המדרגות',
    blondelOk: 'נוח: 2R + G בין 60 ל־65 ס״מ.',
    blondelBad: 'לא נוח: כדאי ש־2R + G יהיה בין 60 ל־65 ס״מ.',
    longFlight: 'מהלך ארוך: כדאי לשקול משטח ביניים (לבדוק מספר מדרגות מרבי במהלך).',
    start: 'גובה התחלה (בנקודת הניקוז)', distance: 'מרחק לנקודה הגבוהה', end: 'גובה סיום (נקודה גבוהה)',
    drainLow: 'מתחת ל־1.5% מים עלולים לעמוד. ברוב הגגות השטוחים 1.5–2% ומעלה.',
    drainOk: 'טווח שיפוע מקובל לגג שטוח.',
    thick: 'שכבת שיפועים עבה: לבדוק משקל נוסף וגובה סף / מעקה.',
    cm: 'ס״מ', m: 'מ׳', pct: '%', deg: '°',
    drain: 'מחסום', water: 'זרימת מים', slab: 'תקרת גג', screed: 'בטון שיפועים',
    span: 'מפתח (אורך חופשי)', material: 'חומר', concrete: 'בטון מזוין', steel: 'פלדה',
    ratioIn: 'עומק = מפתח ÷', depth: 'עומק הקורה', width: 'רוחב מוצע', profile: 'פרופיל פלדה קרוב',
    beamNote: 'כלל אצבע לסקיצה ראשונה בלבד. המידה האמיתית נקבעת על ידי מהנדס הקונסטרוקציה (עומסים, סמכים, שקיעה).',
    beamLong: 'מפתח ארוך: כדאי לשקול קורה עמוקה יותר, מסגרת או סמך נוסף.',
  },
};
const T = () => TXT[lang] ?? TXT.en;

const ORANGE = '#111', INK = '#111', MUTED = '#5c5c5c', FILL = '#e4e4e4'; // black and white (ORANGE kept as the name of the highlight)
const round = (v, d = 1) => (Number.isFinite(v) ? +v.toFixed(d) : 0);
const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toLocaleString(lang === 'he' ? 'he-IL' : 'en-GB', { maximumFractionDigits: d }) : '–');

// Fill every <div data-calc="..."> inside an article.
export function mountCalculators(root) {
  root.querySelectorAll('[data-calc]').forEach(el => {
    const make = { ramp: rampCalc, stair: stairCalc, drainage: drainageCalc, beam: beamCalc }[el.dataset.calc];
    if (make) { el.classList.add('calc'); make(el); }
  });
}

// ---------- shared building blocks ----------

// A row of number inputs. fields: [{ id, label, unit, value, step, min }]
// onInput(id) is called with the id of the field the user just changed.
function form(el, fields, onInput) {
  el.innerHTML = `
    <div class="calc-fields">${fields.map(f => `
      <label><span>${f.label}</span>
        <span class="calc-input"><input type="number" inputmode="decimal" data-id="${f.id}"
          value="${f.value}" step="${f.step ?? 'any'}" min="${f.min ?? 0}"><em>${f.unit}</em></span>
      </label>`).join('')}
    </div>
    <dl class="calc-out"></dl>
    <p class="calc-note"></p>
    <div class="calc-fig"></div>`;
  const inputs = Object.fromEntries([...el.querySelectorAll('input')].map(i => [i.dataset.id, i]));
  el.addEventListener('input', e => e.target.dataset.id && onInput(e.target.dataset.id));
  return {
    get: id => parseFloat(inputs[id].value),
    set: (id, v, d = 2) => { inputs[id].value = round(v, d); },
    out: rows => (el.querySelector('.calc-out').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')),
    note: (text, level) => { const p = el.querySelector('.calc-note'); p.textContent = text; p.dataset.level = level; },
    draw: svg => (el.querySelector('.calc-fig').innerHTML = svg),
  };
}

// Of three linked values, the two the user touched last are kept and the
// third is calculated. order = ids from oldest to newest edit.
function solveOrder(order, id) {
  order.splice(order.indexOf(id), 1);
  order.push(id);
  return order[0]; // the one to calculate
}

const svgText = (x, y, s, opts = '') => `<text x="${x}" y="${y}" ${opts}>${s}</text>`;

// ---------- 1. Ramp: height, horizontal length, slope ----------
function rampCalc(el) {
  const t = T();
  const order = ['slope', 'run', 'rise']; // by default the slope is calculated
  const f = form(el, [
    { id: 'rise', label: t.rise, unit: t.cm, value: 60 },
    { id: 'run', label: t.run, unit: t.m, value: 7.5 },
    { id: 'slope', label: t.slope, unit: t.pct, value: 8 },
  ], id => { update(solveOrder(order, id)); });

  function update(calc) {
    let rise = f.get('rise'), run = f.get('run'), slope = f.get('slope');
    if (calc === 'slope') { slope = rise / (run * 100) * 100; f.set('slope', slope); }
    if (calc === 'run') { run = rise / slope; f.set('run', run); }          // rise cm / slope % = run m
    if (calc === 'rise') { rise = slope * run; f.set('rise', rise, 1); }
    const length = Math.hypot(run, rise / 100);
    const angle = Math.atan(slope / 100) * 180 / Math.PI;
    f.out([[t.length, `${fmt(length, 2)} ${t.m}`], [t.angle, `${fmt(angle)}${t.deg}`], [t.ratio, slope > 0 ? `1 : ${fmt(100 / slope)}` : '–']]);
    if (slope <= 5) f.note(t.rampOk, 'ok');
    else if (slope <= 100 / 12) f.note(t.rampRamp, 'ok');
    else if (slope <= 12.5) f.note(t.rampSteep, 'warn');
    else f.note(t.rampTooSteep, 'bad');

    // Drawing: a side view of the ramp. Height is drawn at true scale up to a
    // point; very flat ramps get a little exaggeration so they stay visible.
    const W = 460, H = 200, pad = 40;
    const sx = (W - pad * 2) / Math.max(run, 0.01);
    const sy = Math.min(sx, (H - pad * 2) / Math.max(rise / 100, 0.01));
    const x0 = pad, y0 = H - pad, x1 = x0 + run * sx, y1 = y0 - (rise / 100) * sy;
    const colour = slope <= 100 / 12 ? ORANGE : '#8a8a8a';
    f.draw(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t.slope} ${fmt(slope)}%">
      <path d="M${x0} ${y0} L${x1} ${y0} L${x1} ${y1} Z" fill="${FILL}" stroke="${INK}"/>
      <line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="${colour}" stroke-width="4"/>
      <line x1="${x0 - 20}" y1="${y0}" x2="${x0}" y2="${y0}" stroke="${INK}" stroke-width="2"/>
      <line x1="${x1}" y1="${y1}" x2="${x1 + 30}" y2="${y1}" stroke="${INK}" stroke-width="2"/>
      ${svgText((x0 + x1) / 2, y0 + 22, `${fmt(run, 2)} ${t.m}`, 'text-anchor="middle"')}
      ${svgText(x1 + 6, (y0 + y1) / 2 + 4, `${fmt(rise)} ${t.cm}`)}
      ${svgText((x0 + x1) / 2 - 10, (y0 + y1) / 2 - 10, `${fmt(slope)}%`, `text-anchor="end" fill="${colour}" font-weight="600"`)}
    </svg>`);
  }
  update('slope');
}

// ---------- 2. Stair: storey height, riser, tread ----------
function stairCalc(el) {
  const t = T();
  const f = form(el, [
    { id: 'storey', label: t.storey, unit: t.cm, value: 300 },
    { id: 'maxRiser', label: t.maxRiser, unit: t.cm, value: 17.5 },
    { id: 'tread', label: t.tread, unit: t.cm, value: 28 },
  ], () => update());

  function update() {
    const Hs = f.get('storey'), rmax = f.get('maxRiser'), G = f.get('tread');
    const n = Math.max(1, Math.ceil(Hs / rmax - 1e-9)); // fewest risers that stay under the max
    const R = Hs / n;
    const b = 2 * R + G;
    f.out([
      [t.risers, n], [t.riser, `${fmt(R, 2)} ${t.cm}`], [t.treads, n - 1],
      [t.flight, `${fmt((n - 1) * G / 100, 2)} ${t.m}`],
      [t.blondel, `${fmt(b)} ${t.cm}`], [t.pitch, `${fmt(Math.atan(R / G) * 180 / Math.PI)}${t.deg}`],
    ]);
    const notes = [b >= 60 && b <= 65 ? t.blondelOk : t.blondelBad];
    if (n > 16) notes.push(t.longFlight);
    f.note(notes.join(' '), b >= 60 && b <= 65 ? (n > 16 ? 'warn' : 'ok') : 'warn');

    // Drawing: the step profile between two floor slabs, to scale.
    const W = 460, H = 240, pad = 30;
    const run = (n - 1) * G, s = Math.min((W - pad * 2 - 60) / Math.max(run, 1), (H - pad * 2) / Hs);
    const x0 = pad + 30, y0 = H - pad;
    let d = `M${x0 - 30} ${y0} L${x0} ${y0}`;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * G * s, y = y0 - (i + 1) * R * s;
      d += ` L${x} ${y}` + (i < n - 1 ? ` L${x + G * s} ${y}` : ` L${x + 40} ${y}`);
    }
    const xe = x0 + run * s, ye = y0 - Hs * s;
    f.draw(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${n} × ${fmt(R)} ${t.cm}">
      <path d="${d} L${xe + 40} ${y0} Z" fill="${FILL}" stroke="none"/>
      <path d="${d}" fill="none" stroke="${INK}" stroke-width="2"/>
      <line x1="${x0}" y1="${y0}" x2="${xe}" y2="${ye}" stroke="${ORANGE}" stroke-width="1.5" stroke-dasharray="5 4"/>
      <line x1="${xe + 50}" y1="${y0}" x2="${xe + 50}" y2="${ye}" stroke="${MUTED}"/>
      ${svgText(xe + 56, (y0 + ye) / 2 + 4, `${fmt(Hs, 0)} ${t.cm}`, `fill="${MUTED}"`)}
      ${svgText(x0, ye - 8, `${n} × ${fmt(R, 1)} ${t.cm}`, `fill="${ORANGE}" font-weight="600"`)}
      ${svgText((x0 + xe) / 2, y0 + 20, `${n - 1} × ${fmt(G, 0)} ${t.cm} = ${fmt(run / 100, 2)} ${t.m}`, 'text-anchor="middle"')}
    </svg>`);
  }
  update();
}

// ---------- 3. Flat-roof drainage: start height, slope, distance, end height ----------
function drainageCalc(el) {
  const t = T();
  const f = form(el, [
    { id: 'start', label: t.start, unit: t.cm, value: 8 },
    { id: 'slope', label: t.slope, unit: t.pct, value: 2 },
    { id: 'distance', label: t.distance, unit: t.m, value: 6 },
    { id: 'end', label: t.end, unit: t.cm, value: 20 },
  ], id => update(id === 'end' ? 'slope' : 'end')); // typing an end height gives the slope; anything else gives the end height

  function update(calc) {
    const start = f.get('start');
    let slope = f.get('slope'), dist = f.get('distance'), end = f.get('end');
    // end = start + slope × distance   (slope % × m = cm)
    if (calc === 'end') { end = start + slope * dist; f.set('end', end, 1); }
    if (calc === 'slope') { slope = (end - start) / dist; f.set('slope', slope); }
    f.out([[t.angle, `${fmt(Math.atan(slope / 100) * 180 / Math.PI, 2)}${t.deg}`], [t.ratio, slope > 0 ? `1 : ${fmt(100 / slope, 0)}` : '–']]);
    if (slope < 1.5) f.note(t.drainLow, 'warn');
    else if (end > 25) f.note(t.thick, 'warn');
    else f.note(t.drainOk, 'ok');

    // Drawing: section through the roof. Heights are exaggerated (they are
    // centimetres over metres) but in the right proportion to each other.
    const W = 460, H = 200, pad = 36, slabY = 140;
    const sx = (W - pad * 2) / Math.max(dist, 0.1), sy = 70 / Math.max(end, start, 1);
    const xa = pad, xb = pad + dist * sx;
    f.draw(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${fmt(start)} → ${fmt(end)} ${t.cm}">
      <rect x="${xa - 10}" y="${slabY}" width="${xb - xa + 20}" height="18" fill="#e4e4e4" stroke="${INK}"/>
      <path d="M${xa} ${slabY} L${xa} ${slabY - start * sy} L${xb} ${slabY - end * sy} L${xb} ${slabY} Z" fill="#f4f4f4" stroke="${INK}"/>
      <rect x="${xa - 8}" y="${slabY - start * sy - 4}" width="16" height="${start * sy + 22}" fill="${ORANGE}"/>
      <path d="M${xb - 30} ${slabY - end * sy - 14} L${xa + 40} ${slabY - start * sy - 14}" stroke="#111" stroke-width="2" marker-end="url(#arr)"/>
      <defs><marker id="arr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="#111"/></marker></defs>
      ${svgText((xa + xb) / 2, slabY - (start + end) / 2 * sy - 22, t.water, 'text-anchor="middle" fill="#111"')}
      ${svgText(xa, slabY + 36, `${t.drain} · ${fmt(start)} ${t.cm}`, `fill="${ORANGE}"`)}
      ${svgText(xb, slabY + 36, `${fmt(end)} ${t.cm}`, 'text-anchor="end"')}
      ${svgText((xa + xb) / 2, slabY + 36, `${fmt(dist, 2)} ${t.m} · ${fmt(slope)}%`, `text-anchor="middle" fill="${MUTED}"`)}
    </svg>`);
  }
  update('end');
}

// ---------- 4. Beam depth (rule of thumb): concrete span/10, steel span/20 ----------
// Common European steel I-beams (IPE), height in mm, to suggest the nearest one.
const IPE = [80, 100, 120, 140, 160, 180, 200, 220, 240, 270, 300, 330, 360, 400, 450, 500, 550, 600];
const RATIO = { concrete: 10, steel: 20 };

function beamCalc(el) {
  const t = T();
  let material = 'concrete';
  // A material switch above the number fields.
  const box = document.createElement('div');
  el.append(box);
  const f = form(box, [
    { id: 'span', label: t.span, unit: t.m, value: 6 },
    { id: 'ratio', label: t.ratioIn, unit: '', value: RATIO.concrete, min: 1 },
  ], () => update());
  const sw = document.createElement('div');
  sw.className = 'calc-switch';
  sw.setAttribute('role', 'radiogroup');
  sw.setAttribute('aria-label', t.material);
  sw.innerHTML = ['concrete', 'steel'].map(m =>
    `<button type="button" role="radio" data-m="${m}" aria-checked="${m === material}">${t[m]}</button>`).join('');
  el.prepend(sw);
  sw.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    material = b.dataset.m;
    sw.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', x === b));
    f.set('ratio', RATIO[material], 0); // switching material resets the rule of thumb
    update();
  });

  function update() {
    const L = f.get('span'), n = f.get('ratio');
    const h = L / n * 100;                       // depth in cm
    const rows = [[t.depth, `${fmt(h, 0)} ${t.cm}`]];
    let w, label;
    if (material === 'concrete') {
      // Width about half the depth, rounded up to 5 cm, at least 20 cm.
      w = Math.max(20, Math.ceil(h / 2 / 5) * 5);
      rows.push([t.width, `${w} ${t.cm}`]);
      label = `${fmt(Math.ceil(h / 5) * 5, 0)} × ${w} ${t.cm}`;
    } else {
      const ipe = IPE.find(x => x >= h * 10) ?? IPE[IPE.length - 1];
      w = ipe / 20; // IPE flanges are about half as wide as tall (in cm here)
      rows.push([t.profile, `IPE ${ipe}`]);
      label = `IPE ${ipe}`;
    }
    f.out(rows);
    const long = material === 'concrete' ? L > 10 : L > 16;
    f.note(long ? `${t.beamLong} ${t.beamNote}` : t.beamNote, long ? 'warn' : 'ok');

    // Drawing: side view on two supports, depth to scale with the span,
    // and the cross-section beside it.
    const W = 460, H = 190, pad = 30, secW = 90;
    const sx = (W - pad * 2 - secW - 20) / L;     // px per metre
    const hd = Math.max(3, (h / 100) * sx);        // depth in px, same scale
    const x0 = pad, x1 = pad + L * sx, y0 = 70;
    const col = material === 'concrete' ? '#e4e4e4' : '#8a8a8a';
    // Cross-section, drawn larger (its own scale) so the shape reads.
    const cs = Math.min(70 / h, 70 / Math.max(w, 1)) * 1;
    const ch = h * cs, cw = (material === 'concrete' ? w : w) * cs;
    const cx = W - pad - secW / 2, cy = 40;
    const section = material === 'concrete'
      ? `<rect x="${cx - cw / 2}" y="${cy}" width="${cw}" height="${ch}" fill="${col}" stroke="${INK}"/>
         ${[0.25, 0.75].map(k => `<circle cx="${cx - cw / 2 + cw * k}" cy="${cy + ch - 6}" r="3" fill="${INK}"/>`).join('')}`
      : `<path d="M${cx - cw / 2} ${cy} h${cw} v4 h${-(cw / 2 - 2)} v${ch - 8} h${cw / 2 - 2} v4 h${-cw} v-4 h${cw / 2 - 2} v${-(ch - 8)} h${-(cw / 2 - 2)} z" fill="${col}" stroke="${INK}"/>`;
    f.draw(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
      <rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${hd}" fill="${col}" stroke="${INK}"/>
      <path d="M${x0} ${y0 + hd} l-10 18 h20 z M${x1} ${y0 + hd} l-10 18 h20 z" fill="none" stroke="${INK}"/>
      <line x1="${x0}" y1="${y0 - 14}" x2="${x1}" y2="${y0 - 14}" stroke="${MUTED}"/>
      ${svgText((x0 + x1) / 2, y0 - 20, `${fmt(L, 2)} ${t.m}`, 'text-anchor="middle"')}
      ${svgText(x1 + 6, y0 + hd / 2 + 4, `${fmt(h, 0)} ${t.cm}`, `fill="${ORANGE}" font-weight="600"`)}
      ${section}
      ${svgText(cx, cy + ch + 18, label, 'text-anchor="middle"')}
    </svg>`);
  }
  update();
}
