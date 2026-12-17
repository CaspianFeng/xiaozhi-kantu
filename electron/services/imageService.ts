import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pathToFileURL } from 'url';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { initializeCanvas, readPsd } from 'ag-psd';

// Pure-JS ImageData initializer so ag-psd parses all real Photoshop PSDs in Node.js without node-canvas
initializeCanvas(
  ((width: number, height: number) => ({ width, height })) as any,
  ((width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  })) as any
);

// CommonJS imports for format decoders
// eslint-disable-next-line @typescript-eslint/no-var-requires
const UTIF = require('utif2');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const heicDecode = require('heic-decode');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const exifParser = require('exif-parser');

// Prevent TypeScript CommonJS compiler from rewriting import() into require()
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const nativeDynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string
) => Promise<any>;

let cachedPsdCtor: any = null;
async function getPsdParser(): Promise<any> {
  if (!cachedPsdCtor) {
    let appRoot = path.resolve(__dirname, '..', '..');
    if (appRoot.includes('app.asar') && !appRoot.includes('app.asar.unpacked')) {
      appRoot = appRoot.replace('app.asar', 'app.asar.unpacked');
    }
    const psdEntry = path.join(appRoot, 'node_modules', '@webtoon', 'psd', 'dist', 'index.js');
    const specifier = fs.existsSync(psdEntry) ? pathToFileURL(psdEntry).href : '@webtoon/psd';
    const mod = await nativeDynamicImport(specifier);
    cachedPsdCtor = mod.default || mod;
  }
  return cachedPsdCtor;
}

// Tiny 2-slot in-memory LRU cache of parsed ag-psd documents for instant layer toggling & soloing
interface ParsedPsdCacheEntry {
  key: string;
  psd: any;
  layerNodesById: Map<number, any>;
  layersInfo: PsdLayerInfo[];
}
const parsedPsdCache = new Map<string, ParsedPsdCacheEntry>();

function parseAgPsdCached(filePath: string): ParsedPsdCacheEntry {
  const stat = fs.statSync(filePath);
  const key = `${filePath}|${stat.mtimeMs}|${stat.size}`;
  const hit = parsedPsdCache.get(key);
  if (hit) {
    // Refresh LRU order
    parsedPsdCache.delete(key);
    parsedPsdCache.set(key, hit);
    return hit;
  }

  const fileBuf = fs.readFileSync(filePath);
  const psd = readPsd(fileBuf, {
    useImageData: true,
    skipThumbnail: true,
    throwForMissingFeatures: false,
    logMissingFeatures: false,
  });

  const layersInfo: PsdLayerInfo[] = [];
  const layerNodesById = new Map<number, any>();
  let nextId = 1;

  // ag-psd stores children bottom-to-top; walk reversed so UI shows top-to-bottom like Photoshop!
  const walkTopToBottom = (nodes: any[] | undefined, depth: number) => {
    if (!nodes || !nodes.length) return;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      const id = nextId++;
      const isGroup = Array.isArray(node.children);
      const imgData = node.imageData;
      const w = imgData?.width || Math.max(0, (node.right || 0) - (node.left || 0));
      const h = imgData?.height || Math.max(0, (node.bottom || 0) - (node.top || 0));
      layerNodesById.set(id, node);
      layersInfo.push({
        id,
        name: node.name || (isGroup ? '图层组' : '图层'),
        type: isGroup ? 'group' : 'layer',
        width: w,
        height: h,
        left: node.left || 0,
        top: node.top || 0,
        opacity: typeof node.opacity === 'number' ? Math.round(node.opacity * 100) : 100,
        isHidden: Boolean(node.hidden),
        depth,
      });
      if (isGroup && node.children.length > 0) {
        walkTopToBottom(node.children, depth + 1);
      }
    }
  };
  walkTopToBottom(psd.children, 0);

  const entry: ParsedPsdCacheEntry = { key, psd, layerNodesById, layersInfo };
  if (parsedPsdCache.size >= 2) {
    const oldest = parsedPsdCache.keys().next().value;
    if (oldest) parsedPsdCache.delete(oldest);
  }
  parsedPsdCache.set(key, entry);
  return entry;
}

export const SUPPORTED_EXTENSIONS = new Set([
  // Standard Raster
  '.jpg', '.jpeg', '.jpe', '.jfif', '.png', '.webp', '.gif', '.bmp', '.ico', '.avif', '.tga',
  // Vector
  '.svg',
  // HEIF / HEIC
  '.heic', '.heif',
  // Pro / Print / Source / Document
  '.psd', '.psb', '.tif', '.tiff', '.ai', '.pdf', '.eps',
]);

export const NATIVE_BROWSER_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.jpe', '.jfif', '.png', '.webp', '.gif', '.bmp', '.ico', '.avif', '.svg',
]);

export interface FileEntry {
  name: string;
  path: string;
  ext: string;
  size: number;
  mtime: number;
}

export interface PsdLayerInfo {
  id: number;
  name: string;
  type: 'layer' | 'group';
  width: number;
  height: number;
  left: number;
  top: number;
  opacity: number;
  isHidden: boolean;
  depth: number;
}

export interface ImageMetadata {
  filePath: string;
  fileName: string;
  ext: string;
  format: string;
  fileSize: number;
  mtime: number;
  birthtime: number;
  width: number;
  height: number;
  channels?: number;
  space?: string;
  depth?: string;
  density?: number;
  hasAlpha?: boolean;
  isAnimated?: boolean;
  pages?: number;
  exif?: Record<string, string | number>;
  psdLayers?: PsdLayerInfo[];
}

export interface LoadedImageResult {
  kind: 'raster' | 'pdf' | 'svg';
  displayUrl: string;
  filePath: string;
  pageIndex: number;
  pageCount: number;
  metadata: ImageMetadata;
  isAiFile?: boolean;
  warning?: string;
}

export interface ConvertOptions {
  inputPath: string;
  inputDataUrl?: string; // Used when converting rendered PDF/AI page or edited canvas
  outputPath: string;
  format: 'png' | 'jpeg' | 'webp' | 'avif' | 'tiff' | 'bmp' | 'ico' | 'pdf';
  quality?: number;
  resizeMode?: 'none' | 'pixels' | 'percent';
  width?: number;
  height?: number;
  percent?: number;
  keepAspectRatio?: boolean;
  kernel?: 'lanczos3' | 'cubic' | 'nearest';
  dpi?: number;
  stripMetadata?: boolean;
  pageIndex?: number;
}

let cacheDir = '';
const MAX_CACHE_BYTES = 400 * 1024 * 1024; // 400 MB LRU cap
const MAX_CACHE_AGE_MS = 14 * 24 * 3600 * 1000; // 14 days
const inFlightThumbs = new Map<string, Promise<string | null>>();

export function getImageCacheDir(): string {
  return cacheDir;
}

async function pruneCacheDirAsync(): Promise<void> {
  if (!cacheDir || !fs.existsSync(cacheDir)) return;
  try {
    const now = Date.now();
    const entries = await fs.promises.readdir(cacheDir, { withFileTypes: true });
    const items: Array<{ fullPath: string; size: number; mtimeMs: number; isDir: boolean }> = [];
    let totalSize = 0;

    for (const ent of entries) {
      const fullPath = path.join(cacheDir, ent.name);
      try {
        const st = await fs.promises.stat(fullPath);
        if (ent.isDirectory()) {
          // Prune old anim_* folders older than 3 days
          if (now - st.mtimeMs > 3 * 24 * 3600 * 1000) {
            await fs.promises.rm(fullPath, { recursive: true, force: true });
          }
          continue;
        }
        if (now - st.mtimeMs > MAX_CACHE_AGE_MS) {
          await fs.promises.unlink(fullPath).catch(() => {});
          continue;
        }
        totalSize += st.size;
        items.push({ fullPath, size: st.size, mtimeMs: st.mtimeMs, isDir: false });
      } catch {
        // ignore
      }
    }

    if (totalSize > MAX_CACHE_BYTES) {
      items.sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (const it of items) {
        if (totalSize <= MAX_CACHE_BYTES * 0.75) break;
        await fs.promises.unlink(it.fullPath).catch(() => {});
        totalSize -= it.size;
      }
    }
  } catch {
    // ignore cleanup errors
  }
}

