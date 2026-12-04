# How this website works (plain-language guide)

This guide explains the pieces of the site and how they talk to each other,
so you can change things confidently. No programming background assumed.

## 1. The big picture

The site is **static**: just files (HTML, CSS, JavaScript, a 3D model, text).
There is no server program and no database. GitHub Pages simply hands these
files to the visitor's browser, and the browser does all the work.

```
 Visitor's browser
   │  1. downloads index.html  (the page skeleton)
   │  2. downloads css + js    (the look, and the program)
   │  3. js downloads building.glb       (the 3D model)
   │  4. js downloads content/layers.json (what each layer is called)
   │  5. on click: js downloads content/articles/<name>.md and shows it
```

## 2. The three languages, in one line each

- **HTML** (`index.html`) — *what* is on the page: a 3D area, a sidebar, an article panel.
- **CSS** (`css/style.css`) — *how it looks*: colours, fonts, the panel sliding in.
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
of parent layers, and finds two names: the **category** (e.g. `Envelope`) and
the **layer just below it** (e.g. `Windows`). Together they form a key like
`Envelope/Windows`. All surfaces with the same key become one clickable "part".

`content/layers.json` then says, for each key, what to call it and which
article to show:

```json
"Envelope/Windows": { "label": "Windows", "article": "windows" }
```

**To add a new part:** add a layer in your model (under one of the category
layers), export the `.glb` again, replace `model/building.glb`, and add one
line to `layers.json` plus a new `.md` article.

## 4. Hover, select, isolate

- **Hover:** every mouse move, the program shoots an invisible ray from the
  camera through the mouse into the scene ("raycasting") and asks which surface
  it hits first. That part glows orange.
- **Click:** the program changes the web address to e.g. `#/Envelope/Windows`.
- **The address drives everything:** when the address changes, the program
  colours that part orange, makes all others almost transparent ("ghost"),
  moves the camera to frame it, and loads the article.
- **Zoom to element:** clicking a part in 3D zooms smoothly to the element
  you clicked (one window, one balcony). Choosing from the sidebar list shows
  the whole layer instead. The clicked element stays bright orange and the
  rest of its layer turns dark orange (`selectedDim` in `COLORS`). Closing
  the article zooms back out. You can tune
  how close it gets with `FOCUS_MARGIN` and `MIN_FOCUS_SIZE` in `js/main.js`. Because it is in the
  address, you can copy a link to a specific part and share it, and articles
  can link to each other (`[Windows](#/Envelope/Windows)`).

## 4b. Search

The search box (`js/search.js`) downloads every article once when the page
opens and searches its title, tags and text. Every word you type must appear;
title matches come first, then tags (e.g. "SI 2378"), then body text. Hovering
a result highlights that part in the model; Enter or a click opens it. New
articles are searchable automatically once they are listed in `layers.json`.

## 5. The camera ("isometric")

The view uses an **orthographic camera**: parallel projection, no vanishing
points, like an axonometric drawing. The start direction is set by `ISO_DIR`
in `js/main.js`. The model is centred in whatever part of the screen the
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

- Model and highlight colours: the `COLORS` block at the top of `js/main.js`
  (colours are written as `0xRRGGBB`, e.g. orange `0xff7a00`).
- How see-through the other parts become: `GHOST_OPACITY` in the same file.
- Page colours, fonts, panel width: the `:root` block at the top of `css/style.css`.

## 8. Publishing

The repository is connected to **GitHub Pages**. Every change merged into the
`main` branch is published automatically, usually within a minute.

## 9. Libraries used

- [three.js](https://threejs.org) — 3D engine (MIT licence)
- [marked](https://marked.js.org) — Markdown to HTML (MIT licence)

Both are copied into `js/vendor/` so the site has no install step.
