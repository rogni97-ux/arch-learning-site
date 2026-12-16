# The lesson studio (plain-language guide)

The lesson studio lets a lecturer teach with **their own** 3D model instead of
ours. Three pages work together:

| Page | Who | What it does |
|---|---|---|
| `index.html` | everyone | Start page. Lesson studio and "Open a lesson" first; Courses and Explore second. |
| `studio.html` | lecturers | Upload a model, attach content to its layers, export the lesson. |
| `lesson.html` | students | Open a lesson file and study it part by part. |

## 1. From a model file to clickable layers

The lecturer drops a `.glb` file (glTF binary). Rhino, Revit, SketchUp,
ArchiCAD and Blender can all export one. `js/model-view.js` reads it:

- Every **group that directly holds surfaces is a layer**. In a Rhino export
  that is a Rhino layer; in Revit, a category; in SketchUp, a tag; in Blender,
  a collection.
- A group with only one group inside (`Windows > Geometry`) counts as one layer,
  named after the outer group.
- The groups above a layer give it its heading in the list (`Circulation`).
  Wrapper groups that every layer shares (`01_MODEL / 01_Building`) are skipped.
- Each layer is merged into one mesh plus one outline, so even big CAD exports
  stay fast.

So the advice for lecturers is simply: **keep your layers when exporting.**

Compressed models work too: Draco and Meshopt geometry and KTX2 textures. The
decoders are stored with the site in `js/vendor/addons/libs/`. A `.gltf` that
keeps its geometry in a separate `.bin` file cannot be read from one upload;
the studio then explains how to export a single `.glb` instead, and offers to
remove the broken lesson.

## 2. What a lecturer can attach to a layer

| Type | Notes |
|---|---|
| Article | One of the site's articles, listed in `content/library.json`. When a model is first opened, layers whose names match an article (Stairs, Windows, Slabs…) get it attached automatically; the lecturer can change or remove it. |
| Note | The lecturer's own text, in Markdown. |
| Link | Any `https://` page or video. |
| File | A PDF, image, slide deck… up to 25 MB. Pictures and PDFs open in the page; other files are downloaded. |
| Question | Multiple choice, one right answer, optional explanation. |

A layer can also be renamed for students, or hidden from them.

## 3. Where lessons are kept (no server, no accounts)

- In the studio, lessons are saved **in the lecturer's browser** (IndexedDB).
  They stay there until the browser data is cleared, so the studio reminds
  lecturers to export.
- **Export** writes one `.balesson` file: the model and all content together
  (plain JSON inside, files as base64). Import reads it back, on any computer.
- Students open the file on `lesson.html`. Nothing is uploaded; their progress
  (parts opened, questions answered right) is saved in their browser.
- If the lesson file is online at a public `https` address that other sites
  may read (for example on GitHub Pages), `lesson.html?src=<address>` opens it
  directly. The studio builds that link.

Lesson files can come from anywhere, so everything a lecturer typed is cleaned
before it is shown (DOMPurify), links must be `http(s)`, and only pictures and
PDFs are opened inside the page.

A real "share by link" (lessons stored online, lecturer sign-in) would need a
hosted backend such as Supabase or Firebase. The lesson format was kept simple
so lessons made now can be moved there later.

## 4. Adding to the article library

Add an entry to `content/library.json`: `slug` (the Markdown file name),
`title`, `title_he`, a `topic` and `match` words that make the studio suggest it.