export function initImageCache(baseDir: string): void {
  cacheDir = path.join(baseDir, 'thumb-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  setTimeout(() => {
    pruneCacheDirAsync().catch(() => {});
  }, 5000);
}

export function isSupportedFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return SUPPORTED_EXTENSIONS.has(ext);
}

export async function listDirectoryImages(
  targetPath: string,
  sortBy: 'name' | 'mtime' | 'size' | 'ext' = 'name',
  sortOrder: 'asc' | 'desc' = 'asc'
): Promise<{ directory: string; files: FileEntry[]; activeIndex: number }> {
  const stat = await fs.promises.stat(targetPath);
  const directory = stat.isDirectory() ? targetPath : path.dirname(targetPath);
  const entries = await fs.promises.readdir(directory, { withFileTypes: true });
  const candidates = entries.filter((e) => e.isFile() && SUPPORTED_EXTENSIONS.has(path.extname(e.name).toLowerCase()));

  const files: FileEntry[] = [];
  const batchSize = 32;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const slice = candidates.slice(i, i + batchSize);
    const results = await Promise.all(
      slice.map(async (entry) => {
        const fullPath = path.join(directory, entry.name);
        try {
          const fStat = await fs.promises.stat(fullPath);
          return {
            name: entry.name,
            path: fullPath,
            ext: path.extname(entry.name).toLowerCase(),
            size: fStat.size,
            mtime: fStat.mtimeMs,
          } as FileEntry;
        } catch {
          return null;
        }
      })
    );
    for (const r of results) {
      if (r) files.push(r);
    }
  }

  const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
  files.sort((a, b) => {
    let cmp = 0;
    if (sortBy === 'name') cmp = collator.compare(a.name, b.name);
    else if (sortBy === 'mtime') cmp = a.mtime - b.mtime;
    else if (sortBy === 'size') cmp = a.size - b.size;
    else if (sortBy === 'ext') cmp = a.ext.localeCompare(b.ext) || collator.compare(a.name, b.name);
    return sortOrder === 'asc' ? cmp : -cmp;
  });

  const normalizedTarget = stat.isDirectory() ? '' : path.resolve(targetPath).toLowerCase();
  const activeIndex = normalizedTarget
    ? Math.max(
        0,
        files.findIndex((f) => path.resolve(f.path).toLowerCase() === normalizedTarget)
      )
    : 0;

  return { directory, files, activeIndex };
}

export function makeMediaUrl(filePath: string): string {
  return `kantu-media://local?path=${encodeURIComponent(filePath)}`;
}

// ---------- Format Decoders ----------

function bufferHasPdfHeader(buf: Buffer): boolean {
  const head = buf.subarray(0, Math.min(buf.length, 4096)).toString('latin1');
  return head.includes('%PDF-');
}

function extractEmbeddedJpeg(buf: Buffer): Buffer | null {
  const start = buf.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
  if (start < 0) return null;
  const end = buf.lastIndexOf(Buffer.from([0xff, 0xd9]));
  if (end <= start + 3) return null;
  return buf.subarray(start, end + 2);
}

/**
 * Fast PSD embedded JPEG thumbnail extractor (8BIM Resource ID 1036 or 1033)
 */
export function extractPsdEmbeddedThumbnail(buf: Buffer): Buffer | null {
  if (buf.length < 34) return null;
  if (buf.subarray(0, 4).toString('ascii') !== '8BPS') return null;

  let offset = 26; // Header is 26 bytes
  if (offset + 4 > buf.length) return null;
  const colorModeLen = buf.readUInt32BE(offset);
  offset += 4 + colorModeLen;
  if (offset + 4 > buf.length) return null;

  const resourcesLen = buf.readUInt32BE(offset);
  offset += 4;
  const resourcesEnd = Math.min(buf.length, offset + resourcesLen);

  while (offset + 12 <= resourcesEnd) {
    const sig = buf.subarray(offset, offset + 4).toString('ascii');
    if (sig !== '8BIM') break;
    offset += 4;
    const resId = buf.readUInt16BE(offset);
    offset += 2;
    const nameLen = buf[offset];
    offset += 1 + nameLen;
    if ((1 + nameLen) % 2 !== 0) offset += 1; // pad to even
    if (offset + 4 > resourcesEnd) break;
    const dataLen = buf.readUInt32BE(offset);
    offset += 4;

    if ((resId === 1036 || resId === 1033) && dataLen > 28 && offset + dataLen <= buf.length) {
      // Thumbnail resource header is 28 bytes; JPEG JFIF starts at +28
      const jpegData = buf.subarray(offset + 28, offset + dataLen);
      if (jpegData.length > 4 && jpegData[0] === 0xff && jpegData[1] === 0xd8) {
        return jpegData;
      }
    }

    offset += dataLen;
    if (dataLen % 2 !== 0) offset += 1;
  }
  return null;
}

/**
 * Spec-compliant fallback decoder for PSD flattened Image Data Section (Raw & PackBits RLE, RGB/RGBA/CMYK/Grayscale 8-bit)
 */
function decodePsdCompositeFallback(
  buf: Buffer
): { width: number; height: number; rgba: Buffer; channels: number; colorModeName: string } | null {
  try {
    if (buf.length < 34 || buf.subarray(0, 4).toString('ascii') !== '8BPS') return null;
    const version = buf.readUInt16BE(4);
    if (version !== 1) return null;
    const channels = buf.readUInt16BE(12);
    const height = buf.readUInt32BE(14);
    const width = buf.readUInt32BE(18);
    const depth = buf.readUInt16BE(22);
    const colorMode = buf.readUInt16BE(24);
    if (depth !== 8 || width <= 0 || height <= 0 || width > 20000 || height > 20000) return null;

    let offset = 26;
    const colorModeLen = buf.readUInt32BE(offset);
    offset += 4 + colorModeLen;
    const resourcesLen = buf.readUInt32BE(offset);
    offset += 4 + resourcesLen;
    const layerMaskLen = buf.readUInt32BE(offset);
    offset += 4 + layerMaskLen;
    if (offset + 2 > buf.length) return null;

    const compression = buf.readUInt16BE(offset);
    offset += 2;
    const planeSize = width * height;
    const planes: Buffer[] = [];

    if (compression === 0) {
      // Raw uncompressed planar data
      for (let c = 0; c < channels; c++) {
        if (offset + planeSize > buf.length) break;
        planes.push(buf.subarray(offset, offset + planeSize));
        offset += planeSize;
      }
    } else if (compression === 1) {
      // PackBits RLE planar data
      const rowByteCounts: number[] = [];
      const totalRows = height * channels;
      for (let r = 0; r < totalRows; r++) {
        rowByteCounts.push(buf.readUInt16BE(offset));
        offset += 2;
      }
      let rowIdx = 0;
      for (let c = 0; c < channels; c++) {
        const plane = Buffer.alloc(planeSize);
        let dst = 0;
        for (let y = 0; y < height; y++) {
          const rowEnd = offset + rowByteCounts[rowIdx++];
          while (offset < rowEnd && dst < planeSize) {
            const header = buf.readInt8(offset++);
            if (header >= 0) {
              const count = header + 1;
              buf.copy(plane, dst, offset, offset + count);
              offset += count;
              dst += count;
            } else if (header !== -128) {
              const count = 1 - header;
              const val = buf[offset++];
              plane.fill(val, dst, Math.min(planeSize, dst + count));
              dst += count;
            }
          }
          offset = rowEnd;
        }
        planes.push(plane);
      }
    } else {
      return null;
    }

    if (planes.length === 0) return null;
    const rgba = Buffer.alloc(planeSize * 4);
    const modeNames: Record<number, string> = { 1: 'Grayscale', 3: 'RGB', 4: 'CMYK' };

    for (let i = 0; i < planeSize; i++) {
      const dst = i * 4;
      if (colorMode === 4 && planes.length >= 4) {
        // CMYK (inverted in PSD: 255 = 0% ink, 0 = 100% ink)
        const c = planes[0][i] / 255;
        const m = planes[1][i] / 255;
        const y = planes[2][i] / 255;
        const k = planes[3][i] / 255;
        rgba[dst] = Math.round(255 * c * k);
        rgba[dst + 1] = Math.round(255 * m * k);
        rgba[dst + 2] = Math.round(255 * y * k);
        rgba[dst + 3] = planes.length >= 5 ? planes[4][i] : 255;
      } else if (colorMode === 1) {
        const v = planes[0][i];
        rgba[dst] = v;
        rgba[dst + 1] = v;
        rgba[dst + 2] = v;
        rgba[dst + 3] = planes.length >= 2 ? planes[1][i] : 255;
      } else {
        rgba[dst] = planes[0][i];
        rgba[dst + 1] = planes.length > 1 ? planes[1][i] : planes[0][i];
        rgba[dst + 2] = planes.length > 2 ? planes[2][i] : planes[0][i];
        rgba[dst + 3] = planes.length > 3 ? planes[3][i] : 255;
      }
    }

    return { width, height, rgba, channels, colorModeName: modeNames[colorMode] || 'RGB' };
  } catch {
    return null;
  }
}

