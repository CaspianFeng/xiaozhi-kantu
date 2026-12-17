import * as pdfjsLib from 'pdfjs-dist';
// Vite bundles the pdf.js worker cleanly via ?url
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const docCache = new Map<string, pdfjsLib.PDFDocumentProxy>();
const inFlightDocs = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();

export async function getPdfDocument(url: string): Promise<pdfjsLib.PDFDocumentProxy> {
  const existing = docCache.get(url);
  if (existing) {
    // Refresh LRU recency
    docCache.delete(url);
    docCache.set(url, existing);
    return existing;
  }

  const inflight = inFlightDocs.get(url);
  if (inflight) return inflight;

  const taskPromise = (async () => {
    const loadingTask = pdfjsLib.getDocument({
      url,
      cMapPacked: true,
      useSystemFonts: true,
    });
    const doc = await loadingTask.promise;
    // Keep cache bounded (true LRU)
    if (docCache.size >= 6) {
      const oldestKey = docCache.keys().next().value;
      if (oldestKey) {
        docCache.get(oldestKey)?.destroy();
        docCache.delete(oldestKey);
      }
    }
    docCache.set(url, doc);
    return doc;
  })().finally(() => {
    inFlightDocs.delete(url);
  });

  inFlightDocs.set(url, taskPromise);
  return taskPromise;
}

export async function renderPdfPageToCanvas(
  url: string,
  pageIndex: number,
  renderScale = 2
): Promise<{
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  pageCount: number;
}> {
  const doc = await getPdfDocument(url);
  const pageNum = Math.max(1, Math.min(pageIndex + 1, doc.numPages));
  const page = await doc.getPage(pageNum);
  const baseViewport = page.getViewport({ scale: 1 });
  // Cap maximum canvas dimension at 6144px for crisp high-zoom vector PDF/AI viewing
  const maxDim = 6144;
  const clampedScale = Math.min(
    renderScale,
    maxDim / Math.max(baseViewport.width, baseViewport.height, 1)
  );
  const viewport = page.getViewport({ scale: Math.max(0.15, clampedScale) });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport }).promise;

  return {
    canvas,
    width: Math.round(baseViewport.width),
    height: Math.round(baseViewport.height),
    pageCount: doc.numPages,
  };
}

export interface PdfTextSpan {
  str: string;
  left: number; // in PDF base viewport px
  top: number;
  width: number;
  height: number;
  fontSize: number;
  angle: number;
}

export async function extractPdfPageTextSpans(
  url: string,
  pageIndex: number
): Promise<{ spans: PdfTextSpan[]; plainText: string; pageWidth: number; pageHeight: number }> {
  const doc = await getPdfDocument(url);
  const pageNum = Math.max(1, Math.min(pageIndex + 1, doc.numPages));
  const page = await doc.getPage(pageNum);
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();

  const spans: PdfTextSpan[] = [];
  for (const rawItem of textContent.items as any[]) {
    const str: string = rawItem?.str ?? '';
    if (!str) continue;
    const tx = pdfjsLib.Util.transform(viewport.transform, rawItem.transform);
    const fontHeight = Math.hypot(tx[2], tx[3]) || Math.abs(rawItem.height) || 12;
    const angle = Math.atan2(tx[1], tx[0]);
    const left = tx[4];
    const top = tx[5] - fontHeight * 0.88;
    const width = rawItem.width ? rawItem.width * viewport.scale : str.length * fontHeight * 0.6;
    spans.push({
      str,
      left,
      top,
      width: Math.max(2, width),
      height: Math.max(4, fontHeight * 1.1),
      fontSize: Math.max(6, fontHeight),
      angle: (angle * 180) / Math.PI,
    });
  }

  const plainText = formatSpansToReadableText(spans);
  return {
    spans,
    plainText,
    pageWidth: Math.round(viewport.width),
    pageHeight: Math.round(viewport.height),
  };
}

