# STL to Desmos

Turn any STL file into a text file of `triangle(...)` lines for the **Desmos 3D Calculator**.
Choose how many vertices to keep, simplify the mesh if you want, and download the result.

It is a static website with no build step and no dependencies, so it deploys to Vercel as it is.
Everything runs in your browser. Nothing is uploaded anywhere.

> **Authorship:** requested by **megamann81**. **Claude** (an AI model made by Anthropic) wrote all of the code.
> See [Authorship and license](#authorship-and-license).

---

## Use it

1. Open the site (or `index.html`, see [Run it locally](#run-it-locally)).
2. Drop an STL file on the page. Binary and ASCII STL both work.
3. Adjust the settings. The preview updates as you go and shows the axes the way Desmos will draw them.
4. Click **Download .txt**, or **Download .zip** for the importer's folder layout.
5. Import the result into Desmos, see [Importing into Desmos](#importing-into-desmos).

### Settings

| Setting | What it does |
|---|---|
| **Simplify mesh** | Reduces the mesh with quadric error edge collapse. Off keeps every triangle in the file. |
| **Vertices to keep** | The target number of vertices. The slider is logarithmic so small values are easy to reach. The triangle count is shown beside it (a closed mesh has about twice as many triangles as vertices). |
| **Size** | Scales the model so its longest side is this many Desmos units. `0` keeps the file's own size. |
| **Up axis** | Desmos 3D is Z up. Choose *Y up* for models that lie on their side; it applies `(x, y, z) → (x, −z, y)`, a rotation, not a mirror. |
| **Center on origin** | Moves the middle of the bounding box to `(0, 0, 0)`. |
| **Decimals** | Digits kept after the decimal point (default 3). Triangles that collapse to a point or line at that precision are left out, and the page tells you how many. |
| **Triangles per file** | Used for the `.zip`: how many triangles go in each file (default 500). |

Desmos 3D struggles with very large meshes. A few thousand triangles is a sensible ceiling, and the page warns above 6,000.

### Output

One triangle per line:

```
triangle((x1,y1,z1),(x2,y2,z2),(x3,y3,z3))
```

Numbers are always plain decimals (never `1e-5`, which Desmos would read as Euler's number).
The `.zip` contains `triangle_folders/Folder_01/triangles_01.txt`, `Folder_02/…` and so on, which is the layout
the Python importer looks for.

---

## Deploy to Vercel

1. Push this repository to GitHub.
2. In Vercel choose **Add New → Project** and import the repository.
3. Leave the framework preset as **Other**. There is no build command and no output directory to set.
4. Deploy.

GitHub Pages, Netlify or any static host work the same way, since the site is just the files in this repository.

## Run it locally

```
python3 -m http.server 8000      # then open http://localhost:8000
```

Opening `index.html` directly also works. Browsers may block web workers from `file://` pages, in which case the page
simplifies on the main thread instead (the tab freezes for a moment on big meshes). The *Copy the loader script* button
needs a server, because it fetches `tools/desmos_3d_triangle_loader.js`.

---

## Importing into Desmos

Two options. Both read the `.txt` files this site makes.

### A. Console loader (recommended)

`tools/desmos_3d_triangle_loader.js` builds every expression in Desmos's own format and hands them over in a single
`setState` call. Pasting thousands of lines into the expression list by hand tends not to turn them into triangles.

1. Open <https://www.desmos.com/3d> and press **F12** for the console.
2. Paste the whole script and press Enter (the site's *How to import* section has a button that copies it).
   Chrome may ask you to type `allow pasting` first.
3. Click the blue **Load triangle files** button at the top of the page and pick one or more `.txt` files.
4. `Ctrl+Z` removes the whole import in one step.

Options sit at the top of the script: `COLOR`, `COLLAPSE_FOLDERS`, `SINGLE_FOLDER` (one folder per file or one for everything) and `Z_UP`.
Leave `Z_UP` off when you already chose the up axis on the site.

### B. Python importer (Selenium)

`tools/import_to_desmos.py` is the original DesmosMassImporter, extended to take a path:

```
pip install -r tools/requirements.txt
python tools/import_to_desmos.py path/to/triangle_folders
python tools/import_to_desmos.py my_model_desmos.txt --yes
```

It opens Chrome, creates one Desmos folder per batch and pastes the lines in. With no path it looks for
`triangle_folders/` next to the script. It needs Chrome and, on Windows, uses the clipboard.

---

## How the simplification works

1. Identical vertices are welded, so the mesh is indexed and the vertex count means something (STL files store every corner of every triangle separately).
2. Each vertex gets a quadric, the sum of the squared distances to the planes of its triangles. Collapsing an edge costs the error of the merged quadric at the best position for the new vertex.
3. The cheapest edge is collapsed again and again until the target is reached.
4. A collapse is refused when it would flip a triangle, pinch the surface or leave a vertex with fewer than three neighbours. Open boundaries are held in place with extra penalty planes, so holes in a sheet do not close up.

It runs in a web worker, so the page stays responsive. Tested sizes: about 200,000 triangles down to 2,000 vertices in roughly 2 seconds on the test machine.

## Tests

```
node tests/test.js
```

Covers STL parsing, simplification (a closed sphere stays closed with the right Euler characteristic and no flipped faces,
an open sheet keeps its outline), number formatting, the Y-up rotation and the `.zip` writer.
Node 18 or later; the zip test also calls `python3`.

## Limits and notes

- **Not yet confirmed in a live Desmos session.** The loader was tested against a mock of the calculator object and the page in headless Chromium, not against desmos.com itself. If Desmos changes its internal state format the loader may need a tweak; check the console messages first.
- Geometry only: no colours or textures. All triangles share one colour.
- The converter has no 3D `polygon`, because Desmos 3D has none. Everything is `triangle(...)`.
- Models you convert keep whatever licence or terms they came with.
- This is an unofficial helper, not made by or affiliated with Desmos.

## Layout

```
index.html                 the page
src/stl.js                 STL parser and vertex welding
src/simplify.js            quadric edge collapse
src/export.js              orientation, scaling, text output, zip writer
src/viewer.js              canvas preview
src/worker.js              runs simplify.js off the main thread
src/app.js, style.css      interface
tools/                     console loader and Python importer
tests/test.js              engine tests
```

## Authorship and license

**Requested by megamann81; all code written by Claude**, an AI model made by Anthropic.

**License: MIT.** You may use, copy, modify, publish and distribute this software, including commercially, provided the
copyright notice and licence text in [`LICENSE`](LICENSE) stay with it. It comes with no warranty.
`tools/import_to_desmos.py` started from the DesmosMassImporter project and keeps the same licence.
Whether AI-written code can be copyrighted, and by whom, is unsettled in many places. This is not legal advice.