/**
 * Decode TGA (uncompressed & RLE 24/32-bit RGB/RGBA/Grayscale)
 */
function decodeTga(buf: Buffer): { width: number; height: number; rgba: Buffer } {
  if (buf.length < 18) throw new Error('Invalid TGA header');
  const idLength = buf[0];
  const colorMapType = buf[1];
  const imageType = buf[2];
  const colorMapLength = buf.readUInt16LE(5);
  const colorMapDepth = buf[7];
  const width = buf.readUInt16LE(12);
  const height = buf.readUInt16LE(14);
  if (width <= 0 || height <= 0 || width > 16384 || height > 16384) {
    throw new Error(`Invalid TGA dimensions: ${width}x${height}`);
  }
  const bpp = buf[16];
  const descriptor = buf[17];
  const topOrigin = (descriptor & 0x20) !== 0;

  let offset = 18 + idLength;
  if (colorMapType === 1) {
    offset += Math.ceil((colorMapLength * colorMapDepth) / 8);
  }

  const bytesPerPixel = Math.ceil(bpp / 8);
  const pixelCount = width * height;
  const rgba = Buffer.alloc(pixelCount * 4);

  const readPixel = (pos: number): [number, number, number, number] => {
    if (bytesPerPixel === 4) {
      return [buf[pos + 2], buf[pos + 1], buf[pos], buf[pos + 3]];
    }
    if (bytesPerPixel === 3) {
      return [buf[pos + 2], buf[pos + 1], buf[pos], 255];
    }
    if (bytesPerPixel === 1) {
      const v = buf[pos];
      return [v, v, v, 255];
    }
    // 16-bit ARGB1555
    const v = buf.readUInt16LE(pos);
    const r = ((v >> 10) & 0x1f) << 3;
    const g = ((v >> 5) & 0x1f) << 3;
    const b = (v & 0x1f) << 3;
    return [r, g, b, 255];
  };

  let i = 0;
  if (imageType === 2 || imageType === 3) {
    // Uncompressed
    while (i < pixelCount && offset + bytesPerPixel <= buf.length) {
      const [r, g, b, a] = readPixel(offset);
      offset += bytesPerPixel;
      const dstIdx = i * 4;
      rgba[dstIdx] = r;
      rgba[dstIdx + 1] = g;
      rgba[dstIdx + 2] = b;
      rgba[dstIdx + 3] = a;
      i++;
    }
  } else if (imageType === 10 || imageType === 11) {
    // RLE compressed
    while (i < pixelCount && offset < buf.length) {
      const packet = buf[offset++];
      const count = (packet & 0x7f) + 1;
      if (packet & 0x80) {
        if (offset + bytesPerPixel > buf.length) break;
        const [r, g, b, a] = readPixel(offset);
        offset += bytesPerPixel;
        for (let k = 0; k < count && i < pixelCount; k++, i++) {
          const dstIdx = i * 4;
          rgba[dstIdx] = r;
          rgba[dstIdx + 1] = g;
          rgba[dstIdx + 2] = b;
          rgba[dstIdx + 3] = a;
        }
      } else {
        for (let k = 0; k < count && i < pixelCount; k++, i++) {
          if (offset + bytesPerPixel > buf.length) break;
          const [r, g, b, a] = readPixel(offset);
          offset += bytesPerPixel;
          const dstIdx = i * 4;
          rgba[dstIdx] = r;
          rgba[dstIdx + 1] = g;
          rgba[dstIdx + 2] = b;
          rgba[dstIdx + 3] = a;
        }
      }
    }
  } else {
    throw new Error(`Unsupported TGA image type: ${imageType}`);
  }

  if (!topOrigin) {
    // Flip vertically
    const rowBytes = width * 4;
    const flipped = Buffer.alloc(rgba.length);
    for (let y = 0; y < height; y++) {
      rgba.copy(flipped, (height - 1 - y) * rowBytes, y * rowBytes, (y + 1) * rowBytes);
    }
    return { width, height, rgba: flipped };
  }

  return { width, height, rgba };
}

/**
 * Decode any non-native format into PNG buffer + dimensions + extra info
 */
