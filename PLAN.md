# PaperDesk implementation plan

## Scope and working rules

Build a browser-only document toolbox. Users select local files, work on them in the browser, and download the results.

- Document contents must stay on the user's device; no processing APIs or document uploads.
- Static hosting may deliver application code, fonts, and OCR assets.
- No backend, account, or database is required. `backend/` remains a placeholder.
- Run expensive work locally, using browser workers where appropriate.
- Review dependencies before installation. Choose the framework and libraries during Batch 1.
- Complete and verify one batch at a time. Adjacent batches can be grouped when requested.
- Feature checkboxes track implemented code. Acceptance checks are tracked separately; a batch is accepted only when its automated and browser checks pass.

## Current progress

| Batch | Implementation status | Verification status |
| --- | --- | --- |
| 1. Foundation | Implemented | Build, validation tests, and native PDF rendering pass; interactive browser acceptance pending |
| 2. Fill, sign, annotate | Implemented | 16 automated tests and independent PDF/data/rendering checks pass; interactive browser acceptance pending |
| 3. PDF page tools | Implemented | Page/form, session, worker-transfer, rendered-PDF and independent PDF/ZIP checks pass; interactive browser acceptance pending |
| 4. Conversion and templates | Next; not started | Pending |
| 5. OCR and compression | Planned | Pending |
| 6. Advanced evaluations | Not started | Browser-only feasibility must be established separately |
| 7. Offline and release | Planned | Browser acceptance and patched-renderer upgrade remain release prerequisites |

## Batch 1 — Application foundation

- [x] Set up the frontend framework, development commands, and static production build.
- [x] Create a tool home page and shared document workspace.
- [x] Support local file selection and drag and drop.
- [x] Add PDF preview, page navigation, zoom, and thumbnails.
- [x] Add download/export controls, loading states, and clear errors for unsupported or damaged files.

Completion: a local PDF can be opened, previewed, and downloaded without sending document data over the network.

Implementation note: all Batch 1 features are coded. TypeScript, the production build, six file-validation tests, home-page server rendering, and native sample-PDF rendering checks pass. Local preview sockets and browser startup were blocked in the implementation environment.

- [ ] Accept the interactive upload, drop, navigation, download, and network-privacy flows in a browser. See `frontend/TESTING.md`.

Release prerequisite: upgrade the vendored PDF.js renderer to a reviewed, patched version before a public release. The current canvas-only integration excludes scripting and applies the advisory's CSP mitigation; details are recorded in `frontend/vendor/pdfjs/README.md`.

## Batch 2 — Fill, sign, and annotate PDFs

- [x] Fill supported existing PDF form fields: text, checkboxes, radio buttons, and dropdowns.
- [x] Place text, checkmarks, and dates on ordinary or scanned PDF pages.
- [x] Add a drawn or uploaded signature image.
- [x] Add highlights, freehand drawings, and visible notes.
- [x] Move, resize, edit, and remove added items; provide undo and redo for workspace edits.
- [x] Export completed PDFs with the additions preserved.

Completion: filled fields and annotations remain correctly positioned when the downloaded PDF is opened in another viewer. Signatures in this batch are visual marks; certificate-based signing is outside the current scope.

Verification completed: form values and appearance streams were reopened with pdf-lib and independently checked with pypdf. PDF.js rendering checks confirmed overlay positions on pages rotated 0, 90, 180, and 270 degrees, including nonzero crop/media boxes, overlap with form widgets, a PNG signature, and a vector drawing. Unit tests also cover bounds, invalid export inputs, original-file preservation, and undo/redo history.

Current limits: changed text uses standard Helvetica and supports its Latin character set; unsupported characters and overflowing text block export with an actionable error. XFA, multi-select lists, and certificate signature fields are not editable. Downloaded additions are visual PDF appearances and do not reload as editable PaperDesk items; form values remain interactive. Altering fields later in another PDF editor can regenerate their appearances.

- [ ] Accept the interactive form, placement, drawing/signature-pad, move/resize, undo/redo, and download flows in a browser, including mobile and keyboard use.
- [ ] Inspect the exported file in another GUI PDF viewer before declaring the batch accepted.

## Push preparation

- [x] Review `.gitignore` and narrow generated build exclusions so `frontend/vendor/pdfjs/build/` remains eligible for inclusion.
- [x] Exclude dependencies, generated builds, caches, local environment/credential files, private document working folders, and browser-test artifacts.
- [x] Check representative paths: source, vendor licenses, rendering assets, sample PDF, and `frontend/package-lock.json` remain eligible for inclusion.

No Git commands were run. Ignore rules do not remove files already tracked by Git; tracked-file state was not inspected.

## Batch 3 — PDF page tools

