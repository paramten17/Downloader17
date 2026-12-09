# PaperDesk

A browser-based document toolbox for filling, annotating, signing, converting, and organizing files. All document processing happens locally on the user's device.

## Project status

Batches 1–3 are implemented in `frontend/` using React, TypeScript, and Vite, with locally served PDF rendering and writing libraries. The production build, 32 targeted tests, and independent PDF/ZIP data and rendering checks pass. End-to-end browser acceptance is still pending; the implementation environment blocked local listening sockets and browser startup. Conversions and templates are the next implementation batch.

See [PLAN.md](PLAN.md) for the feature checklist, implementation batches, and completion criteria.

## Run locally

Requires Node.js 22.13 or newer and npm.

```sh
cd frontend
npm ci
npm run dev
```

Open the local URL printed by Vite. The development server serves frontend files; document contents are processed in the browser. Package installation lifecycle scripts are disabled through `frontend/.npmrc`.

```sh
npm test          # Targeted file validation tests
npm run check    # TypeScript checks
npm run build    # Static production build in frontend/dist/
npm run preview  # Preview the production build locally
```

Deploy the contents of `frontend/dist/` to a static host after completing the release checks. A backend or Node.js runtime is not required by the deployed application. Preserve the included content security policy and serve `.mjs` files as JavaScript and `.wasm` files as WebAssembly.

## Available in the foundation

- Tool home page with future tools clearly marked as planned.
- Local PDF selection and drag and drop, with a 50 MB file limit.
- PDF preview, lazy-loaded thumbnails in groups of 20, page navigation, and zoom.
- Download of the original PDF, plus an included two-page sample.
- Loading and cancel controls; messages for empty, unsupported, damaged, oversized, and password-protected files.
- Responsive layouts, accessible control labels, focus states, and reduced-motion styles.

## Fill, sign, and annotate

- Fill supported text fields, checkboxes, radio groups, and dropdowns using controlled application inputs.
- Place text, ISO-format local dates, checkmarks, highlights, freehand drawings, and visible notes.
- Draw a visual signature or upload a PNG/JPEG up to 2 MB.
- Select, move, resize, recolor, edit, and remove additions. Keyboard movement and size controls are available.
- Undo and redo changes, with up to 50 history steps.
- Download an edited PDF through a local export worker, or download the untouched original separately.
- Keep original PDF form fields interactive. Added content is stored in printable PDF appearances, including compositing where it overlaps form widgets.

Changed text currently uses standard Helvetica's Latin character set. Unsupported characters and text that does not fit its box block export rather than being dropped. Signature images may contain other scripts. XFA forms, multi-select lists, and certificate signature fields are not editable; a visual signature does not create a certificate-based digital signature.

New additions remain editable during the current session. Downloaded additions do not reload as editable PaperDesk items; form values remain interactive, and later field edits in another editor can regenerate appearances. Files and edits are held in memory. There is no automatic saving, password entry, offline caching, or backend processing.

## PDF page tools

Open a PDF and choose **Organize pages**, or start from its home-page tool card.

- Select individual pages, all pages, or ranges such as `1, 3-5`.
- Merge additional PDFs at the end or insert them after a chosen page (`0` means the beginning).
- Drag pages to reorder, or use Move earlier/later. Rotate selected pages left/right and delete selected pages while keeping at least one.
- Apply changes to the workspace, preserving current form entries and editable additions. Undo/Redo includes applied page changes. Cancel discards the organizer draft.
- Extract selected pages into a PDF, or split every N pages into a single ZIP download containing separate PDFs. Downloads include current edits on retained pages.
- Original download always returns the initial file. Split/extract downloads do not replace the workspace or mark the entire workspace as saved.

Retained form fields stay interactive. Imported field names are grouped under `Imported 1`, `Imported 2`, etc. to prevent unrelated fields sharing values. Removing a radio option clears its selection if the selected option no longer exists. XFA forms, duplicate logical names, and orphan widgets are rejected when they cannot be reorganized safely.

Page reconstruction preserves page content, boxes, rotations, and form appearances. It does not carry over bookmarks, internal navigation, calculation scripts, tagged-document structure, or document-level metadata. Page changes invalidate existing digital signatures. Deleting pages is not secure redaction.

Current limits are 50 MB per source file, 100 MB of source PDFs per session including undo history, and 2,000 pages per output PDF. Splitting can be cancelled between parts. Discarded imports are released when the draft is cancelled/reset or when they are no longer needed by workspace history.

## Verification and release notes

See [frontend/TESTING.md](frontend/TESTING.md) for completed checks and the remaining browser acceptance steps. The vendored PDF.js version has a published scripting advisory; this workspace excludes PDF scripting and applies a restrictive script policy. A reviewed, patched renderer upgrade remains required before public release. Read [the renderer security review](frontend/vendor/pdfjs/README.md) before changing its integration.

## Local files and repository hygiene

Keep private working PDFs, signature images, and generated exports under `.local/`, `uploads/`, or `exports/`; those folders are ignored. Build output, dependencies, environment files, private key/certificate containers, and browser-test reports are also ignored.

The vendored PDF libraries, their licenses, rendering assets, intentional samples, and npm lockfile must remain eligible for inclusion. Build exclusions are scoped to generated project directories so they do not hide `frontend/vendor/pdfjs/build/`. Ignore rules do not affect files already tracked by Git.

## Planned features

- Fill existing PDF form fields.
- Add text, checkmarks, dates, and drawn or uploaded signatures.
- Highlight and annotate PDFs.
- Merge, split, rotate, reorder, and delete PDF pages.
- Convert images to PDF.
- Extract text from scanned documents using local OCR.
- Compress PDFs where practical.
- Create documents from templates.

Features must work without a document-processing server, including heavier tasks such as OCR. Performance will depend on the user's device and document size.

## Repository structure

```text
PaperDesk/
├── frontend/    # React/TypeScript application, tests, and static build
├── backend/     # Reserved placeholder; not required for the current scope
├── .gitignore
├── PLAN.md      # Phased implementation checklist
└── README.md
```

## Development approach

- Keep document contents on the user's device.
- Process and export files in the browser.
- Use background browser workers for expensive tasks where appropriate.
- Prioritize PDF form filling and basic page tools before advanced features.

The website can be served through static hosting. The backend directory is reserved for possible future requirements; it does not introduce a backend dependency.