export async function decodeToPngBuffer(
  filePath: string,
  pageIndex = 0
): Promise<{
  pngBuffer: Buffer;
  width: number;
  height: number;
  pageCount: number;
  formatLabel: string;
  psdLayers?: PsdLayerInfo[];
  channels?: number;
  space?: string;
}> {
  const ext = path.extname(filePath).toLowerCase();
  const fileBuf = fs.readFileSync(filePath);

  if (ext === '.heic' || ext === '.heif') {
    const decoded = await heicDecode({ buffer: fileBuf });
    const rgba = Buffer.from(decoded.data.buffer, decoded.data.byteOffset, decoded.data.byteLength);
    const pngBuffer = await sharp(rgba, {
      raw: { width: decoded.width, height: decoded.height, channels: 4 },
    })
      .png({ compressionLevel: 4 })
      .toBuffer();
    return {
      pngBuffer,
      width: decoded.width,
      height: decoded.height,
      pageCount: 1,
      formatLabel: ext === '.heic' ? 'HEIC' : 'HEIF',
      channels: 4,
      space: 'srgb',
    };
  }

  if (ext === '.psd' || ext === '.psb') {
    // 1. Primary: ag-psd (supports real Photoshop CC layered PSD/PSB, 8/16/32-bit, RGB/CMYK/Grayscale, groups!)
    try {
      const parsed = parseAgPsdCached(filePath);
      const psd = parsed.psd;
      let pngBuffer: Buffer | null = null;
      if (psd.imageData?.data && psd.imageData.width && psd.imageData.height) {
        const rgba = Buffer.from(
          psd.imageData.data.buffer,
          psd.imageData.data.byteOffset,
          psd.imageData.data.byteLength
        );
        pngBuffer = await sharp(rgba, {
          raw: { width: psd.imageData.width, height: psd.imageData.height, channels: 4 },
        })
          .png({ compressionLevel: 4 })
          .toBuffer();
      } else if (parsed.layersInfo.length > 0) {
        // PSD saved without "Maximize Compatibility" composite image — composite visible layers!
        const defaultHidden = parsed.layersInfo.filter((l) => l.isHidden).map((l) => l.id);
        const compBuf = await compositeAgPsdLayersToBuffer(parsed, defaultHidden);
        pngBuffer = compBuf;
      }

      if (pngBuffer) {
        const colorModeNames: Record<number, string> = { 1: 'Grayscale', 3: 'RGB', 4: 'CMYK', 9: 'Lab' };
        return {
          pngBuffer,
          width: psd.width,
          height: psd.height,
          pageCount: 1,
          formatLabel:
            parsed.layersInfo.length > 0
              ? `${ext === '.psb' ? 'PSB' : 'PSD'} (${parsed.layersInfo.length}图层)`
              : ext === '.psb'
              ? 'PSB'
              : 'PSD',
          psdLayers: parsed.layersInfo.length > 0 ? parsed.layersInfo : undefined,
          channels: psd.channels,
          space: colorModeNames[psd.colorMode] || 'RGB',
        };
      }
    } catch {
      // Fall through to @webtoon/psd and raw fallback
    }

    // 2. Secondary: @webtoon/psd
    try {
      const Psd = await getPsdParser();
      const arrayBuffer = fileBuf.buffer.slice(fileBuf.byteOffset, fileBuf.byteOffset + fileBuf.byteLength);
      const psd = Psd.parse(arrayBuffer);
      const compositeData = await psd.composite(true, true);
      const rgba = Buffer.from(compositeData.buffer, compositeData.byteOffset, compositeData.byteLength);
      const pngBuffer = await sharp(rgba, {
        raw: { width: psd.width, height: psd.height, channels: 4 },
      })
        .png({ compressionLevel: 4 })
        .toBuffer();

      const psdLayers: PsdLayerInfo[] = [];
      let layerId = 1;
      const walkNodes = (nodes: any[], depth: number) => {
        for (const node of nodes || []) {
          const isGroup = node.type === 'Group';
          psdLayers.push({
            id: layerId++,
            name: node.name || (isGroup ? '图层组' : '图层'),
            type: isGroup ? 'group' : 'layer',
            width: node.width || 0,
            height: node.height || 0,
            left: node.left || 0,
            top: node.top || 0,
            opacity: typeof node.opacity === 'number' ? Math.round((node.opacity / 255) * 100) : 100,
            isHidden: Boolean(node.isHidden),
            depth,
          });
          if (node.children && node.children.length > 0) {
            walkNodes(node.children, depth + 1);
          }
        }
      };
      walkNodes(psd.children, 0);

      return {
        pngBuffer,
        width: psd.width,
        height: psd.height,
        pageCount: 1,
        formatLabel: ext === '.psb' ? 'PSB (大型文档)' : 'PSD (Photoshop)',
        psdLayers,
        channels: psd.channelCount,
        space: String(psd.colorMode || 'RGB'),
      };
    } catch {
      // Fallback for flattened Background-only PSDs or non-standard layer sections
      const fb = decodePsdCompositeFallback(fileBuf);
      if (fb) {
        const pngBuffer = await sharp(fb.rgba, {
          raw: { width: fb.width, height: fb.height, channels: 4 },
        })
          .png({ compressionLevel: 4 })
          .toBuffer();
        return {
          pngBuffer,
          width: fb.width,
          height: fb.height,
          pageCount: 1,
          formatLabel: 'PSD (Photoshop 合并画布)',
          channels: fb.channels,
          space: fb.colorModeName,
        };
      }
      const thumb = extractPsdEmbeddedThumbnail(fileBuf);
      if (thumb) {
        const meta = await sharp(thumb).metadata();
        const pngBuffer = await sharp(thumb).png().toBuffer();
        return {
          pngBuffer,
          width: meta.width || 0,
          height: meta.height || 0,
          pageCount: 1,
          formatLabel: 'PSD (内嵌预览)',
        };
      }
      throw new Error('无法解码此 PSD 文件');
    }
  }

  if (ext === '.tif' || ext === '.tiff') {
    try {
      const ifds = UTIF.decode(fileBuf);
      if (ifds && ifds.length > 0) {
        const idx = Math.max(0, Math.min(pageIndex, ifds.length - 1));
        UTIF.decodeImage(fileBuf, ifds[idx]);
        const rgba = Buffer.from(UTIF.toRGBA8(ifds[idx]));
        const width = ifds[idx].width;
        const height = ifds[idx].height;
        const pngBuffer = await sharp(rgba, {
          raw: { width, height, channels: 4 },
        })
          .png({ compressionLevel: 4 })
          .toBuffer();
        return {
          pngBuffer,
          width,
          height,
          pageCount: ifds.length,
          formatLabel: 'TIFF',
          channels: 4,
          space: 'srgb',
        };
      }
    } catch {
      // Fallback to sharp
    }
    const meta = await sharp(filePath, { page: pageIndex }).metadata();
    const pngBuffer = await sharp(filePath, { page: pageIndex }).png({ compressionLevel: 4 }).toBuffer();
    return {
      pngBuffer,
      width: meta.width || 0,
      height: meta.height || 0,
      pageCount: meta.pages || 1,
      formatLabel: 'TIFF',
      channels: meta.channels,
      space: meta.space,
    };
  }

  if (ext === '.tga') {
    const decoded = decodeTga(fileBuf);
    const pngBuffer = await sharp(decoded.rgba, {
      raw: { width: decoded.width, height: decoded.height, channels: 4 },
    })
      .png({ compressionLevel: 4 })
      .toBuffer();
    return {
      pngBuffer,
      width: decoded.width,
      height: decoded.height,
      pageCount: 1,
      formatLabel: 'TGA',
      channels: 4,
      space: 'srgb',
    };
  }

  // Fallback using sharp for anything else (jpg, png, webp, gif, avif, svg, etc.)
  const s = sharp(filePath, { animated: false, page: pageIndex });
  const meta = await s.metadata();
  const pngBuffer = await s.png({ compressionLevel: 4 }).toBuffer();
  return {
    pngBuffer,
    width: meta.width || 0,
    height: meta.height || 0,
    pageCount: meta.pages || 1,
    formatLabel: (meta.format || ext.replace('.', '')).toUpperCase(),
    channels: meta.channels,
    space: meta.space,
  };
}