- [x] Merge multiple PDFs.
- [x] Split a PDF or extract selected pages.
- [x] Rotate, reorder, and delete pages.
- [x] Insert pages from another PDF.

Completion: exported files contain the selected pages in the correct order and orientation, with their content preserved.

Implementation: Organize pages is available from the home page and workspace toolbar. The organizer supports page checkboxes and ranges, drag reordering with button alternatives, left/right rotation, deletion, append/insert from multiple PDFs, selected-page PDF downloads, and split-by-page-count ZIP downloads. Apply commits a reversible change to workspace history; Cancel leaves the workspace unchanged. Existing additions remain editable, follow their source pages through rotation/reordering, and return on Undo. The original-file download remains untouched.

Verification: the current suite has 32 passing tests, including form-tree reconstruction, shared widgets, nested names, imported field collisions, radio options on removed pages, crop/media boxes, malformed selections, ZIP structure, session import atomicity, cancellation, and actual worker buffer transfers. Native PDF.js rendering and independent pypdf/ZIP checks verified combined page order/rotation, independent form values, linked widget appearances, retained annotation coordinates, one-page extraction, and a four-part ZIP with valid CRCs. A rendered rotated page was visually inspected.

Limits: source files remain local, with the existing 50 MB per-file limit, a 100 MB source-byte limit per session including undo history, and up to 2,000 pages per output PDF. Imported fields are namespaced to prevent collisions; retained form fields stay interactive. XFA, ambiguous duplicate fields, and orphan widgets are rejected when safe page reconstruction is not possible. Bookmarks, internal navigation, calculation scripts, tagged-document structure, and document-level metadata are not carried over by page reconstruction. Existing digital signatures are invalidated by page changes. Page deletion is not secure redaction.

- [ ] Accept the organizer, local imports, drag/button/keyboard controls, apply/cancel, undo/redo, download, and failed-operation recovery flows in a browser.
- [ ] Verify mobile dialog scrolling, split cancellation, repeated imports/reset, and network privacy in a browser.
- [ ] Inspect merged/extracted/split outputs in a second GUI PDF viewer before declaring Batch 3 accepted.

## Batch 4 — Conversion and document templates

- [ ] Convert supported images to PDF, including multiple images in one document.
- [ ] Export selected PDF pages as images.
- [ ] Create simple invoices, letters, resumes, and quotations from editable templates.
- [ ] Export completed templates to PDF.

Completion: image conversions and template exports work locally, with predictable page sizes and readable output. Editing arbitrary uploaded office documents is not part of this batch.

## Batch 5 — Local OCR and compression

- [ ] Extract text from images and scanned PDF pages using local OCR.
- [ ] Let users copy extracted text or download it as a text file.
- [ ] Show progress and allow cancellation of expensive tasks.
- [ ] Compress PDFs where practical, with quality controls and before/after file sizes.
- [ ] Handle device memory limits and avoid replacing a file with a larger result without explanation.

Completion: OCR and compression run without a processing service. Verify OCR on representative scans and compression on image-heavy and text-heavy PDFs. Explain recognition errors, quality tradeoffs, and cases where no useful size reduction is possible.

## Batch 6 — Advanced browser-only evaluations

These features were discussed, but implementation depends on proving a reliable local approach. Evaluate each separately before committing to it.

- [ ] Evaluate permanent redaction: remove selected content and verify it cannot be recovered through text extraction or inspection of the exported file. A rectangle covering content is insufficient.
- [ ] Evaluate editing existing PDF text and images, including font and layout limitations.
- [ ] Evaluate local Word, Excel, and PowerPoint conversion with representative files; document supported formats and layout fidelity.

Completion: record a go/no-go decision and limitations for each feature. Implement only approaches that meet the browser-only requirement and the stated correctness checks; leave unsuccessful evaluations clearly marked as unsupported.

## Batch 7 — Offline support and release checks

- [ ] Support offline use after application assets and the required OCR language data have been cached.
- [ ] Check desktop and mobile layouts, keyboard navigation, and accessible controls.
- [ ] Check representative documents across supported browsers, including larger files and scanned pages.
- [ ] Verify through network inspection that document contents never leave the device.
- [ ] Document supported formats, device/browser limits, local data behavior, and static hosting instructions.

Completion: the supported tools work from a static build; advertised offline tools work without a connection after preparation. Show a clear message when an uncached asset is needed.

## Delivery order

Start with Batches 1–3 for the first usable PDF toolbox. Follow with Batches 4–5 for conversion, templates, OCR, and compression. Evaluate Batch 6 independently; its difficult features do not block shipping the core tools. Finish release preparation in Batch 7.

Cloud storage, cross-device sync, shared editing, server-based conversion, and processing APIs are outside this plan.