function formatSpansToReadableText(spans: PdfTextSpan[]): string {
  if (!spans.length) return '';
  const sorted = [...spans].sort((a, b) => {
    const rowTol = Math.max(5, Math.min(a.fontSize, b.fontSize) * 0.55);
    if (Math.abs(a.top - b.top) <= rowTol) return a.left - b.left;
    return a.top - b.top;
  });

  const lines: string[] = [];
  let curLine = '';
  let lastSpan: PdfTextSpan | null = null;

  for (const s of sorted) {
    if (!lastSpan) {
      curLine = s.str;
    } else {
      const rowTol = Math.max(5, Math.min(lastSpan.fontSize, s.fontSize) * 0.55);
      if (Math.abs(s.top - lastSpan.top) <= rowTol) {
        const gap = s.left - (lastSpan.left + lastSpan.width);
        const needsSpace = gap > Math.max(2, s.fontSize * 0.25) && !curLine.endsWith(' ') && !s.str.startsWith(' ');
        curLine += (needsSpace ? ' ' : '') + s.str;
      } else {
        lines.push(curLine.trimEnd());
        curLine = s.str;
      }
    }
    lastSpan = s;
  }
  if (curLine) lines.push(curLine.trimEnd());
  return lines.join('\n').trim();
}

export async function extractPdfPlainText(
  url: string,
  pageIndex: number,
  allPages = false
): Promise<{ text: string; pageCount: number; hasText: boolean }> {
  const doc = await getPdfDocument(url);
  if (!allPages) {
    const res = await extractPdfPageTextSpans(url, pageIndex);
    return { text: res.plainText, pageCount: doc.numPages, hasText: res.plainText.trim().length > 0 };
  }
  const parts: string[] = [];
  for (let i = 0; i < doc.numPages; i++) {
    const res = await extractPdfPageTextSpans(url, i);
    if (res.plainText.trim()) {
      parts.push(doc.numPages > 1 ? `=== 第 ${i + 1} 页 ===\n${res.plainText}` : res.plainText);
    }
  }
  const joined = parts.join('\n\n').trim();
  return { text: joined, pageCount: doc.numPages, hasText: joined.length > 0 };
}

// Fast cached PDF/AI page-1 thumbnail renderer with concurrency throttle
const thumbCache = new Map<string, string>();
let activeThumbJobs = 0;
const thumbQueue: Array<() => void> = [];

function runWithThumbLimit<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeThumbJobs++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          activeThumbJobs--;
          const next = thumbQueue.shift();
          if (next) next();
        });
    };
    if (activeThumbJobs < 2) start();
    else thumbQueue.push(start);
  });
}

export async function renderPdfThumbnailDataUrl(filePath: string, maxSize = 160): Promise<string | null> {
  const cacheKey = `${filePath}|${maxSize}`;
  const cached = thumbCache.get(cacheKey);
  if (cached) return cached;

  return runWithThumbLimit(async () => {
    const cachedAgain = thumbCache.get(cacheKey);
    if (cachedAgain) return cachedAgain;
    try {
      const url = `kantu-media://local?path=${encodeURIComponent(filePath)}`;
      const loadingTask = pdfjsLib.getDocument({
        url,
        cMapPacked: true,
        useSystemFonts: true,
        verbosity: 0,
      });
      const doc = await loadingTask.promise;
      const page = await doc.getPage(1);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.min(maxSize / Math.max(vp1.width, 1), maxSize / Math.max(vp1.height, 1));
      const viewport = page.getViewport({ scale: Math.max(0.12, scale) });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport }).promise;
      const dataUrl = canvas.toDataURL('image/webp', 0.82);
      await doc.destroy();

      if (thumbCache.size > 300) {
        const first = thumbCache.keys().next().value;
        if (first) thumbCache.delete(first);
      }
      thumbCache.set(cacheKey, dataUrl);
      return dataUrl;
    } catch {
      return null;
    }
  });
}