function extractExifData(filePath: string, ext: string): Record<string, string | number> | undefined {
  if (ext !== '.jpg' && ext !== '.jpeg' && ext !== '.jpe' && ext !== '.jfif') return undefined;
  try {
    const fd = fs.openSync(filePath, 'r');
    let bytesRead = 0;
    const slice = Buffer.alloc(65536);
    try {
      bytesRead = fs.readSync(fd, slice, 0, slice.length, 0);
    } finally {
      fs.closeSync(fd);
    }
    const parser = exifParser.create(slice.subarray(0, bytesRead));
    const parsed = parser.parse();
    const tags = parsed.tags || {};
    const out: Record<string, string | number> = {};
    if (tags.Make) out['相机品牌'] = String(tags.Make).trim();
    if (tags.Model) out['相机型号'] = String(tags.Model).trim();
    if (tags.LensModel) out['镜头型号'] = String(tags.LensModel).trim();
    if (tags.ExposureTime) {
      out['曝光时间'] = tags.ExposureTime < 1 ? `1/${Math.round(1 / tags.ExposureTime)}s` : `${tags.ExposureTime}s`;
    }
    if (tags.FNumber) out['光圈'] = `f/${tags.FNumber}`;
    if (tags.ISO) out['ISO'] = tags.ISO;
    if (tags.FocalLength) out['焦距'] = `${tags.FocalLength} mm`;
    if (tags.DateTimeOriginal) {
      out['拍摄时间'] = new Date(tags.DateTimeOriginal * 1000).toLocaleString('zh-CN');
    }
    if (tags.GPSLatitude && tags.GPSLongitude) {
      out['GPS 坐标'] = `${Number(tags.GPSLatitude).toFixed(5)}, ${Number(tags.GPSLongitude).toFixed(5)}`;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  } catch {
    return undefined;
  }
}

function getCacheFilePath(filePath: string, tag: string, ext = '.png'): string {
  const stat = fs.statSync(filePath);
  const hash = crypto
    .createHash('md5')
    .update(`${filePath}|${stat.mtimeMs}|${stat.size}|${tag}`)
    .digest('hex');
  return path.join(cacheDir, `${hash}${ext}`);
}

export async function loadImage(filePath: string, pageIndex = 0): Promise<LoadedImageResult> {
  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const fileName = path.basename(filePath);

  // 1. PDF and Adobe Illustrator (.ai) / EPS
  if (ext === '.pdf' || ext === '.ai' || ext === '.eps') {
    const fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(4096);
    let bytesRead = 0;
    try {
      bytesRead = fs.readSync(fd, head, 0, head.length, 0);
    } finally {
      fs.closeSync(fd);
    }

    if (ext === '.pdf' || bufferHasPdfHeader(head.subarray(0, bytesRead))) {
      return {
        kind: 'pdf',
        displayUrl: makeMediaUrl(filePath),
        filePath,
        pageIndex,
        pageCount: 1, // Updated by pdfjs-dist in renderer
        isAiFile: ext === '.ai',
        metadata: {
          filePath,
          fileName,
          ext,
          format: ext === '.ai' ? 'Adobe Illustrator (AI / PDF矢量)' : 'PDF 文档',
          fileSize: stat.size,
          mtime: stat.mtimeMs,
          birthtime: stat.birthtimeMs,
          width: 0,
          height: 0,
        },
      };
    }

    // Legacy AI/EPS without PDF compatibility stream — try embedded preview
    const fullBuf = fs.readFileSync(filePath);
    const embeddedJpg = extractEmbeddedJpeg(fullBuf);
    if (embeddedJpg) {
      const cached = getCacheFilePath(filePath, 'preview', '.jpg');
      fs.writeFileSync(cached, embeddedJpg);
      const meta = await sharp(embeddedJpg).metadata();
      return {
        kind: 'raster',
        displayUrl: makeMediaUrl(cached),
        filePath,
        pageIndex: 0,
        pageCount: 1,
        isAiFile: ext === '.ai',
        warning: '此 AI/EPS 文件未开启「创建 PDF 兼容文件」，当前显示为内嵌预览图。',
        metadata: {
          filePath,
          fileName,
          ext,
          format: ext === '.ai' ? 'AI (旧版内嵌预览)' : 'EPS (内嵌预览)',
          fileSize: stat.size,
          mtime: stat.mtimeMs,
          birthtime: stat.birthtimeMs,
          width: meta.width || 0,
          height: meta.height || 0,
        },
      };
    }

    throw new Error('该 AI/EPS 文件不包含 PDF 兼容流或内嵌预览图，请在 Illustrator 中保存时勾选「创建 PDF 兼容文件」。');
  }

  // 2. Native browser formats (JPG, PNG, WebP, GIF, BMP, ICO, AVIF, SVG)
  if (NATIVE_BROWSER_EXTENSIONS.has(ext)) {
    let width = 0;
    let height = 0;
    let channels: number | undefined;
    let space: string | undefined;
    let density: number | undefined;
    let hasAlpha: boolean | undefined;
    let isAnimated = false;
    let pages = 1;
    let format = ext.replace('.', '').toUpperCase();

    try {
      if (ext === '.ico') {
        const buf = fs.readFileSync(filePath);
        if (buf.length >= 10) {
          width = buf[6] === 0 ? 256 : buf[6];
          height = buf[7] === 0 ? 256 : buf[7];
        }
      } else if (ext === '.bmp') {
        const buf = fs.readFileSync(filePath);
        if (buf.length >= 26 && buf[0] === 0x42 && buf[1] === 0x4d) {
          width = Math.abs(buf.readInt32LE(18));
          height = Math.abs(buf.readInt32LE(22));
        }
      } else {
        const meta = await sharp(filePath, { animated: true }).metadata();
        width = meta.width || 0;
        height = meta.pageHeight || meta.height || 0;
        channels = meta.channels;
        space = meta.space;
        density = meta.density;
        hasAlpha = meta.hasAlpha;
        pages = meta.pages || 1;
        isAnimated = pages > 1;
        if (meta.format) format = meta.format.toUpperCase();
      }
    } catch {
      // Browser will still decode and update naturalWidth/naturalHeight
    }

    return {
      kind: ext === '.svg' ? 'svg' : 'raster',
      displayUrl: makeMediaUrl(filePath),
      filePath,
      pageIndex: 0,
      pageCount: 1,
      metadata: {
        filePath,
        fileName,
        ext,
        format: ext === '.svg' ? 'SVG (矢量图)' : isAnimated ? `${format} (动图 ${pages}帧)` : format,
        fileSize: stat.size,
        mtime: stat.mtimeMs,
        birthtime: stat.birthtimeMs,
        width,
        height,
        channels,
        space,
        density,
        hasAlpha,
        isAnimated,
        pages,
        exif: extractExifData(filePath, ext),
      },
    };
  }

  // 3. Decoded pro/extended formats (HEIC, HEIF, PSD, PSB, TIFF, TGA)
  const cacheKey = `decoded_p${pageIndex}`;
  const cachedPng = getCacheFilePath(filePath, cacheKey, '.png');
  const cachedMeta = getCacheFilePath(filePath, cacheKey, '.json');

  if (fs.existsSync(cachedPng) && fs.existsSync(cachedMeta)) {
    try {
      const saved = JSON.parse(fs.readFileSync(cachedMeta, 'utf-8'));
      return {
        kind: 'raster',
        displayUrl: makeMediaUrl(cachedPng),
        filePath,
        pageIndex,
        pageCount: saved.pageCount || 1,
        metadata: {
          ...saved.metadata,
          filePath,
          fileName,
          fileSize: stat.size,
          mtime: stat.mtimeMs,
        },
      };
    } catch {
      // Re-decode on corrupted cache
    }
  }

  const decoded = await decodeToPngBuffer(filePath, pageIndex);
  fs.writeFileSync(cachedPng, decoded.pngBuffer);

  const metadata: ImageMetadata = {
    filePath,
    fileName,
    ext,
    format: decoded.formatLabel,
    fileSize: stat.size,
    mtime: stat.mtimeMs,
    birthtime: stat.birthtimeMs,
    width: decoded.width,
    height: decoded.height,
    channels: decoded.channels,
    space: decoded.space,
    pages: decoded.pageCount,
    psdLayers: decoded.psdLayers,
  };

  fs.writeFileSync(cachedMeta, JSON.stringify({ pageCount: decoded.pageCount, metadata }), 'utf-8');

  return {
    kind: 'raster',
    displayUrl: makeMediaUrl(cachedPng),
    filePath,
    pageIndex,
    pageCount: decoded.pageCount,
    metadata,
  };
}

/**
 * Fast thumbnail generator with disk caching
 */
export async function getThumbnail(filePath: string, size = 180): Promise<string | null> {
  const inflightKey = `${filePath}|${size}`;
  const existing = inFlightThumbs.get(inflightKey);
  if (existing) return existing;

  const task = generateThumbnailInternal(filePath, size).finally(() => {
    inFlightThumbs.delete(inflightKey);
  });
  inFlightThumbs.set(inflightKey, task);
  return task;
}

async function generateThumbnailInternal(filePath: string, size = 180): Promise<string | null> {
  try {
    const ext = path.extname(filePath).toLowerCase();
    // PDF thumbnails are rendered directly via pdfjs-dist in renderer — never read entire PDF here!
    if (ext === '.pdf') return null;

    const cachedThumb = getCacheFilePath(filePath, `thumb_${size}`, '.webp');
    if (fs.existsSync(cachedThumb)) {
      return makeMediaUrl(cachedThumb);
    }

    if (ext === '.ai' || ext === '.eps') {
      const buf = fs.readFileSync(filePath);
      const jpg = extractEmbeddedJpeg(buf);
      if (jpg) {
        await sharp(jpg)
          .resize(size, size, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 78 })
          .toFile(cachedThumb);
        return makeMediaUrl(cachedThumb);
      }
      return null;
    }

    if (ext === '.psd' || ext === '.psb') {
      const buf = fs.readFileSync(filePath);
      const embedded = extractPsdEmbeddedThumbnail(buf);
      if (embedded) {
        await sharp(embedded)
          .resize(size, size, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 })
          .toFile(cachedThumb);
        return makeMediaUrl(cachedThumb);
      }
      const decoded = await decodeToPngBuffer(filePath, 0);
      await sharp(decoded.pngBuffer)
        .resize(size, size, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(cachedThumb);
      return makeMediaUrl(cachedThumb);
    }

    if (ext === '.heic' || ext === '.heif' || ext === '.tga' || ext === '.tif' || ext === '.tiff') {
      const decoded = await decodeToPngBuffer(filePath, 0);
      await sharp(decoded.pngBuffer)
        .resize(size, size, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(cachedThumb);
      return makeMediaUrl(cachedThumb);
    }

    if (ext === '.bmp' || ext === '.ico') {
      // Browser handles directly
      return makeMediaUrl(filePath);
    }

    // Standard formats via sharp
    await sharp(filePath, { animated: false })
      .rotate()
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(cachedThumb);

    return makeMediaUrl(cachedThumb);
  } catch {
    return null;
  }
}

// ---------- Encoders for BMP, ICO, PDF ----------

function encodeBmp32(rgba: Buffer, width: number, height: number): Buffer {
  const rowSize = width * 4;
  const pixelDataSize = rowSize * height;
  const fileSize = 54 + pixelDataSize;
  const buf = Buffer.alloc(fileSize);

  buf.write('BM', 0);
  buf.writeUInt32LE(fileSize, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14); // DIB header size
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(-height, 22); // Top-down bitmap
  buf.writeUInt16LE(1, 26); // Color planes
  buf.writeUInt16LE(32, 28); // 32-bit BGRA
  buf.writeUInt32LE(0, 30); // BI_RGB
  buf.writeUInt32LE(pixelDataSize, 34);

  let dst = 54;
  for (let i = 0; i < rgba.length; i += 4) {
    buf[dst++] = rgba[i + 2]; // B
    buf[dst++] = rgba[i + 1]; // G
    buf[dst++] = rgba[i]; // R
    buf[dst++] = rgba[i + 3]; // A
  }
  return buf;
}

async function encodeIco(sourceSharp: sharp.Sharp): Promise<Buffer> {
  // Embed a crisp 256x256 PNG inside a valid Windows ICO container
  const png256 = await sourceSharp
    .clone()
    .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  const header = Buffer.alloc(6 + 16);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(1, 4); // 1 image
  header[6] = 0; // 256 width
  header[7] = 0; // 256 height
  header[8] = 0; // Palette
  header[9] = 0; // Reserved
  header.writeUInt16LE(1, 10); // Planes
  header.writeUInt16LE(32, 12); // BPP
  header.writeUInt32LE(png256.length, 14);
  header.writeUInt32LE(22, 18); // Offset

  return Buffer.concat([header, png256]);
}

export async function convertImage(options: ConvertOptions): Promise<{
  outputPath: string;
  width: number;
  height: number;
  size: number;
}> {
  let inputBuffer: Buffer;
  const ext = path.extname(options.inputPath).toLowerCase();

  if (options.inputDataUrl) {
    const base64 = options.inputDataUrl.replace(/^data:image\/\w+;base64,/, '');
    inputBuffer = Buffer.from(base64, 'base64');
  } else if (
    ext === '.heic' ||
    ext === '.heif' ||
    ext === '.psd' ||
    ext === '.psb' ||
    ext === '.tif' ||
    ext === '.tiff' ||
    ext === '.tga'
  ) {
    const decoded = await decodeToPngBuffer(options.inputPath, options.pageIndex || 0);
    inputBuffer = decoded.pngBuffer;
  } else {
    inputBuffer = fs.readFileSync(options.inputPath);
  }

  let pipeline = sharp(inputBuffer, { animated: false }).rotate();
  const meta = await pipeline.metadata();
  const srcW = meta.width || 1;
  const srcH = meta.height || 1;

  // Resize handling
  if (options.resizeMode === 'percent' && options.percent && options.percent !== 100) {
    const targetW = Math.max(1, Math.round((srcW * options.percent) / 100));
    const targetH = Math.max(1, Math.round((srcH * options.percent) / 100));
    pipeline = pipeline.resize(targetW, targetH, {
      fit: 'fill',
      kernel: options.kernel || 'lanczos3',
    });
  } else if (options.resizeMode === 'pixels' && (options.width || options.height)) {
    pipeline = pipeline.resize(options.width || null, options.height || null, {
      fit: options.keepAspectRatio === false ? 'fill' : 'inside',
      kernel: options.kernel || 'lanczos3',
    });
  }

  if (options.dpi && options.dpi > 0) {
    pipeline = pipeline.withMetadata({ density: options.dpi });
  } else if (!options.stripMetadata) {
    pipeline = pipeline.keepMetadata();
  }

  const quality = Math.max(1, Math.min(100, options.quality ?? 90));
  fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });

  let outWidth = srcW;
  let outHeight = srcH;

  if (options.format === 'bmp') {
    const { data, info } = await pipeline.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const bmp = encodeBmp32(data, info.width, info.height);
    fs.writeFileSync(options.outputPath, bmp);
    outWidth = info.width;
    outHeight = info.height;
  } else if (options.format === 'ico') {
    const ico = await encodeIco(pipeline);
    fs.writeFileSync(options.outputPath, ico);
    outWidth = 256;
    outHeight = 256;
  } else if (options.format === 'pdf') {
    const { data, info } = await pipeline.png().toBuffer({ resolveWithObject: true });
    const pdfDoc = await PDFDocument.create();
    const img = await pdfDoc.embedPng(data);
    const page = pdfDoc.addPage([info.width, info.height]);
    page.drawImage(img, { x: 0, y: 0, width: info.width, height: info.height });
    const pdfBytes = await pdfDoc.save();
    fs.writeFileSync(options.outputPath, Buffer.from(pdfBytes));
    outWidth = info.width;
    outHeight = info.height;
  } else {
    let outPipeline = pipeline;
    if (options.format === 'jpeg') {
      outPipeline = outPipeline.flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true });
    } else if (options.format === 'png') {
      outPipeline = outPipeline.png({ compressionLevel: 6 });
    } else if (options.format === 'webp') {
      outPipeline = outPipeline.webp({ quality });
    } else if (options.format === 'avif') {
      outPipeline = outPipeline.avif({ quality });
    } else if (options.format === 'tiff') {
      outPipeline = outPipeline.tiff({ quality, compression: 'lzw' });
    }
    const info = await outPipeline.toFile(options.outputPath);
    outWidth = info.width;
    outHeight = info.height;
  }

  const outStat = fs.statSync(options.outputPath);
  return {
    outputPath: options.outputPath,
    width: outWidth,
    height: outHeight,
    size: outStat.size,
  };
}

