import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import sharp from 'sharp';
import { decodeToPngBuffer } from './imageService';
import { getUnpackedAppRoot } from './shellService';

// eslint-disable-next-line @typescript-eslint/no-implied-eval
const nativeDynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string
) => Promise<any>;

let paddleOcrInstance: any = null;
let paddleInitPromise: Promise<any> | null = null;

export function cleanupStaleOcrTempFiles(): void {
  try {
    const tempDir = path.join(os.tmpdir(), 'kantu-pro-ocr');
    if (!fs.existsSync(tempDir)) return;
    const cutoff = Date.now() - 60 * 60 * 1000;
    for (const name of fs.readdirSync(tempDir)) {
      if (!name.startsWith('ocr_') && !name.startsWith('paddle_')) continue;
      if (!name.endsWith('.png')) continue;
      const full = path.join(tempDir, name);
      try {
        const st = fs.statSync(full);
        if (st.isFile() && st.mtimeMs < cutoff) {
          fs.unlinkSync(full);
        }
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

async function getPaddleOcrInstance(): Promise<any> {
  if (paddleOcrInstance) return paddleOcrInstance;
  if (!paddleInitPromise) {
    paddleInitPromise = (async () => {
      const appRoot = getUnpackedAppRoot(path.resolve(__dirname, '..', '..'));
      const entry = path.join(appRoot, 'node_modules', '@gutenye', 'ocr-node', 'build', 'index.js');
      const mod = await nativeDynamicImport(pathToFileURL(entry).href);
      const Ocr = mod.default || mod;
      const inst = await Ocr.create();
      paddleOcrInstance = inst;
      return inst;
    })().catch((err) => {
      paddleInitPromise = null;
      throw err;
    });
  }
  return paddleInitPromise;
}

export interface OcrLineBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrResult {
  text: string;
  language: string;
  lines: OcrLineBox[];
  durationMs: number;
  preprocessUsed?: string;
}

export type OcrPreprocessMode = 'auto' | 'original' | 'document' | 'invert';

const OCR_PS_SCRIPT = `
param(
  [Parameter(Mandatory=$true)][string]$ImagePath,
  [string]$LanguageTag = "zh-Hans-CN"
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]

function Await-WinRT($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  return $netTask.GetAwaiter().GetResult()
}

[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null
[Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime] | Out-Null

$fs = [System.IO.File]::OpenRead($ImagePath)
$stream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)
$decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

$engine = $null
$usedLang = $LanguageTag
if ($LanguageTag -eq "auto") {
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($engine) { $usedLang = $engine.RecognizerLanguage.LanguageTag }
} else {
  $lang = New-Object Windows.Globalization.Language($LanguageTag)
  if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($lang)) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
  }
}

if (-not $engine) {
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($engine) { $usedLang = $engine.RecognizerLanguage.LanguageTag }
}
if (-not $engine) {
  $langs = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
  if ($langs.Count -gt 0) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($langs[0])
    $usedLang = $langs[0].LanguageTag
  }
}
if (-not $engine) {
  throw "No Windows OCR language packs available."
}

$ocrResult = Await-WinRT ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

$linesList = @()
foreach ($line in $ocrResult.Lines) {
  $minX = [double]::MaxValue
  $minY = [double]::MaxValue
  $maxX = 0.0
  $maxY = 0.0
  foreach ($w in $line.Words) {
    $r = $w.BoundingRect
    if ($r.X -lt $minX) { $minX = $r.X }
    if ($r.Y -lt $minY) { $minY = $r.Y }
    if (($r.X + $r.Width) -gt $maxX) { $maxX = $r.X + $r.Width }
    if (($r.Y + $r.Height) -gt $maxY) { $maxY = $r.Y + $r.Height }
  }
  if ($minX -eq [double]::MaxValue) { $minX = 0; $minY = 0 }
  $linesList += [PSCustomObject]@{
    text = $line.Text
    x = [Math]::Round($minX)
    y = [Math]::Round($minY)
    width = [Math]::Round($maxX - $minX)
    height = [Math]::Round($maxY - $minY)
  }
}

$payload = [PSCustomObject]@{
  language = $usedLang
  text = ($linesList | ForEach-Object { $_.text }) -join "\`n"
  lines = $linesList
}

$stream.Dispose()
$fs.Dispose()
$payload | ConvertTo-Json -Depth 4 -Compress
`;

function cleanCjkSpaces(input: string): string {
  // Remove WinRT's artificial spaces between CJK chars & CJK punctuation, while keeping spaces in English phrases
  let out = input;
  const cjk = '[\\u4e00-\\u9fff\\u3000-\\u303f\\uff00-\\uffef\\u2014\\u2018-\\u201f\\u3001-\\u3011]';
  out = out.replace(new RegExp(`(${cjk}) (?=${cjk})`, 'g'), '$1');
  out = out.replace(new RegExp(`(${cjk}) (?=[，。、；：？！（）【】《》“”‘’])`, 'g'), '$1');
  out = out.replace(new RegExp(`([，。、；：？！（）【】《》“”‘’]) (?=${cjk})`, 'g'), '$1');
  // Fix common WinRT zh-Hans-CN OCR artifacts on codes/numbers/dates:
  // 1) Hyphen between ASCII letters/digits misread as CJK "一"
  out = out.replace(/([A-Za-z0-9])\s*一\s*([A-Za-z0-9])/g, '$1-$2');
  // 2) Stray spaces inside numeric sequences / amounts / dates / IDs
  out = out.replace(/(\d)\s+(?=\d)/g, '$1');
  out = out.replace(/(\d)\s*([.,，。:/-])\s*(?=\d)/g, (_m, d, sep) => `${d}${sep === '，' ? ',' : sep === '。' ? '.' : sep}`);
  // 3) Stray space right after Chinese colon before number/word
  out = out.replace(/([：:])\s+(?=[0-9A-Za-z\u4e00-\u9fff])/g, '$1');
  return out.trim();
}

let scriptFilePath = '';

function ensureOcrScript(): string {
  const dir = path.join(os.tmpdir(), 'kantu-pro-ocr');
  fs.mkdirSync(dir, { recursive: true });
  scriptFilePath = path.join(dir, 'winrt-ocr-v3.ps1');
  if (!fs.existsSync(scriptFilePath)) {
    fs.writeFileSync(scriptFilePath, '\uFEFF' + OCR_PS_SCRIPT, 'utf-8');
  }
  return scriptFilePath;
}

function invokeWinRtOcr(pngPath: string, lang: string): Promise<{ language: string; lines: OcrLineBox[] }> {
  const psPath = ensureOcrScript();
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psPath, '-ImagePath', pngPath, '-LanguageTag', lang],
      { maxBuffer: 10 * 1024 * 1024, encoding: 'utf-8' },
      (err, out, stderr) => {
        if (err) {
          reject(new Error(stderr?.trim() || err.message));
          return;
        }
        const trimmed = out.trim();
        if (!trimmed) {
          resolve({ language: lang, lines: [] });
          return;
        }
        try {
          const parsed = JSON.parse(trimmed);
          const rawLines: OcrLineBox[] = Array.isArray(parsed.lines)
            ? parsed.lines
            : parsed.lines
            ? [parsed.lines]
            : [];
          resolve({ language: parsed.language || lang, lines: rawLines });
        } catch (e: any) {
          reject(new Error(`OCR 输出解析失败: ${e?.message || e}`));
        }
      }
    );
  });
}

