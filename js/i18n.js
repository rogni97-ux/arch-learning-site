// =============================================================
//  i18n.js — the interface in English and Hebrew
//  Every piece of interface text has a key; t('key') returns it in the
//  current language. Names of models, parts and groups come from
//  "label_he" in content/models.json and content/taxonomies.json, and
//  Hebrew articles live in content/articles/he/ (same file names).
//  To add a language: add a block below and a folder content/articles/<code>/.
// =============================================================

// View cube face names: English in every language, as on CAD/BIM tools.
const TEXT_CUBE_EN = { top: 'TOP', bottom: 'BOTTOM', front: 'FRONT', back: 'BACK', right: 'RIGHT', left: 'LEFT' };

const TEXT = {
  en: {
    title: 'Building Anatomy · Interactive learning',
    brand: 'Building Anatomy',
    about: 'About this site · how to use it',
    model: 'Scale',
    browseBy: 'Browse by',
    partsList: 'Parts list',
    partsListTip: 'Show or hide the parts list',
    reset: 'Reset view',
    language: 'עברית',
    languageTip: 'החלפה לעברית',
    hint: 'Drag to orbit · scroll to zoom · click a part',
    groupedBy: by => `Grouped by ${by} · hover a group to isolate it`,
    search: 'Search parts, articles…  ( / )',
    noResults: 'No results',
    placeholder: 'placeholder',
    calculators: 'Calculators',
    calculatorsTip: 'Ramp, stair, roof-drainage and beam calculators',
    articleWhere: 'Article',
    openMenu: 'Menu (drag to move)',
    openArticle: 'Article (drag to move)',
    zoomIn: n => `Zoom in to ${n}`,
    zoomOut: n => `Zoom out to ${n}`,
    scaleLadder: 'Scale',
    chooseModel: n => `Choose a ${n.toLowerCase()} model`,
    notGrouped: 'Not grouped yet',
    showHide: name => `Show or hide ${name}`,
    close: 'Close article',
    loading: name => `Loading ${name}…`,
    loadError: 'Could not load the 3D model: ',
    startError: 'Could not start: ',
    groupIntro: name => `Parts of the model that belong to **${name}**.`,
    inThisModel: name => `In this model: ${name}`,
    noParts: 'No parts of this model belong here yet.',
    notWritten: '*This article has not been written yet.*',
    notTranslated: '',
    draft: 'Draft — content not yet reviewed',
    xray: 'X-ray',
    xrayTip: 'How visible the rest of the model stays when something is isolated',
    colourBy: by => `Colour by ${by}`,
    colourTip: 'Colour every part by its group',
    labels: 'Labels',
    labelsTip: 'Show names on the model',
    section: 'Section',
    sectionTip: 'Cut through the model like a drawing section',
    doodle: 'Draw',
    doodleTip: 'Draw over the model and save a picture (for lectures)',
    undo: 'Undo',
    clear: 'Clear',
    saveImage: 'Save image',
    done: 'Done',
    yellow: 'Yellow',
    red: 'Red',
    blue: 'Blue',
    cutPlan: 'Plan cut',
    cutFront: 'Front–back',
    cutSide: 'Left–right',
    cutFlip: 'Flip',
    cutFlipTip: 'Keep the other side',
    cutPosition: 'Cut position',
    cube: TEXT_CUBE_EN,
    cubeTip: 'Click a face, edge or corner to turn the view',
    welcomeTitle: 'Explore the building',
    welcomeText: 'Learn how a building works by taking it apart: every part links to a short article.',
    tipRotate: 'Drag to rotate the model',
    tipZoom: 'Scroll or pinch to zoom',
    tipClick: 'Click any part to read about it',
    tipGroup: 'Hover a group in the list to isolate it',
    tipCube: 'Use the cube in the corner for plans and elevations',
    welcomeOk: 'Start exploring',
  },
  he: {
    title: 'אנטומיה של בניין · לימוד אינטראקטיבי',
    brand: 'אנטומיה של בניין',
    about: 'על האתר · איך משתמשים',
    model: 'קנה מידה',
    browseBy: 'מיון לפי',
    partsList: 'רשימת חלקים',
    partsListTip: 'הצגה או הסתרה של רשימת החלקים',
    reset: 'איפוס תצוגה',
    language: 'English',
    languageTip: 'Switch to English',
    hint: 'גררו לסיבוב · גלגלת לזום · לחצו על חלק',
    groupedBy: by => `ממוין לפי ${by} · רחפו מעל קבוצה כדי לבודד אותה`,
    search: 'חיפוש חלקים, ערכים…  ( / )',
    noResults: 'אין תוצאות',
    placeholder: 'מודל זמני',
    calculators: 'מחשבונים',
    calculatorsTip: 'מחשבוני רמפה, מדרגות, שיפועי ניקוז וקורות',
    articleWhere: 'ערך',
    openMenu: 'תפריט (אפשר לגרור)',
    openArticle: 'ערך (אפשר לגרור)',
    zoomIn: n => `התקרבות: ${n}`,
    zoomOut: n => `התרחקות: ${n}`,
    scaleLadder: 'קנה מידה',
    chooseModel: n => `בחירת מודל: ${n}`,
    notGrouped: 'עדיין ללא קבוצה',
    showHide: name => `הצגה או הסתרה של ${name}`,
    close: 'סגירת הערך',
    loading: name => `טוען ${name}…`,
    loadError: 'לא ניתן לטעון את המודל התלת־ממדי: ',
    startError: 'לא ניתן להפעיל: ',
    groupIntro: name => `חלקי המודל השייכים ל**${name}**.`,
    inThisModel: name => `במודל הזה: ${name}`,
    noParts: 'עדיין אין חלקים במודל הזה השייכים לכאן.',
    notWritten: '*הערך הזה עדיין לא נכתב.*',
    notTranslated: '*הערך הזה עדיין לא תורגם לעברית; מוצג המקור באנגלית.*',
    draft: 'טיוטה — התוכן טרם נבדק',
    xray: 'שקיפות',
    xrayTip: 'עד כמה שאר המודל נשאר גלוי כשמבודדים חלק',
    colourBy: by => `צביעה לפי ${by}`,
    colourTip: 'צביעת כל חלק לפי הקבוצה שלו',
    labels: 'תוויות',
    labelsTip: 'הצגת שמות על המודל',
    section: 'חתך',
    sectionTip: 'חיתוך המודל כמו חתך בשרטוט',
    doodle: 'ציור',
    doodleTip: 'ציור על המודל ושמירת תמונה (להרצאות)',
    undo: 'ביטול',
    clear: 'ניקוי',
    saveImage: 'שמירת תמונה',
    done: 'סיום',
    yellow: 'צהוב',
    red: 'אדום',
    blue: 'כחול',
    cutPlan: 'חתך אופקי',
    cutFront: 'חזית–עורף',
    cutSide: 'ימין–שמאל',
    cutFlip: 'היפוך',
    cutFlipTip: 'הצגת הצד השני',
    cutPosition: 'מיקום החתך',
    cube: TEXT_CUBE_EN, // the view cube keeps its English face names (TOP, FRONT…) in every language
    cubeTip: 'לחצו על פאה, מקצוע או פינה כדי לסובב את התצוגה',
    welcomeTitle: 'גלו את הבניין',
    welcomeText: 'למדו איך בניין עובד על ידי פירוקו לחלקים: כל חלק מוביל לערך קצר.',
    tipRotate: 'גררו כדי לסובב את המודל',
    tipZoom: 'גלגלת או צביטה לזום',
    tipClick: 'לחצו על כל חלק כדי לקרוא עליו',
    tipGroup: 'רחפו מעל קבוצה ברשימה כדי לבודד אותה',
    tipCube: 'הקובייה בפינה מציגה תכניות וחזיתות',
    welcomeOk: 'בואו נתחיל',
  },
};