export async function saveDataUrlToFile(dataUrl: string, outputPath: string): Promise<{ size: number }> {
  const base64 = dataUrl.replace(/^data:image\/[\w+.-]+;base64,/, '');
  const pngBuf = Buffer.from(base64, 'base64');
  const ext = path.extname(outputPath).toLowerCase();

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  if (ext === '.jpg' || ext === '.jpeg') {
    await sharp(pngBuf).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toFile(outputPath);
  } else if (ext === '.webp') {
    await sharp(pngBuf).webp({ quality: 92 }).toFile(outputPath);
  } else if (ext === '.bmp') {
    const { data, info } = await sharp(pngBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    fs.writeFileSync(outputPath, encodeBmp32(data, info.width, info.height));
  } else {
    fs.writeFileSync(outputPath, pngBuf);
  }
  return { size: fs.statSync(outputPath).size };
}

/**
 * Compress image to stay within a target file size (KB) using binary search on quality + optional gentle downscale
 */
export async function compressToTargetSize(options: {
  inputPath: string;
  inputDataUrl?: string;
  outputPath: string;
  format: 'jpeg' | 'webp' | 'avif';
  targetSizeKb: number;
  allowDownscale?: boolean;
}): Promise<{
  outputPath: string;
  width: number;
  height: number;
  size: number;
  finalQuality: number;
  scaleApplied: number;
}> {
  const targetBytes = Math.max(10 * 1024, Math.round(options.targetSizeKb * 1024));
  let inputBuffer: Buffer;
  const ext = path.extname(options.inputPath).toLowerCase();

  if (options.inputDataUrl) {
    inputBuffer = Buffer.from(options.inputDataUrl.replace(/^data:image\/[\w+.-]+;base64,/, ''), 'base64');
  } else if (['.heic', '.heif', '.psd', '.psb', '.tif', '.tiff', '.tga'].includes(ext)) {
    inputBuffer = (await decodeToPngBuffer(options.inputPath, 0)).pngBuffer;
  } else {
    inputBuffer = fs.readFileSync(options.inputPath);
  }

  const baseMeta = await sharp(inputBuffer, { animated: false }).metadata();
  const origW = baseMeta.width || 800;
  const origH = baseMeta.height || 600;

  const encode = async (scale: number, q: number): Promise<{ buf: Buffer; w: number; h: number }> => {
    let p = sharp(inputBuffer, { animated: false }).rotate();
    const tw = Math.max(16, Math.round(origW * scale));
    if (scale < 0.999) {
      p = p.resize({ width: tw, kernel: 'lanczos3' });
    }
    if (options.format === 'jpeg') {
      p = p.flatten({ background: '#ffffff' }).jpeg({ quality: q, mozjpeg: true });
    } else if (options.format === 'webp') {
      p = p.webp({ quality: q });
    } else {
      p = p.avif({ quality: q });
    }
    const { data, info } = await p.toBuffer({ resolveWithObject: true });
    return { buf: data, w: info.width, h: info.height };
  };

  const scales = options.allowDownscale === false ? [1] : [1, 0.85, 0.72, 0.6, 0.48, 0.36, 0.25];
  let best: { buf: Buffer; w: number; h: number; q: number; scale: number } | null = null;

  for (const scale of scales) {
    // Check max quality first
    const highTest = await encode(scale, 94);
    if (highTest.buf.length <= targetBytes) {
      best = { ...highTest, q: 94, scale };
      break;
    }

    // Check min quality at this scale
    const minQ = 18;
    const lowTest = await encode(scale, minQ);
    if (lowTest.buf.length > targetBytes) {
      best = { ...lowTest, q: minQ, scale };
      continue; // Try next smaller scale
    }

    // Binary search [minQ, 94] for highest quality <= targetBytes
    let lo = minQ;
    let hi = 94;
    let found = { ...lowTest, q: minQ, scale };
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const res = await encode(scale, mid);
      if (res.buf.length <= targetBytes) {
        found = { ...res, q: mid, scale };
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    best = found;
    break;
  }

  if (!best) throw new Error('目标体积压缩失败');
  fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });
  fs.writeFileSync(options.outputPath, best.buf);
  return {
    outputPath: options.outputPath,
    width: best.w,
    height: best.h,
    size: best.buf.length,
    finalQuality: best.q,
    scaleApplied: best.scale,
  };
}

