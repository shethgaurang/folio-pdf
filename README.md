# Folio PDF

A complete, **100% browser-only** PDF editor, writer, OCR scanner, page organizer, merger, splitter, and document signer.

> **Privacy First:** Zero cloud storage, zero uploads. Every PDF, image, signature, and OCR job runs entirely inside the user's browser memory (`pdf-lib`, `pdfjs-dist`, `tesseract.js`, `jszip`).

## Features
- **Edit PDF:** Text boxes, freehand ink, highlighter, shapes, arrows, whiteout, blackout redaction, stamps, sticky notes, images, and fillable AcroForm fields.
- **Create / Write PDF:** Blank, lined, graph grid, dot grid, Invoice, Resume/CV, Formal Letter, and Meeting Notes templates.
- **Sign Document:** Draw, type (calligraphic fonts), or upload a signature with automatic white-background removal, timestamp border, and reusable saved signatures.
- **Page Tools:** Insert pages (from another PDF, blank/ruled, or images), Split PDF (every page, every N pages, custom ranges, extract to ZIP), Merge multiple PDFs with page ranges, and visual Organize grid.
- **OCR Text Reader:** In-browser Tesseract v7 OCR with word bounding boxes, fast embedded PDF text extraction, `.txt` export, and invisible searchable text layer embedding.
- **Export Suite:** PDF (with optional watermark, headers/footers, page numbers, metadata, flatten/fillable forms, OCR layer), PNG/JPEG/ZIP, and plain text.

## Deploy Independently

### Option 1 — Vercel (Recommended)
1. Push this repository to GitHub.
2. Open [vercel.com/new](https://vercel.com/new) and import the repository.
3. Vercel automatically detects `vercel.json` (Framework: **Vite**, Build: `npm run build`, Output: `dist`).
4. Click **Deploy** to get a live HTTPS URL.

### Option 2 — GitHub Pages (Free Static Hosting)
1. Push this repository to GitHub on branch `main`.
2. Go to **Settings → Pages → Source** and choose **GitHub Actions**.
3. The included `.github/workflows/deploy-pages.yml` workflow builds and publishes `dist/` automatically.

### Option 3 — Netlify / Cloudflare Pages
- Build command: `npm run build`
- Publish directory: `dist`

## Local Development
```bash
npm install
npm run dev
```
