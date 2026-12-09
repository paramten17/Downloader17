# PDF.js browser renderer

Version: **5.6.205**, supplied by the Codex bundled dependency runtime. Upstream: <https://github.com/mozilla/pdf.js>. License: Apache-2.0, reproduced in `LICENSE`.

Only the browser rendering module, worker, and TypeScript declarations are included here. CMaps, standard fonts, WASM resources, and their license files are served locally from `public/pdfjs/`. The `pdf.d.mts` bridge is a PaperDesk addition for TypeScript module resolution. The upstream JavaScript is unmodified.

## Security review and usage constraints

This version falls within the affected range for [GHSA-hq66-cqwq-w95j](https://github.com/advisories/GHSA-hq66-cqwq-w95j), a PDF scripting advisory. The documented workarounds are disabling scripting or applying a restrictive script CSP.

PaperDesk uses the canvas rendering API only. It does not load the PDF.js viewer, scripting manager, sandbox, or interactive annotation layer. It does not execute PDF actions or open embedded links/attachments. JavaScript evaluation is additionally disabled with `isEvalSupported: false`, and the application CSP excludes inline scripts and JavaScript eval. WASM compilation is permitted for the local image decoders. XFA rendering is disabled.

The network was unavailable during implementation, so a patched release could not be installed. Upgrade to a reviewed, patched release (6.2.108 or newer for this advisory) before enabling interactive PDF.js viewer features or a public production release. Recheck current advisories at that point. These mitigations do not establish that the library is free of other vulnerabilities.

Do not introduce scripting or annotation layers without revisiting this review. Form filling in the next batch should use controlled application fields and a separately reviewed PDF-writing library.