async function compositeAgPsdLayersToBuffer(
  parsed: ParsedPsdCacheEntry,
  hiddenLayerIds: number[]
): Promise<Buffer> {
  const psd = parsed.psd;
  const hiddenSet = new Set(hiddenLayerIds);
  const visibleLayers: any[] = [];

  // Walk top-to-bottom matching exact ID assignment in parseAgPsdCached, tracking group visibility
  let nextId = 1;
  const walk = (nodes: any[] | undefined, parentHidden: boolean) => {
    if (!nodes || !nodes.length) return;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      const myId = nextId++;
      const isHidden = parentHidden || hiddenSet.has(myId);
      if (Array.isArray(node.children)) {
        walk(node.children, isHidden);
      } else if (!isHidden && node.imageData?.data && node.imageData.width > 0 && node.imageData.height > 0) {
        visibleLayers.push(node);
      }
    }
  };
  walk(psd.children, false);

  // Composite bottom-to-top
  visibleLayers.reverse();
  const overlays: sharp.OverlayOptions[] = [];

  for (const layer of visibleLayers) {
    try {
      const imgData = layer.imageData;
      const lw: number = imgData.width;
      const lh: number = imgData.height;
      const rgba = Buffer.from(imgData.data.buffer, imgData.data.byteOffset, imgData.data.byteLength);
      const opacity = typeof layer.opacity === 'number' ? layer.opacity : 1;
      if (opacity < 0.999) {
        const copy = Buffer.from(rgba);
        for (let i = 3; i < copy.length; i += 4) {
          copy[i] = Math.round(copy[i] * opacity);
        }
        rgba.set(copy);
      }

      const lx = Math.round(layer.left || 0);
      const ly = Math.round(layer.top || 0);
      const clipLeft = Math.max(0, -lx);
      const clipTop = Math.max(0, -ly);
      const dstLeft = Math.max(0, lx);
      const dstTop = Math.max(0, ly);
      const visW = Math.min(lw - clipLeft, psd.width - dstLeft);
      const visH = Math.min(lh - clipTop, psd.height - dstTop);
      if (visW <= 0 || visH <= 0) continue;

      let layerPipe = sharp(rgba, { raw: { width: lw, height: lh, channels: 4 } });
      if (clipLeft > 0 || clipTop > 0 || visW < lw || visH < lh) {
        layerPipe = layerPipe.extract({ left: clipLeft, top: clipTop, width: visW, height: visH });
      }
      const pngBuf = await layerPipe.png({ compressionLevel: 2 }).toBuffer();
      overlays.push({ input: pngBuf, left: dstLeft, top: dstTop });
    } catch {
      // Skip non-pixel/adjustment layer
    }
  }

  let base = sharp({
    create: { width: psd.width, height: psd.height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  });
  if (overlays.length > 0) {
    base = base.composite(overlays);
  }
  return base.png({ compressionLevel: 3 }).toBuffer();
}

/**
 * Re-composite a PSD file with custom hidden layer IDs (live layer toggle & solo!)
 */
