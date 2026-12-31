# How this website works (plain-language guide)

This guide explains the pieces of the site and how they talk to each other,
so you can change things confidently. No programming background assumed.

## 1. The big picture

The site is **static**: just files (HTML, CSS, JavaScript, a 3D model, text).
There is no server program and no database. GitHub Pages simply hands these
files to the visitor's browser, and the browser does all the work.

```
 Visitor's browser
   │  1. downloads explore.html  (the page skeleton)
   │  2. downloads css + js    (the look, and the program)
   │  3. js downloads building.glb       (the 3D model)
   │  4. js downloads content/models.json + taxonomies.json (what each layer is called, how parts are grouped)
   │  5. on click: js downloads content/articles/<name>.md and shows it
```

## 2. The three languages, in one line each

- **HTML** (`explore.html`) — *what* is on the page: a 3D area, a sidebar, an article panel.
- **CSS** (`css/base.css` for every page, `css/explore.css` for the 3D page) — *how it looks*: colours, fonts, the panel sliding in.
- **JavaScript** (`js/*.js`) — *what it does*: loads the model, reacts to the mouse.

## 3. From your 3D file to a clickable part

Your `.glb` file keeps the layer tree from your modelling software:

```
01_MODEL
└─ 01_Building
   ├─ Circulation ── Stairs, Floors, Balcony
   ├─ Envelope ───── Windows, Walls (stone)
   └─ Construction ─ Walls
```

When the model loads, `js/main.js` looks at every surface, walks *up* its tree
of parent layers, and finds a pair of names: a **group** (e.g. `Envelope`) and
the **layer just below it** (e.g. `Windows`). Together they form a key like
`Envelope/Windows`. All surfaces with the same key become one clickable "part".
The group name is only used to find the layer; it does not decide the category.

`content/models.json` lists every model, and for each key says what to call it,
which article to show, and which **systems** and **disciplines** it belongs to
(as many as needed: floor slabs are both Structure and Circulation):

```json
"Circulation/Floors": { "label": "Floor slabs", "article": "floor-slabs",
                        "systems": ["Structure", "Circulation"],
                        "disciplines": ["Structural-engineering", "Building-physics"] }
```

`content/taxonomies.json` holds the lists themselves (System, Discipline…), in
sidebar order, with an optional overview article per term. Add a new list there
and it appears as a new "Browse by" button.

**To add a new part:** add a layer in your model, export the `.glb` again,
replace the file in `model/`, and add one entry under that model in
`models.json` plus a new `.md` article.

**Scales.** Models are sorted into four scales, from far to close: City,
Building, Floor, Detail (`levels` in `models.json`). The rail shows one button
per scale; a scale with more than one model (Building: tower, medium, small
house, public; Detail: facade, stairs, furniture, landscape) opens a menu.
The Scale button (under the view cube; top left on a phone) shows the current
scale and opens a list of all four; it returns to the model you last looked at
in that scale. Changing model fades the view: it moves in when going to a closer
scale, out when going to a farther one.

**Zoom buttons.** +, − and "fit to screen" only move the camera, never change the
model. Step and limits: `ZOOM_STEP` and `ZOOM_RANGE` in `js/main.js`. They hide in
Draw mode, and on a phone while Labels is on.

**To add a new model:** put the `.glb` in `model/` and add an entry under
`models` in `models.json`: ID, `label` / `label_he`, `level` (city, building,
floor or detail), `icon`, optional `note` / `note_he` (the grey line in the
menu), `file` and `layers`. It appears in that scale's menu. Model IDs appear in
links (`#/city-block/...`), so never rename them. Everything except the medium
building is a placeholder made of plain boxes by
`tools/make_placeholder_models.py` (`"placeholder": true`); replace them with
real models when ready.
All models get the same outline edges, drawn automatically where faces meet at a
sharp angle (`EDGE_ANGLE` in `js/model-kit.js`); lines exported with a model are hidden.

## 4. Hover, select, isolate

- **Hover:** every mouse move, the program shoots an invisible ray from the
  camera through the mouse into the scene ("raycasting") and asks which surface
  it hits first. That part turns light blue; with
  Colours on it keeps its colour and the others turn paler.
- **Click:** the program changes the web address to e.g. `#/building/Envelope/Windows`.
- **Sidebar layout:** fixed to the left edge is a narrow column of icons (models,
  "Browse by" lists, show/hide list, reset). Hovering it widens it to show the
  titles. Icons are drawn in `js/icons.js`; each model and list picks one with
  `"icon"` in its settings file. Next to it, as high as the screen, is the parts
  list: each group folds open with its arrow. Controls that move or switch the
  model (view cube, scales, tools) float over it instead.
- **View modes:** hovering a group title in the sidebar (e.g. STRUCTURE) isolates
  every part of that group in the model; clicking it keeps it isolated and opens
  its overview. "Browse by" switches the list between System and Discipline.
- **Addresses:** `#/building` (a model), `#/building/Envelope/Windows` (a part),
  `#/building/disciplines/Fire-safety` (a group). Older short links like
  `#/Envelope/Windows` and `#/Construction` still work.
