# Foundation, editing, and page-tool verification

## Automated checks

Run these commands from `frontend/`:

```sh
npm ci
npm test
npm run build
```

The committed suite has 32 tests. It exercises file validation, editing/export, page/form reconstruction, source/session lifecycle, ZIP output, coordinate remapping, and the actual browser-worker protocol running in a Node worker adapter.

Checks completed during implementation:

- Clean installation from the lockfile on macOS ARM64, with lifecycle scripts disabled.
- Six file-validation and ten editing/export tests, TypeScript checks, and the static production build.
- Nine page-engine/model tests, six page-session tests, and one actual worker-transfer test. These cover nested/shared form fields, deletion/extraction without orphan widget trees or copied sibling pages, independent imported fields, radio option filtering, crop/media/rotation retention, invalid ranges, undo/redo remapping, atomic failed imports, source pruning, split cancellation, and repeated exports after buffer transfers.
- Server rendering of the home page, including all six tool cards, the sample action, local file input, and privacy information.
- Both sample PDF pages rendered and their text extracted with the vendored renderer. The rendered first page was visually inspected.
- Password-protected and damaged PDFs rejected by the renderer with the expected exception types.
- Exported form values independently reopened and verified with pypdf: text, checkbox, radio selection, and dropdown.
- Pixel-position checks using PDF.js and a native canvas at 0, 90, 180, and 270 degree rotations, including nonzero crop/media origins. Overlapping additions rendered above form appearances, and PNG signatures/vector drawings rendered successfully. The first rendered editing fixture was visually inspected.

These checks do not substitute for testing the interactive application in a browser. The sandbox denied listening sockets for Vite and blocked Chrome startup, including a launch with the browser sandbox enabled. No end-to-end browser, mobile-layout, or network-privacy result is claimed.

The pixel-position/layering check is reproducible with `npm run test:render`. It requires an existing `@napi-rs/canvas` development installation, supplied either through normal Node resolution or the `PAPERDESK_CANVAS_MODULE` environment variable pointing to its local package directory. It does not install anything or add a native canvas dependency to the browser app. Synthetic PDF/PNG results are written under ignored `frontend/.local/verification/`.

`npm run test:pages` uses the same optional native canvas module to verify the page pipeline: mixed-source content/order, rotations/crops, current form values, and retained annotations after reordering/rotation. It writes synthetic organized/extracted PDFs, rendered PNGs, and a split ZIP under ignored `frontend/.local/page-verification/`. Those outputs were independently checked with pypdf and Python's ZIP reader, including widget/page links, split-file page counts and CRCs, and edited extraction values. No native canvas dependency is shipped to the browser.

## Browser acceptance checklist

Run `npm run dev`, or `npm run build` followed by `npm run preview`, in a local terminal.

- [ ] Open the sample PDF and a local PDF through the file picker. Verify both pages of the sample render with text and page backgrounds.
- [ ] Drop a local PDF onto the home page and onto an open workspace. Try dropping multiple files and verify the one-file message.
- [ ] Select thumbnails, use previous/next, enter a page number, and change zoom. Check both portrait and landscape pages and PDFs with different page sizes.
- [ ] Open a PDF with more than 20 pages. Verify thumbnail-group controls and navigation across groups without rendering every page at once.
- [ ] Download the original and compare its bytes with the selected source file. Reopen the download in another PDF viewer.
- [ ] Try unsupported, empty, oversized, damaged, and password-protected files. Verify the messages and that a failed replacement leaves the previous document usable.
- [ ] Cancel a load, replace a file quickly, close while loading, and choose the same file twice. Verify no stale document appears and there are no unhandled errors.
- [ ] Check desktop and a 375px mobile viewport, keyboard operation, visible focus, dialog Escape behavior, and reduced motion. Ensure zooming scrolls inside the document region.
- [ ] Inspect the Network panel while opening a local PDF. Application assets may load from the host, but document contents must not be sent in requests. Confirm there are no third-party requests or document-processing endpoints.
- [ ] Close the document and reload the tab. Confirm documents are not restored from persistent application storage.

## Batch 2 browser acceptance

- [ ] Fill each supported form type on the page and in Options. Check radio groups whose internal on-state names differ from their visible labels, repeated widgets, read-only fields, and password masking.
- [ ] Add text, date, checkmark, highlight, and a note on ordinary and scanned PDFs. Edit text, color, font size, position, and dimensions.
- [ ] Draw a signature, clear and redraw it, and upload a valid PNG/JPEG. Check rejected formats, oversized files, cancellation, and signature aspect ratio on placement.
- [ ] Draw multiple strokes, move and resize them, select/remove each item, and verify Undo/Redo across annotations and field changes.
- [ ] Use keyboard placement, arrow-key movement, resize controls, and the Options sliders. Check small mobile screens and pointer cancellation during a gesture.
- [ ] Export, reopen in a second GUI PDF viewer, and compare placements, signatures, appearance overlap, and canonical form values. Confirm original download remains byte-for-byte identical to the input.
- [ ] Enter unsupported script characters and overflowing text; verify export is blocked with a useful message and edits are retained.
- [ ] Confirm navigation/replacement/tab-close protection for unsaved edits, failed replacements preserving edits, and clean close after a successful export.
- [ ] Observe Network during editing/export: only local application assets should load; no document contents should be uploaded.

Implementation checkboxes in `../PLAN.md` are separate from these acceptance checks. Public release additionally requires the patched-renderer upgrade documented in `vendor/pdfjs/README.md`.

## Batch 3 browser acceptance

- [ ] Open Organize pages from both the home card and workspace. Check thumbnail pagination, selection/ranges, select all, and displayed source page numbers.
- [ ] Reorder by drag and by Move earlier/later, including noncontiguous selections and moves across pagination boundaries. Check pointer and keyboard use.
- [ ] Rotate existing additions and form fields, apply, then move/edit the additions. Verify their position on the page and in the exported PDF.
- [ ] Merge/insert multiple local PDFs, including colliding form names and files with existing page rotations/crops. Check insertion at the beginning, middle, and end.
- [ ] Check Apply versus Cancel, reset after imports, undo/redo across page changes, redo branching, and source-file memory release. The original download must remain byte-identical to the initial file.
- [ ] Delete selected pages, including pages with shared fields/radio options and added annotations. Reject deleting every page. Undo must restore the removed items and field edits.
- [ ] Extract selected pages and split every N pages, including a final short group. Open all outputs in another GUI viewer and inspect forms, signatures, drawings, and annotations.
- [ ] Cancel splitting during processing. Close the organizer while importing, then reopen and import again; no cancelled result should download or unexpectedly reappear.
- [ ] Try unsupported, malformed, password-protected, oversized, and incompatible form PDFs. Failed preparation must preserve a fully usable previous workspace, including preview, navigation, and export.
- [ ] Check the 375px layout, dialog scrolling and close controls, keyboard focus, and reduced motion. Observe Network during import/apply/extract/split to confirm document contents remain local.