export async function renderPsdWithHiddenLayers(
  filePath: string,
  hiddenLayerIds: number[]
): Promise<{ displayUrl: string; width: number; height: number }> {
  const tag = `psd_layers_${[...hiddenLayerIds].sort((a, b) => a - b).join('_') || 'all'}`;
  const outPng = getCacheFilePath(filePath, tag, '.png');

  try {
    const parsed = parseAgPsdCached(filePath);
    if (!fs.existsSync(outPng)) {
      const buf = await compositeAgPsdLayersToBuffer(parsed, hiddenLayerIds);
      fs.writeFileSync(outPng, buf);
    }
    return {
      displayUrl: makeMediaUrl(outPng),
      width: parsed.psd.width,
      height: parsed.psd.height,
    };
  } catch {
    // Fallback to @webtoon/psd
    const fileBuf = fs.readFileSync(filePath);
    const Psd = await getPsdParser();
    const ab = fileBuf.buffer.slice(fileBuf.byteOffset, fileBuf.byteOffset + fileBuf.byteLength);
    const psd = Psd.parse(ab);
    const hiddenSet = new Set(hiddenLayerIds);
    const visibleLayers: any[] = [];
    let layerId = 1;
    const walk = (nodes: any[], parentHidden: boolean) => {
      for (const node of nodes || []) {
        const myId = layerId++;
        const isHidden = parentHidden || hiddenSet.has(myId);
        if (node.type === 'Group') {
          if (node.children?.length) walk(node.children, isHidden);
        } else if (!isHidden && node.width > 0 && node.height > 0) {
          visibleLayers.push(node);
        }
      }
    };
    walk(psd.children, false);
    visibleLayers.reverse();
    const overlays: sharp.OverlayOptions[] = [];
    for (const layer of visibleLayers) {
      try {
        const comp = await layer.composite(true, true);
        if (!comp || !comp.length) continue;
        const rgba = Buffer.from(comp.buffer, comp.byteOffset, comp.byteLength);
        const lx = Math.round(layer.left || 0);
        const ly = Math.round(layer.top || 0);
        const clipLeft = Math.max(0, -lx);
        const clipTop = Math.max(0, -ly);
        const dstLeft = Math.max(0, lx);
        const dstTop = Math.max(0, ly);
        const visW = Math.min(layer.width - clipLeft, psd.width - dstLeft);
        const visH = Math.min(layer.height - clipTop, psd.height - dstTop);
        if (visW <= 0 || visH <= 0) continue;
        let lp = sharp(rgba, { raw: { width: layer.width, height: layer.height, channels: 4 } });
        if (clipLeft > 0 || clipTop > 0 || visW < layer.width || visH < layer.height) {
          lp = lp.extract({ left: clipLeft, top: clipTop, width: visW, height: visH });
        }
        overlays.push({ input: await lp.png({ compressionLevel: 2 }).toBuffer(), left: dstLeft, top: dstTop });
      } catch {
        // skip
      }
    }
    let base = sharp({
      create: { width: psd.width, height: psd.height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    });
    if (overlays.length > 0) base = base.composite(overlays);
    await base.png({ compressionLevel: 3 }).toFile(outPng);
    return { displayUrl: makeMediaUrl(outPng), width: psd.width, height: psd.height };
  }
}

/**
 * Export a single PSD layer by ID to a transparent PNG file
 */
export async function exportPsdLayer(
  filePath: string,
  targetLayerId: number,
  outputPath: string
): Promise<{ outputPath: string; width: number; height: number; size: number }> {
  const parsed = parseAgPsdCached(filePath);
  const found = parsed.layerNodesById.get(targetLayerId);
  if (!found || Array.isArray(found.children) || !found.imageData?.data || !found.imageData.width || !found.imageData.height) {
    throw new Error('该图层不包含可导出的像素图像（可能是图层组、空图层或调整图层）');
  }
  const rgba = Buffer.from(
    found.imageData.data.buffer,
    found.imageData.data.byteOffset,
    found.imageData.data.byteLength
  );
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await sharp(rgba, { raw: { width: found.imageData.width, height: found.imageData.height, channels: 4 } })
    .png()
    .toFile(outputPath);

  return {
    outputPath,
    width: found.imageData.width,
    height: found.imageData.height,
    size: fs.statSync(outputPath).size,
  };
}

/**
 * Extract animated GIF / animated WebP frames for step-by-step playback control
 */
export async function getAnimatedFrames(filePath: string): Promise<{
  frames: Array<{ url: string; delay: number }>;
  totalFrames: number;
  width: number;
  height: number;
}> {
  const meta = await sharp(filePath, { animated: true }).metadata();
  const totalFrames = meta.pages || 1;
  const maxExtract = Math.min(totalFrames, 120);
  const delays = meta.delay || [];
  const stat = fs.statSync(filePath);
  const hash = crypto.createHash('md5').update(`${filePath}|${stat.mtimeMs}|${stat.size}`).digest('hex');
  const frameDir = path.join(cacheDir, `anim_${hash}`);
  fs.mkdirSync(frameDir, { recursive: true });

  const frames: Array<{ url: string; delay: number }> = [];
  for (let i = 0; i < maxExtract; i++) {
    const outPng = path.join(frameDir, `f_${String(i).padStart(4, '0')}.png`);
    if (!fs.existsSync(outPng)) {
      await sharp(filePath, { page: i }).png({ compressionLevel: 3 }).toFile(outPng);
    }
    frames.push({
      url: makeMediaUrl(outPng),
      delay: Math.max(20, delays[i] || 100),
    });
  }

  return {
    frames,
    totalFrames,
    width: meta.width || 0,
    height: meta.pageHeight || meta.height || 0,
  };
}

/**
 * Export ALL frames of an animated GIF / WebP into a chosen directory
 */
export async function exportAnimatedFrames(
  filePath: string,
  outputDir: string
): Promise<{ count: number; outputDir: string }> {
  const meta = await sharp(filePath, { animated: true }).metadata();
  const totalFrames = meta.pages || 1;
  const baseName = path.basename(filePath, path.extname(filePath));
  fs.mkdirSync(outputDir, { recursive: true });

  for (let i = 0; i < totalFrames; i++) {
    const outFile = path.join(outputDir, `${baseName}_frame_${String(i + 1).padStart(3, '0')}.png`);
    await sharp(filePath, { page: i }).png().toFile(outFile);
  }
  return { count: totalFrames, outputDir };
}

/**
 * Merge multiple image files into a single multi-page PDF document
 */
export async function mergeImagesToPdf(options: {
  filePaths: string[];
  outputPath: string;
  pageMode: 'fit-image' | 'a4-portrait' | 'a4-landscape';
  margin?: number;
}): Promise<{ outputPath: string; pageCount: number; size: number }> {
  if (!options.filePaths.length) throw new Error('请至少选择一张图片');
  const pdfDoc = await PDFDocument.create();
  const margin = Math.max(0, options.margin ?? 20);

  for (const fp of options.filePaths) {
    const ext = path.extname(fp).toLowerCase();
    let pngBuf: Buffer;
    if (['.heic', '.heif', '.psd', '.psb', '.tif', '.tiff', '.tga'].includes(ext)) {
      pngBuf = (await decodeToPngBuffer(fp, 0)).pngBuffer;
    } else {
      pngBuf = await sharp(fp, { animated: false }).rotate().png().toBuffer();
    }

    const embedded = await pdfDoc.embedPng(pngBuf);
    const iw = embedded.width;
    const ih = embedded.height;

    if (options.pageMode === 'fit-image') {
      const page = pdfDoc.addPage([iw, ih]);
      page.drawImage(embedded, { x: 0, y: 0, width: iw, height: ih });
    } else {
      const pageW = options.pageMode === 'a4-portrait' ? 595.28 : 841.89;
      const pageH = options.pageMode === 'a4-portrait' ? 841.89 : 595.28;
      const availW = Math.max(20, pageW - margin * 2);
      const availH = Math.max(20, pageH - margin * 2);
      const scale = Math.min(availW / iw, availH / ih);
      const drawW = iw * scale;
      const drawH = ih * scale;
      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawImage(embedded, {
        x: (pageW - drawW) / 2,
        y: (pageH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
  }

  fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });
  const bytes = await pdfDoc.save();
  fs.writeFileSync(options.outputPath, Buffer.from(bytes));
  return {
    outputPath: options.outputPath,
    pageCount: pdfDoc.getPageCount(),
    size: fs.statSync(options.outputPath).size,
  };
}