- **The address drives everything:** when the address changes, the program
  colours that part blue, makes all others almost transparent ("ghost"),
  moves the camera to frame it, and loads the article.
- **Zoom to element:** clicking a part in 3D zooms smoothly to the element
  you clicked (one window, one balcony). Choosing from the sidebar list shows
  the whole layer instead. Only the clicked object (the whole
  polysurface) turns blue (`#2438e0`); the rest of its layer stays white (`COLORS` in `js/model-kit.js`). Closing
  the article zooms back out. You can tune
  how close it gets with `FOCUS_MARGIN` and `MIN_FOCUS_SIZE` in `js/main.js`. Because it is in the
  address, you can copy a link to a specific part and share it, and articles
  can link to each other (`[Windows](#/Envelope/Windows)`).

## 4a. View tools

- **View cube** (top corner of the model area, `js/viewcube.js`): click a face for
  plan or an elevation, an edge or a corner for an axonometric view from that side.
  The camera turns smoothly to the new direction and keeps the current framing.
- **Section** (`js/section.js`): cuts the model like a drawing section. Choose a
  plan cut, front–back or left–right, slide the cut through the model, and flip to
  keep the other half. Cut surfaces are filled with the colour of their
  material and outlined in black; the legend names the materials.
  When you pick a direction, the half nearer to you is removed, so the cut faces you.
  What each layer is made of is its `"material"` in `models.json`; the colours are in
  `content/materials.json`. The fill only works on closed solids: glass outside the
  Detail models is a single sheet, so it gets an outline but no fill. If a solid
  shows stray colour, it has a missing face in the 3D file.
- **X-ray slider:** how visible the rest of the model stays when a part or group
  is isolated. Remembered between visits.
- **Colours:** paints the whole model, by material (`content/materials.json`) or by
  system / discipline; choose in the legend above the bar. The group colours come
  from a colour-blind-friendly palette in `js/main.js` (`PALETTE`); a term can
  set its own with `"color": "#3f7fbf"` in `content/taxonomies.json`.
  While it is on, a picked part keeps its own colour instead of turning blue: the
  rest fades, and its lines take a darker shade of its colour (`paint()` in `js/main.js`).
- **Labels:** every part that can be seen from here gets its name beside the
  model, with a line to a dot on the part (all parts, or the selected group).
  Click a name to open the part. When you zoom in, only the parts in the
  middle of the screen are named, inside the four corner marks (`labelScope` in
  `js/main.js`), and your zoom is kept. On a phone the parts get numbers (always the
  same number for the same part of a model) and the names
  are listed under the model.
- **Take apart** (`js/explode.js`): a slider that pulls the layers of a detail away
  from each other. Which way and how far each layer goes is written in
  `content/explode.json`, one line per layer; a line can also pick objects by the
  name they have in Rhino ("Roof insulation"), so one layer can go two ways. If you
  rename such an object in Rhino, change the name there too. Models that are not in
  that file have no Take apart button.
- **Layer switches:** the eye next to a part or a group in the parts list takes it
  out of the model, so you can see what is behind it. "Show all layers" under the
  list brings everything back. Opening a hidden part from a link shows it again.
- **Links in articles that point at the model** (e.g. `[load-bearing walls](#/Construction/Walls)`)
  get a small ● and a dashed underline; hovering one highlights that part.
- **Welcome card** on the first visit, reopened by the BA logo. `/` jumps to search.
- **Previous / next part** at the end of each article walks through the model in
  the order of the parts list.
- **On a phone** the tools are a bar fixed along the bottom. Its first button,
  Parts, opens the menu with the models and the parts list; a swipe from the left
  edge does the same (`js/drawers.js`).
- **On a phone** the article is a sheet over the lower half of the screen, so the
  part stays in view. Drag its grip up to read on the whole screen, or down to put
  it away (`js/drawers.js`).
- While an article is open the parts list folds away so the model has room;
  the list button in the rail brings it back. The model is centred in the space
  left free between the panels.
- Visitors whose system asks for reduced motion get instant camera moves.

## 4b. Hebrew and other languages

The globe button in the rail switches between English and Hebrew (the choice is
remembered; the page reloads). In Hebrew all text reads right-to-left, but the
panels stay where they are in English (rail and list on the left, article on
the right). To mirror the whole layout as well, set `MIRROR_LAYOUT = true` in
`js/i18n.js`.

- **Interface text:** `js/i18n.js`, one list per language (`en`, `he`).
- **Names of models, parts and groups:** `label_he` next to `label` in
  `content/models.json` and `content/taxonomies.json`.
- **Articles:** a Hebrew copy with the same file name in `content/articles/he/`.
  If it is missing, the English article is shown with a short note.

Adding another language means a new list in `i18n.js`, `label_<code>` fields and
a `content/articles/<code>/` folder.

## 4c. Search

The search box (`js/search.js`) downloads every article once when the page
opens and searches its title, tags and text. Every word you type must appear;
title matches come first, then tags (e.g. "SI 2378"), then body text. Hovering
a result highlights that part in the model; Enter or a click opens it. New
articles are searchable automatically once they are listed in `models.json`.