function scoreOcrLines(lines: OcrLineBox[]): number {
  let score = 0;
  for (const l of lines) {
    const cleaned = cleanCjkSpaces(l.text || '');
    for (const ch of cleaned) {
      if (/[\u4e00-\u9fff]/.test(ch)) score += 2.2;
      else if (/[a-zA-Z0-9]/.test(ch)) score += 1.2;
      else if (/\S/.test(ch)) score += 0.4;
    }
  }
  return score;
}

interface PreparedVariant {
  label: string;
  filePath: string;
  scale: number;
  pad: number;
}

async function createPreprocessedVariant(
  rawInput: Buffer | string,
  tempDir: string,
  tag: string,
  variant: 'enhanced' | 'original' | 'document' | 'invert'
): Promise<PreparedVariant> {
  const meta = await sharp(rawInput, { animated: false }).metadata();
  const origW = meta.width || 800;
  const origH = meta.height || 600;
  const maxDim = Math.max(origW, origH);

  // Upscale small/medium images cleanly so Chinese glyphs have >=36px stroke clarity for WinRT OCR
  let scale = 1;
  if (variant !== 'original') {
    if (maxDim < 700) scale = 3;
    else if (maxDim < 1400) scale = 2;
    else if (maxDim < 2200) scale = 1.5;
  }
  // Cap at 3600px to stay fast and within WinRT SoftwareBitmap limits
  if (maxDim * scale > 3600) {
    scale = Math.max(1, 3600 / maxDim);
  }

  const pad = variant === 'original' ? 16 : 36;
  const targetW = Math.max(1, Math.round(origW * scale));

  let p = sharp(rawInput, { animated: false }).rotate().flatten({ background: '#ffffff' });
  if (scale !== 1) {
    p = p.resize({ width: targetW, kernel: 'lanczos3' });
  }

  let label = '高清增强';
  if (variant === 'enhanced') {
    p = p.normalize().sharpen({ sigma: 1.0, m1: 1.0, m2: 2.0 });
    label = '自动高清锐化增强';
  } else if (variant === 'document') {
    p = p.grayscale().normalize().linear(1.28, -28).sharpen({ sigma: 1.2 });
    label = '文档高对比增强';
  } else if (variant === 'invert') {
    p = p.grayscale().negate({ alpha: false }).normalize().sharpen({ sigma: 1.0 });
    label = '暗色背景智能反相';
  } else {
    label = '原图直出';
  }

  p = p.extend({
    top: pad,
    bottom: pad,
    left: pad,
    right: pad,
    background: { r: 255, g: 255, b: 255, alpha: 1 },
  });

  const outFile = path.join(tempDir, `ocr_${tag}_${variant}.png`);
  await p.png({ compressionLevel: 3 }).toFile(outFile);
  return { label, filePath: outFile, scale, pad };
}

