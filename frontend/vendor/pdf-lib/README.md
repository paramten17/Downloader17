# PDF writing library

Version: **pdf-lib 1.17.1**, upstream <https://github.com/Hopding/pdf-lib>. MIT license reproduced in `LICENSE.md`.

The self-contained browser ESM distribution and TypeScript declarations were copied from the existing npm cache after reviewing the package metadata and its published API. The ESM file is named `pdf-lib.mjs` locally for consistent Node/browser module handling; its JavaScript is unmodified. `pdf-lib.d.mts` is a local declaration bridge. No upstream release scripts, installation scripts, or Git operations are invoked.

The browser distribution includes its runtime dependencies. It is imported only by PaperDesk's editing worker. The application supplies local byte arrays and signature data URLs; it does not use the library's URL-loading helpers. No document-processing service is involved.

The current integration uses standard Helvetica for changed text. Export rejects characters unsupported by this font and text that does not fit its box, retaining the workspace edits for correction. Existing untouched field appearances are preserved. Added content is stored in printable stamp appearance streams above existing widgets, while form fields remain interactive. Text inside those appearance streams may not participate in a viewer's normal text selection.

This review does not establish that the library is free of vulnerabilities. Recheck dependencies and the PDF.js renderer release prerequisite before public deployment.
