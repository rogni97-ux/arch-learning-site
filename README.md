# Building Anatomy — interactive learning site

A small website for architecture students: orbit a 3D building, click a part
(stairs, walls, windows…), and read a short Wikipedia-style article about it.

- **Live site:** see the link in the pull request / GitHub Pages settings.
- **New here?** Start with [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).
- **Map of categories and pages:** [docs/SYSTEM-MAP.md](docs/SYSTEM-MAP.md).

## Editing text (no code needed)

Articles live in [`content/articles/`](content/articles) as Markdown files.
Open one on GitHub, click the pencil icon, edit, and "Commit changes".

Courses live in [`content/courses.json`](content/courses.json): each course
lists its hours and units, and each unit points to an article and has a few
check questions. The note at the top of the file explains every field.
The site updates by itself about a minute later.

## Running it on your own computer

Browsers block 3D files opened straight from disk, so you need a tiny local server.
In a terminal, inside this folder:

```
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Folder layout

```
index.html              the start page: two buttons, Courses and Explore
explore.html            the 3D viewer and articles (old index.html#/... links redirect here)
courses.html            course list, course overview and units (js/courses.js)
content/courses.json    the courses, their units and check questions
css/style.css           colours, fonts, layout
js/main.js              the 3D viewer (load model, hover, click, isolate)
js/articles.js          loads a Markdown article into the side panel
js/icons.js             the small line icons in the sidebar
js/viewcube.js          the camera cube in the corner
js/section.js           the section cut tool
js/i18n.js              interface text in English and Hebrew
js/vendor/              third-party libraries (three.js, marked), MIT licence
model/*.glb             the 3D models (medium building + placeholders for the other scales)
content/models.json     every model, its layers, their articles, systems and disciplines
content/taxonomies.json the "Browse by" lists: systems, disciplines
tools/                  script that makes the placeholder models
content/articles/*.md   the article texts
content/articles/he/    Hebrew translations (same file names)
content/images/*.svg    diagrams used in the articles (drawn for this site)
docs/                   guides: how it works, system map
```