function mapLinesBack(lines: OcrLineBox[], scale: number, pad: number): OcrLineBox[] {
  const mapped = lines.map((l) => ({
    text: cleanCjkSpaces(l.text || ''),
    x: Math.max(0, Math.round((l.x - pad) / scale)),
    y: Math.max(0, Math.round((l.y - pad) / scale)),
    width: Math.max(1, Math.round(l.width / scale)),
    height: Math.max(1, Math.round(l.height / scale)),
  }));
  // Sort cleanly in natural reading order (top-to-bottom, left-to-right for same visual line)
  mapped.sort((a, b) => {
    const sameRow = Math.abs(a.y - b.y) < Math.max(10, Math.min(a.height, b.height) * 0.55);
    return sameRow ? a.x - b.x : a.y - b.y;
  });
  return mapped;
}

export async function runLocalWindowsOcr(params: {
  filePath?: string;
  dataUrl?: string;
  language?: string;
  preprocessMode?: OcrPreprocessMode;
}): Promise<OcrResult> {
  const start = Date.now();
  const tempDir = path.join(os.tmpdir(), 'kantu-pro-ocr');
  fs.mkdirSync(tempDir, { recursive: true });
  const tag = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const cleanupFiles: string[] = [];

  try {
    let rawInput: Buffer | string;
    if (params.dataUrl) {
      const base64 = params.dataUrl.replace(/^data:image\/[\w+.-]+;base64,/, '');
      rawInput = Buffer.from(base64, 'base64');
    } else if (params.filePath) {
      const ext = path.extname(params.filePath).toLowerCase();
      if (['.heic', '.heif', '.psd', '.psb', '.tif', '.tiff', '.tga'].includes(ext)) {
        const decoded = await decodeToPngBuffer(params.filePath, 0);
        rawInput = decoded.pngBuffer;
      } else {
        rawInput = params.filePath;
      }
    } else {
      throw new Error('缺少待识别的图片数据');
    }

    const lang = params.language || 'zh-Hans-CN';
    const mode: OcrPreprocessMode = params.preprocessMode || 'auto';

    // Determine which preprocessing passes to evaluate
    const variantsToTry: Array<'enhanced' | 'original' | 'document' | 'invert'> = [];
    if (mode === 'original') {
      variantsToTry.push('original');
    } else if (mode === 'document') {
      variantsToTry.push('document');
    } else if (mode === 'invert') {
      variantsToTry.push('invert');
    } else {
      // Auto mode: detect dark-mode images via luminance stats
      const stats = await sharp(rawInput, { animated: false }).flatten({ background: '#ffffff' }).stats();
      const meanLuma =
        stats.channels.length >= 3
          ? 0.299 * stats.channels[0].mean + 0.587 * stats.channels[1].mean + 0.114 * stats.channels[2].mean
          : stats.channels[0]?.mean ?? 128;

      if (meanLuma < 105) {
        // Dark background (e.g., dark-mode UI screenshot): invert first, also check enhanced
        variantsToTry.push('invert', 'enhanced');
      } else {
        variantsToTry.push('enhanced', 'document');
      }
    }

    let bestResult: { language: string; lines: OcrLineBox[]; score: number; label: string } | null = null;

    for (const v of variantsToTry) {
      const prep = await createPreprocessedVariant(rawInput, tempDir, tag, v);
      cleanupFiles.push(prep.filePath);
      const rawRes = await invokeWinRtOcr(prep.filePath, lang);
      const mappedLines = mapLinesBack(rawRes.lines, prep.scale, prep.pad);
      const sc = scoreOcrLines(mappedLines);
      if (!bestResult || sc > bestResult.score) {
        bestResult = {
          language: rawRes.language,
          lines: mappedLines,
          score: sc,
          label: prep.label,
        };
      }
      // If first pass already yielded a very strong, clean result on bright image, no need to slow down
      if (mode === 'auto' && v === 'enhanced' && sc >= 45 && variantsToTry.length > 1) {
        // Run document pass only if result looks sparse
        break;
      }
    }

    const finalLines = bestResult?.lines || [];
    const finalText = finalLines.map((l) => l.text).join('\n');

    return {
      text: finalText,
      language: bestResult?.language || lang,
      lines: finalLines,
      durationMs: Date.now() - start,
      preprocessUsed: bestResult?.label,
    };
  } finally {
    for (const f of cleanupFiles) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // ignore
      }
    }
  }
}