## 4d. Start page and courses

The site has three pages:

- **`index.html`** — the start page with two buttons, **Courses** and **Explore**
  (`js/landing.js`). An old link such as `index.html#/building/Envelope/Windows`
  is forwarded to `explore.html` with the same address, so shared links keep working.
- **`explore.html`** — the 3D models and articles described above. The **Home**
  button in the rail goes back to the start page, and **Courses** opens the course list.
  When Explore is opened from a unit's "See it in the 3D model" button, the address
  carries `?from=<course>/<unit>` and a **Back to unit** button shows over the model.
  The welcome card is skipped when a link already points at a part or an article.
- **`courses.html`** — the courses (`js/courses.js`), drawn from `content/courses.json`:
  - `courses.html` lists every course with its length and number of units. For an
    open course the length is the total of its units' `minutes`, so it always matches
    them; the course's own `hours` is only used for coming-soon courses. A course
    with `"status": "coming-soon"` is shown with a lock and cannot be opened; a link
    straight to it shows a "Coming soon" page.
  - `courses.html#/<course>` shows the course: its units, a progress bar and a
    Start / Continue button.
  - `courses.html#/<course>/<unit>` shows one unit: the unit's article (the same
    Markdown file as in Explore, with calculators), a "See it in the 3D model" button
    (`"model"`: the address after `#` in explore.html), and the check questions.
    A draft article (`status: draft`) shows the same "Draft" line as in Explore.

**Questions.** A multiple-choice question has `options` and `answer` (the number of
the right option, counting from 0). A number question has no `options`; give
`answer` as a number, a `tolerance` and a `unit`. Every question has a short
`explain` shown once it is answered correctly. Hebrew goes in `q_he`,
`options_he`, `explain_he`, as with `label_he` elsewhere.

**Progress.** A unit is complete when all its questions are answered correctly
(a unit without questions gets a "Mark as complete" button). Progress is kept in
the visitor's browser (`localStorage`, key `courseProgress`); there are no
accounts yet, so it does not move between devices. "Reset my progress" clears it
for one course.

**To add a course:** copy an existing course block in `content/courses.json`, give
it a new ID (used in links, so never rename it later), and list its units. To
announce a course before it is written, add it with `"status": "coming-soon"`,
`hours` and `units_planned`.

## 5. The camera ("isometric")

The view uses an **orthographic camera**: parallel projection, no vanishing
points, like an axonometric drawing. The start direction is set by `ISO_DIR`
in `js/model-kit.js`. The model is centred in whatever part of the screen the
article panel does not cover.

## 6. Writing an article

Each article is a Markdown file. The top block is settings, the rest is text:

```markdown
---
title: Windows
category: Envelope
tags: SI 5281, SI 1045, LEED      ← shown as small black pills
status: draft                     ← shows the "Draft" warning; delete when reviewed
---
**Windows** are openings in the building envelope…

![Alt text for screen readers](../images/window-section.svg "Caption shown under the image")

## A section heading

A [link to another part](#/Envelope/Walls).
```

Markdown cheat-sheet: `**bold**`, `*italic*`, `## Heading`, `- bullet`,
`| table | row |`, `> highlighted note`.

## 7. Changing the look

- The site is black and white, like an architectural drawing; the only colours
  are the blue of a selection (`--select` in `css/base.css`, `selected` in `COLORS`) and the materials in a section cut or with the
  Colours button (`content/materials.json`). Model and highlights: the `COLORS` block at
  the top of `js/model-kit.js`. "By system" uses the solid colours in
  `PALETTE` in `js/main.js`.
- Frames, corners and shadows: `--line` (cards), `--edge` (buttons and fields),
  `--radius`, `--radius-s` and `--shadow` at the top of `css/base.css`. Panels over
  the model have no frame, only a shadow, so the model stays the darkest thing on screen.
- The grey behind the 3D models: `--view-bg` at the top of `css/base.css`.
- How fast buttons move: `--quick`, `--smooth` and `--ease` in the same place.
- Thick contour around the model: `js/ink.js`; its widths, for
  phones and larger screens, are in `inkWidths` there. Thin lines on sharp edges: `EDGE_ANGLE` in `js/model-kit.js`.
- Labels beside the model with leader lines: section 11 of `js/main.js`.
- Fonts: Assistant (text) and Heebo (titles, labels), both for English and
  Hebrew, stored in `fonts/` and loaded by `css/fonts.css`.
- How see-through the other parts become: `GHOST_OPACITY` in `js/main.js`.
- Page colours and fonts: the `:root` block at the top of `css/base.css`; panel width: `css/explore.css`.

## 8. Publishing

The repository is connected to **GitHub Pages**. Every change merged into the
`main` branch is published automatically, usually within a minute.

## 9. Libraries used

- [three.js](https://threejs.org) — 3D engine (MIT licence)
- [marked](https://marked.js.org) — Markdown to HTML (MIT licence)

Both are copied into `js/vendor/` so the site has no install step.
