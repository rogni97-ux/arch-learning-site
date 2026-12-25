# Building Anatomy — interactive learning site

A website for architecture lecturers and their students. The main way in is
the **lesson studio**: a lecturer uploads their own 3D model, attaches
articles, notes, links, files and check questions to its layers, and shares
the result with students as one lesson file. The site's own Courses and
Explore (sample buildings with Wikipedia-style articles) are still there, as
second options on the start page.

- **Live site:** see the link in the pull request / GitHub Pages settings.
- **New here?** Start with [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).
- **Lesson studio:** [docs/LESSON-STUDIO.md](docs/LESSON-STUDIO.md).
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
index.html              the start page: lesson studio first, Courses and Explore second
studio.html             the lesson studio for lecturers (js/studio.js)
lesson.html             a lesson as students see it (js/lesson.js)
js/model-view.js        3D viewer for any uploaded model; finds its layers
js/lesson-store.js      saves lessons in the browser, exports / imports lesson files
js/i18n-studio.js       English and Hebrew text of the start page, studio and lesson page
content/library.json    the site's articles a lecturer can attach to a layer
explore.html            the 3D viewer and articles (old index.html#/... links redirect here)
courses.html            course list, course overview and units (js/courses.js)
content/courses.json    the courses, their units and check questions
css/base.css            colours, fonts, buttons and their movement, top bar, articles (every page)
css/explore.css         the 3D explorer; css/courses.css: text pages; css/studio.css: studio and lesson page
js/page.js              the top bar and language of every page; SITE is the site menu
js/ui.js                small helpers every page uses
js/model-kit.js         shared by both 3D viewers: colours, reading files, merging layers, finding what is clicked
js/ink.js               the thick outlines
js/main.js              the 3D viewer (load model, hover, click, isolate)
js/articles.js          loads and shows Markdown articles (all pages)
js/icons.js             the small line icons in the sidebar
js/viewcube.js          the camera cube in the corner
js/section.js           the section cut tool
js/i18n.js              interface text in English and Hebrew
js/vendor/              third-party libraries (three.js, marked: MIT; DOMPurify: Apache-2.0 / MPL-2.0)
model/*.glb             the 3D models (medium building + placeholders for the other scales)
content/models.json     every model, its layers, their articles, systems and disciplines
content/taxonomies.json the "Browse by" lists: systems, disciplines
tools/                  script that makes the placeholder models
content/articles/*.md   the article texts
content/articles/he/    Hebrew translations (same file names)
content/images/*.svg    diagrams used in the articles (drawn for this site)
docs/                   guides: how it works, system map
```
