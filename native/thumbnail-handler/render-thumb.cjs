/**
 * Standalone thumbnail renderer invoked by KantuThumbnailHandler.dll
 * Usage: node render-thumb.cjs <inputPath> <outputPngPath> <size>
 */
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const rootDir = path.resolve(__dirname, '..', '..');
const sharp = require(path.join(rootDir, 'node_modules', 'sharp'));

function loadNapiCanvas() {
  const direct = path.join(rootDir, 'node_modules', '@napi-rs', 'canvas');
  if (fs.existsSync(direct)) return require(direct);
  const pnpmDir = path.join(rootDir, 'node_modules', '.pnpm');
  if (fs.existsSync(pnpmDir)) {
    const match = fs.readdirSync(pnpmDir).find((d) => d.startsWith('@napi-rs+canvas@'));
    if (match) {
      return require(path.join(pnpmDir, match, 'node_modules', '@napi-rs', 'canvas'));
    }
  }
  return require('@napi-rs/canvas');
}

async function renderPdfOrAi(fileBuf, outputPath, size) {
  // Try pdfjs-dist + @napi-rs/canvas for real PDF/AI vector thumbnail
  try {
    const napiCanvas = loadNapiCanvas();
    const { createCanvas, DOMMatrix, ImageData, Path2D } = napiCanvas;
    if (typeof globalThis.DOMMatrix === 'undefined' && DOMMatrix) globalThis.DOMMatrix = DOMMatrix;
    if (typeof globalThis.ImageData === 'undefined' && ImageData) globalThis.ImageData = ImageData;
    if (typeof globalThis.Path2D === 'undefined' && Path2D) globalThis.Path2D = Path2D;

    const pdfjsLib = await import(
      require('url').pathToFileURL(path.join(rootDir, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs')).href
    );
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(fileBuf),
      useSystemFonts: true,
      isEvalSupported: false,
      verbosity: 0,
    });
    const doc = await loadingTask.promise;
    const page = await doc.getPage(1);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(size / Math.max(vp1.width, 1), size / Math.max(vp1.height, 1)) * 1.5;
    const viewport = page.getViewport({ scale: Math.max(0.2, scale) });

    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
    const pngBuf = canvas.toBuffer('image/png');
    await sharp(pngBuf)
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toFile(outputPath);
    await doc.destroy();
    return true;
  } catch (err) {
    // Fallback: extract embedded JPEG preview if present
    const start = fileBuf.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
    if (start >= 0) {
      const end = fileBuf.indexOf(Buffer.from([0xff, 0xd9]), start + 3);
      if (end > start) {
        await sharp(fileBuf.subarray(start, end + 2))
          .resize(size, size, { fit: 'inside', withoutEnlargement: true })
          .png()
          .toFile(outputPath);
        return true;
      }
    }
    throw err;
  }
}

async function main() {
  const [, , inputPath, outputPath, sizeArg] = process.argv;
  if (!inputPath || !outputPath) process.exit(1);
  const size = Math.max(64, Math.min(1024, parseInt(sizeArg || '256', 10) || 256));
  const ext = path.extname(inputPath).toLowerCase();
  const buf = fs.readFileSync(inputPath);

  if (ext === '.pdf' || ext === '.ai' || ext === '.eps') {
    await renderPdfOrAi(buf, outputPath, size);
    return;
  }

  if (ext === '.heic' || ext === '.heif') {
    const heicDecode = require(path.join(rootDir, 'node_modules', 'heic-decode'));
    const decoded = await heicDecode({ buffer: buf });
    const rgba = Buffer.from(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength);
    await sharp(rgba, { raw: { width: decoded.width, height: decoded.height, channels: 4 } })
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toFile(outputPath);
    return;
  }

  if (ext === '.psd' || ext === '.psb') {
    // 1. Try ag-psd first (handles real-world Photoshop CC, CMYK, 16-bit, groups)
    try {
      const agPsd = require(path.join(rootDir, 'node_modules', 'ag-psd'));
      agPsd.initializeCanvas(
        (w, h) => ({ width: w, height: h }),
        (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
      );
      const parsed = agPsd.readPsd(buf, { useImageData: true, skipLayerImageData: true, throwForMissingFeatures: false });
      if (parsed && parsed.imageData && parsed.imageData.data && parsed.width > 0 && parsed.height > 0) {
        const rgba = Buffer.from(
          parsed.imageData.data.buffer,
          parsed.imageData.data.byteOffset,
          parsed.imageData.data.byteLength
        );
        await sharp(rgba, { raw: { width: parsed.imageData.width || parsed.width, height: parsed.imageData.height || parsed.height, channels: 4 } })
          .resize(size, size, { fit: 'inside', withoutEnlargement: true })
          .png()
          .toFile(outputPath);
        return;
      }
    } catch {
      // fall through to @webtoon/psd
    }

    try {
      const psdEntryUrl = require('url').pathToFileURL(
        path.join(rootDir, 'node_modules', '@webtoon', 'psd', 'dist', 'index.js')
      ).href;
      const psdPkg = await import(psdEntryUrl);
      const Psd = psdPkg.default || psdPkg;
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const psd = Psd.parse(ab);
      const comp = await psd.composite(true, true);
      const rgba = Buffer.from(comp.buffer, comp.byteOffset, comp.byteLength);
      await sharp(rgba, { raw: { width: psd.width, height: psd.height, channels: 4 } })
        .resize(size, size, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toFile(outputPath);
      return;
    } catch {
      // Fallback: extract embedded JPEG thumbnail from 8BIM resource
      const start = buf.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
      if (start >= 0) {
        const end = buf.lastIndexOf(Buffer.from([0xff, 0xd9]));
        if (end > start) {
          await sharp(buf.subarray(start, end + 2))
            .resize(size, size, { fit: 'inside', withoutEnlargement: true })
            .png()
            .toFile(outputPath);
          return;
        }
      }
      throw new Error('Failed to decode PSD thumbnail');
    }
  }

  if (ext === '.tif' || ext === '.tiff') {
    const UTIF = require(path.join(rootDir, 'node_modules', 'utif2'));
    const ifds = UTIF.decode(buf);
    if (ifds && ifds.length > 0) {
      UTIF.decodeImage(buf, ifds[0]);
      const rgba = Buffer.from(UTIF.toRGBA8(ifds[0]));
      await sharp(rgba, { raw: { width: ifds[0].width, height: ifds[0].height, channels: 4 } })
        .resize(size, size, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toFile(outputPath);
      return;
    }
  }

  if (ext === '.svgz') {
    const zlib = require('zlib');
    const svgBuf = zlib.gunzipSync(buf);
    await sharp(svgBuf)
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toFile(outputPath);
    return;
  }

  if (['.cr2', '.cr3', '.nef', '.arw', '.dng', '.orf', '.rw2', '.raf', '.pef'].includes(ext)) {
    const start = buf.indexOf(Buffer.from([0xff, 0xd8, 0xff]), 16);
    if (start >= 0) {
      const end = buf.indexOf(Buffer.from([0xff, 0xd9]), start + 3);
      if (end > start) {
        await sharp(buf.subarray(start, end + 2))
          .rotate()
          .resize(size, size, { fit: 'inside', withoutEnlargement: true })
          .png()
          .toFile(outputPath);
        return;
      }
    }
  }

  // SVG, WebP, AVIF, PNG, JPG, GIF, JFIF, etc.
  await sharp(buf, { animated: false })
    .rotate()
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toFile(outputPath);
}

main().catch((err) => {
  console.error(err && err.message ? err.message : String(err));
  process.exit(1);
});