export const LANGS = Object.keys(TEXT);
const stored = (() => { try { return localStorage.getItem('lang'); } catch { return null; } })();
// Language: remembered choice, else the browser's language, else English.
export const lang = TEXT[stored] ? stored : (navigator.language || '').startsWith('he') ? 'he' : 'en';
// Hebrew text always reads right-to-left. MIRROR_LAYOUT decides whether the
// whole page is mirrored too (menus on the right, article on the left).
// Off: the panels stay where they are in English and only the text turns.
const MIRROR_LAYOUT = false;
export const rtl = lang === 'he' && MIRROR_LAYOUT;

export function t(key, ...args) {
  const v = TEXT[lang][key] ?? TEXT.en[key] ?? key;
  return typeof v === 'function' ? v(...args) : v;
}

// The name of a model, part or group in the current language.
export const L = obj => (obj && obj[`label_${lang}`]) || obj?.label || '';

// Switch language: remember it and reload the page (the address is kept).
export function switchLanguage() {
  try { localStorage.setItem('lang', lang === 'he' ? 'en' : 'he'); } catch {}
  location.reload();
}

// Fill in the fixed texts of index.html (elements with data-i18n="key",
// data-i18n-title="key", data-i18n-placeholder="key", data-i18n-aria="key").
export function translatePage() {
  document.documentElement.lang = lang;
  document.documentElement.dir = rtl ? 'rtl' : 'ltr';
  document.title = t('title');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const el of document.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
}