export async function runPaddleOcr(params: {
  filePath?: string;
  dataUrl?: string;
}): Promise<OcrResult> {
  const start = Date.now();
  const tempDir = path.join(os.tmpdir(), 'kantu-pro-ocr');
  fs.mkdirSync(tempDir, { recursive: true });
  const tempPng = path.join(tempDir, `paddle_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`);

  try {
    let rawInput: Buffer | string;
    if (params.dataUrl) {
      const base64 = params.dataUrl.replace(/^data:image\/[\w+.-]+;base64,/, '');
      rawInput = Buffer.from(base64, 'base64');
    } else if (params.filePath) {
      const ext = path.extname(params.filePath).toLowerCase();
      if (['.heic', '.heif', '.psd', '.psb', '.tif', '.tiff', '.tga'].includes(ext)) {
        const decoded = await decodeToPngBuffer(params.filePath, 0);
        rawInput = decoded.pngBuffer;
      } else {
        rawInput = params.filePath;
      }
    } else {
      throw new Error('缺少待识别的图片数据');
    }

    const meta = await sharp(rawInput, { animated: false }).metadata();
    const origW = meta.width || 800;
    const origH = meta.height || 600;
    const pad = 20;

    // Gentle white padding helps PP-OCRv4 detect text right near image borders
    await sharp(rawInput, { animated: false })
      .rotate()
      .flatten({ background: '#ffffff' })
      .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 255, g: 255, b: 255, alpha: 1 } })
      .png({ compressionLevel: 3 })
      .toFile(tempPng);

    const ocr = await getPaddleOcrInstance();
    const rawDetect: any = await ocr.detect(tempPng);
    const results: Array<{ text: string; mean?: number; box?: number[][] }> = Array.isArray(rawDetect)
      ? rawDetect
      : Array.isArray(rawDetect?.texts)
      ? rawDetect.texts
      : [];
    const scaleX = rawDetect?.resizedImageWidth ? (origW + pad * 2) / rawDetect.resizedImageWidth : 1;
    const scaleY = rawDetect?.resizedImageHeight ? (origH + pad * 2) / rawDetect.resizedImageHeight : 1;

    const lines: OcrLineBox[] = results
      .filter((r) => r && r.text && r.text.trim())
      .map((r) => {
        const pts = r.box || [];
        const xs = pts.map((p) => p[0] * scaleX);
        const ys = pts.map((p) => p[1] * scaleY);
        const minX = xs.length ? Math.min(...xs) - pad : 0;
        const minY = ys.length ? Math.min(...ys) - pad : 0;
        const maxX = xs.length ? Math.max(...xs) - pad : origW;
        const maxY = ys.length ? Math.max(...ys) - pad : origH;
        return {
          text: r.text.trim(),
          x: Math.max(0, Math.round(minX)),
          y: Math.max(0, Math.round(minY)),
          width: Math.max(1, Math.round(maxX - minX)),
          height: Math.max(1, Math.round(maxY - minY)),
        };
      });

    // Natural reading order
    lines.sort((a, b) => {
      const sameRow = Math.abs(a.y - b.y) < Math.max(10, Math.min(a.height, b.height) * 0.55);
      return sameRow ? a.x - b.x : a.y - b.y;
    });

    return {
      text: lines.map((l) => l.text).join('\n'),
      language: 'zh+en (PP-OCRv4)',
      lines,
      durationMs: Date.now() - start,
      preprocessUsed: 'PaddleOCR PP-OCRv4 本地高精度模型',
    };
  } finally {
    try {
      if (fs.existsSync(tempPng)) fs.unlinkSync(tempPng);
    } catch {
      // ignore
    }
  }
}

export async function getAvailableWindowsOcrLanguages(): Promise<Array<{ tag: string; name: string }>> {
  const cmd = `
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null
    [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object {
      [PSCustomObject]@{ tag = $_.LanguageTag; name = $_.DisplayName }
    } | ConvertTo-Json -Compress
  `;
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-Command', cmd], { encoding: 'utf-8' }, (err, out) => {
      if (err || !out.trim()) {
        resolve([{ tag: 'zh-Hans-CN', name: '简体中文' }, { tag: 'en-US', name: 'English (US)' }]);
        return;
      }
      try {
        const parsed = JSON.parse(out.trim());
        resolve(Array.isArray(parsed) ? parsed : [parsed]);
      } catch {
        resolve([{ tag: 'zh-Hans-CN', name: '简体中文' }]);
      }
    });
  });
}
