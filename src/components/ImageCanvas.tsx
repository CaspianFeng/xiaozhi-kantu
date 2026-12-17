import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  AlertTriangle,
  Copy,
  MousePointer,
  Hand,
  PanelLeft,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Download,
  Film,
  Layers,
  X,
} from 'lucide-react';
import { AppSettings, LoadedImageResult, TransformState } from '../types';
import { extractPdfPageTextSpans, PdfTextSpan, renderPdfPageToCanvas } from '../utils/pdfRenderer';
import { PdfPageSidebar } from './PdfPageSidebar';
import appLogo from '../assets/logo.png';

export interface ImageCanvasHandle {
  fitToWindow: () => void;
  setActualSize: () => void;
  zoomBy: (factor: number) => void;
  setScaleExact: (scale: number) => void;
  captureDataUrl: (includeTransforms?: boolean) => Promise<string>;
}

interface ImageCanvasProps {
  image: LoadedImageResult | null;
  displayUrlOverride?: string | null;
  loading: boolean;
  error: string | null;
  settings: AppSettings;
  transform: TransformState;
  setTransform: React.Dispatch<React.SetStateAction<TransformState>>;
  pageIndex: number;
  pageCount: number;
  colorPickerActive: boolean;
  onExitColorPicker: () => void;
  onPageChange: (page: number) => void;
  onPageCountResolved: (count: number) => void;
  onNaturalSizeResolved: (size: { width: number; height: number }) => void;
  onPrev: () => void;
  onNext: () => void;
  canNav: boolean;
  onOpenFile: () => void;
  onOpenFolder: () => void;
  onToast: (msg: string) => void;
  showInfo?: boolean;
  onToggleInfo?: () => void;
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export const ImageCanvas = forwardRef<ImageCanvasHandle, ImageCanvasProps>(
  (
    {
      image,
      displayUrlOverride,
      loading,
      error,
      settings,
      transform,
      setTransform,
      pageIndex,
      pageCount,
      colorPickerActive,
      onExitColorPicker,
      onPageChange,
      onPageCountResolved,
      onNaturalSizeResolved,
      onPrev,
      onNext,
      canNav,
      onOpenFile,
      onOpenFolder,
      onToast,
      showInfo,
      onToggleInfo,
    },
    ref
  ) => {
    const stageRef = useRef<HTMLDivElement>(null);
    const imgRef = useRef<HTMLImageElement>(null);
    const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const pdfObjectUrlRef = useRef<string | null>(null);
    const pdfRenderedScaleRef = useRef<number>(0);
    const lastAutoFitPathRef = useRef<string>('');
    const isAutoFitRef = useRef<boolean>(true);
    const activeFilePathRef = useRef<string>('');
    activeFilePathRef.current = image?.filePath || '';
    const [renderedUrl, setRenderedUrl] = useState<string>('');
    const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
    const [stageSize, setStageSize] = useState({ width: 1000, height: 700 });
    const [isDragging, setIsDragging] = useState(false);
    const dragStart = useRef({ mx: 0, my: 0, x: 0, y: 0 });
    const [zoomHud, setZoomHud] = useState<string | null>(null);
    const zoomHudTimer = useRef<number | null>(null);

    // PDF state
    const [pdfLoading, setPdfLoading] = useState(false);
    const [pdfError, setPdfError] = useState<string | null>(null);
    const [pdfTextSpans, setPdfTextSpans] = useState<PdfTextSpan[]>([]);
    const [pdfPlainText, setPdfPlainText] = useState('');
    const [pdfTextSelectMode, setPdfTextSelectMode] = useState(true);
    const [showPdfSidebar, setShowPdfSidebar] = useState(false);

    // Animated GIF / WebP Frame Control state
    const [gifFrames, setGifFrames] = useState<Array<{ url: string; delay: number }> | null>(null);
    const [gifTotalFrames, setGifTotalFrames] = useState(0);
    const [gifFrameIdx, setGifFrameIdx] = useState(0);
    const [gifPlaying, setGifPlaying] = useState(true);
    const [gifSpeed, setGifSpeed] = useState(1);
    const [gifLoadingFrames, setGifLoadingFrames] = useState(false);

    // Pixel Color Picker Loupe state
    const pickerCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const loupeCanvasRef = useRef<HTMLCanvasElement>(null);
    const [pickerSample, setPickerSample] = useState<{
      screenX: number;
      screenY: number;
      px: number;
      py: number;
      r: number;
      g: number;
      b: number;
      hex: string;
    } | null>(null);
    const [pickedHistory, setPickedHistory] = useState<string[]>([]);

    const flashZoomHud = (scale: number) => {
      setZoomHud(`${Math.round(scale * 100)}%`);
      if (zoomHudTimer.current) window.clearTimeout(zoomHudTimer.current);
      zoomHudTimer.current = window.setTimeout(() => setZoomHud(null), 850);
    };

    useEffect(() => {
      const el = stageRef.current;
      if (!el) return;
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          setStageSize({ width: entry.contentRect.width, height: entry.contentRect.height });
        }
      });
      ro.observe(el);
      return () => ro.disconnect();
    }, []);

    const computeFitScale = (w: number, h: number, rot = 0) => {
      if (!w || !h || !stageSize.width || !stageSize.height) return 1;
      const isSwapped = rot % 180 !== 0;
      const effW = isSwapped ? h : w;
      const effH = isSwapped ? w : h;
      const padX = 56;
      const padY = 104;
      const fit = Math.min((stageSize.width - padX) / effW, (stageSize.height - padY) / effH, 1);
      return Math.max(0.05, Number(fit.toFixed(4)));
    };

    // Re-fit smoothly when stage resizes (window resize or sidebar toggle) if user is still in auto-fit mode
    useEffect(() => {
      if (!isAutoFitRef.current || !naturalSize.width || !naturalSize.height) return;
      const fit = computeFitScale(naturalSize.width, naturalSize.height, transform.rotation);
      setTransform((prev) => {
        if (Math.abs(prev.scale - fit) < 0.002 && prev.x === 0 && prev.y === 0) return prev;
        return { ...prev, scale: fit, x: 0, y: 0 };
      });
    }, [stageSize.width, stageSize.height]);

    // Reset GIF frame & transform state cleanly when switching to a new file
    useEffect(() => {
      setGifFrames(null);
      setGifTotalFrames(0);
      setGifFrameIdx(0);
      setGifPlaying(true);
      setGifSpeed(1);
      setShowPdfSidebar(false);
      lastAutoFitPathRef.current = '';
      isAutoFitRef.current = true;
      setTransform({ scale: 1, x: 0, y: 0, rotation: 0, flipH: false, flipV: false });
    }, [image?.filePath]);

    // Playback loop when animated frames are extracted
    useEffect(() => {
      if (!gifFrames || !gifFrames.length || !gifPlaying) return;
      const delay = Math.max(16, Math.round((gifFrames[gifFrameIdx]?.delay || 100) / gifSpeed));
      const timer = window.setTimeout(() => {
        setGifFrameIdx((i) => (i + 1) % gifFrames.length);
      }, delay);
      return () => window.clearTimeout(timer);
    }, [gifFrames, gifFrameIdx, gifPlaying, gifSpeed]);

    // Render PDF / AI via pdfjs-dist when image.kind === 'pdf'
    useEffect(() => {
      let cancelled = false;
      setPdfError(null);
      if (!image) {
        setRenderedUrl('');
        setNaturalSize({ width: 0, height: 0 });
        return;
      }

      if (image.kind === 'pdf') {
        setPdfLoading(true);
        setPdfTextSpans([]);
        setPdfPlainText('');
        const initialPdfScale = Math.max(2.2, (window.devicePixelRatio || 1) * 1.5);
        pdfRenderedScaleRef.current = initialPdfScale;
        Promise.all([
          renderPdfPageToCanvas(image.displayUrl, pageIndex, initialPdfScale),
          extractPdfPageTextSpans(image.displayUrl, pageIndex).catch(() => ({
            spans: [] as PdfTextSpan[],
            plainText: '',
            pageWidth: 0,
            pageHeight: 0,
          })),
        ])
          .then(async ([{ canvas, width, height, pageCount: total }, textRes]) => {
            if (cancelled) return;
            pdfCanvasRef.current = canvas;
            const blobUrl = await new Promise<string>((resolve) => {
              canvas.toBlob((blob) => {
                if (blob) resolve(URL.createObjectURL(blob));
                else resolve(canvas.toDataURL('image/png'));
              }, 'image/png');
            });
            if (cancelled) {
              if (blobUrl.startsWith('blob:')) URL.revokeObjectURL(blobUrl);
              return;
            }
            if (pdfObjectUrlRef.current) {
              URL.revokeObjectURL(pdfObjectUrlRef.current);
              pdfObjectUrlRef.current = null;
            }
            if (blobUrl.startsWith('blob:')) pdfObjectUrlRef.current = blobUrl;
            setRenderedUrl(blobUrl);
            setNaturalSize({ width, height });
            setPdfTextSpans(textRes.spans);
            setPdfPlainText(textRes.plainText);
            onNaturalSizeResolved({ width, height });
            onPageCountResolved(total);
            const fit = computeFitScale(width, height, 0);
            isAutoFitRef.current = true;
            setTransform({ scale: fit, x: 0, y: 0, rotation: 0, flipH: false, flipV: false });
          })
          .catch((err) => {
            if (!cancelled) setPdfError(err?.message || 'PDF / AI 页面渲染失败');
          })
          .finally(() => {
            if (!cancelled) setPdfLoading(false);
          });
      } else {
        pdfCanvasRef.current = null;
        setPdfTextSpans([]);
        setPdfPlainText('');
        setRenderedUrl(displayUrlOverride || image.displayUrl);
      }

      return () => {
        cancelled = true;
      };
    }, [image?.filePath, image?.displayUrl, image?.kind, pageIndex]);

    // Dynamic high-DPI vector re-rendering when user zooms deep into a PDF / AI page
    useEffect(() => {
      if (!image || image.kind !== 'pdf' || pdfLoading) return;
      const dpr = window.devicePixelRatio || 1;
      const desiredScale = Math.min(6, Math.max(2.2, transform.scale * dpr * 1.15));
      if (desiredScale <= pdfRenderedScaleRef.current * 1.2) return;

      let cancelled = false;
      const timer = window.setTimeout(async () => {
        try {
          const { canvas } = await renderPdfPageToCanvas(image.displayUrl, pageIndex, desiredScale);
          if (cancelled) return;
          const blobUrl = await new Promise<string>((resolve) => {
            canvas.toBlob((blob) => {
              if (blob) resolve(URL.createObjectURL(blob));
              else resolve(canvas.toDataURL('image/png'));
            }, 'image/png');
          });
          if (cancelled) {
            if (blobUrl.startsWith('blob:')) URL.revokeObjectURL(blobUrl);
            return;
          }
          pdfCanvasRef.current = canvas;
          pdfRenderedScaleRef.current = desiredScale;
          if (pdfObjectUrlRef.current) {
            URL.revokeObjectURL(pdfObjectUrlRef.current);
            pdfObjectUrlRef.current = null;
          }
          if (blobUrl.startsWith('blob:')) pdfObjectUrlRef.current = blobUrl;
          setRenderedUrl(blobUrl);
        } catch {
          // keep previous rendered page if high-res re-render fails
        }
      }, 220);

      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }, [image?.filePath, image?.displayUrl, image?.kind, pageIndex, transform.scale, pdfLoading]);

    useEffect(() => {
      return () => {
        if (pdfObjectUrlRef.current) {
          URL.revokeObjectURL(pdfObjectUrlRef.current);
          pdfObjectUrlRef.current = null;
        }
      };
    }, []);

    // Update displayUrlOverride cleanly without resetting zoom (used for live PSD layer toggling!)
    useEffect(() => {
      if (image && image.kind !== 'pdf') {
        setRenderedUrl(displayUrlOverride || image.displayUrl);
      }
    }, [displayUrlOverride]);

    const activeImageSrc =
      gifFrames && gifFrames.length > 0 ? gifFrames[gifFrameIdx]?.url || renderedUrl : renderedUrl;

    // Prepare pixel sampling canvas whenever colorPickerActive is enabled
    useEffect(() => {
      if (!colorPickerActive) {
        setPickerSample(null);
        pickerCanvasRef.current = null;
        return;
      }
      const imgEl = imgRef.current;
      if (!imgEl || !imgEl.naturalWidth) return;
      const c = document.createElement('canvas');
      c.width = imgEl.naturalWidth;
      c.height = imgEl.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(imgEl, 0, 0);
      pickerCanvasRef.current = c;
    }, [colorPickerActive, activeImageSrc]);

    const handleImgLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
      if (!image || image.kind === 'pdf' || gifFrames) return;
      // Only auto-fit on initial load of a file, not when toggling/resetting PSD layers
      const key = `${image.filePath}|${pageIndex}`;
      if (lastAutoFitPathRef.current === key) return;
      lastAutoFitPathRef.current = key;
      const el = e.currentTarget;
      const w = el.naturalWidth || image.metadata.width || 800;
      const h = el.naturalHeight || image.metadata.height || 600;
      setNaturalSize({ width: w, height: h });
      onNaturalSizeResolved({ width: w, height: h });
      const fit = computeFitScale(w, h, 0);
      isAutoFitRef.current = true;
      setTransform({ scale: fit, x: 0, y: 0, rotation: 0, flipH: false, flipV: false });
    };

    const ensureGifFramesLoaded = async (): Promise<Array<{ url: string; delay: number }> | null> => {
      if (gifFrames) return gifFrames;
      if (!image) return null;
      const reqPath = image.filePath;
      setGifLoadingFrames(true);
      try {
        const res = await window.kantu.getAnimatedFrames(reqPath);
        if (activeFilePathRef.current !== reqPath) return null;
        setGifFrames(res.frames);
        setGifTotalFrames(res.totalFrames);
        return res.frames;
      } catch (err: any) {
        if (activeFilePathRef.current === reqPath) {
          onToast(err?.message || '提取动图帧失败');
        }
        return null;
      } finally {
        if (activeFilePathRef.current === reqPath) {
          setGifLoadingFrames(false);
        }
      }
    };

    const handleGifTogglePlay = async () => {
      const frames = await ensureGifFramesLoaded();
      if (!frames) return;
      setGifPlaying((p) => !p);
    };

    const handleGifStep = async (delta: number) => {
      const frames = await ensureGifFramesLoaded();
      if (!frames || !frames.length) return;
      setGifPlaying(false);
      setGifFrameIdx((i) => (i + delta + frames.length) % frames.length);
    };

    const handleExportCurrentGifFrame = async () => {
      if (!image) return;
      const base = image.filePath.replace(/\.[^/.]+$/, '');
      const outPath = await window.kantu.saveFileDialog(`${base}_frame_${gifFrameIdx + 1}.png`);
      if (!outPath) return;
      const imgEl = imgRef.current;
      if (!imgEl) return;
      const c = document.createElement('canvas');
      c.width = imgEl.naturalWidth;
      c.height = imgEl.naturalHeight;
      c.getContext('2d')!.drawImage(imgEl, 0, 0);
      await window.kantu.saveDataUrl(c.toDataURL('image/png'), outPath);
      onToast(`已导出第 ${gifFrameIdx + 1} 帧 PNG`);
    };

    const handleSplitAllGifFrames = async () => {
      if (!image) return;
      const outDir = await window.kantu.openFolderDialog();
      if (!outDir) return;
      try {
        onToast('正在拆分全部帧...');
        const res = await window.kantu.exportAnimatedFrames(image.filePath, outDir);
        onToast(`已成功拆分导出全部 ${res.count} 帧！`);
        window.kantu.openExternal(res.outputDir);
      } catch (err: any) {
        onToast(err?.message || '拆帧失败');
      }
    };

    useImperativeHandle(
      ref,
      () => ({
        fitToWindow: () => {
          isAutoFitRef.current = true;
          const fit = computeFitScale(naturalSize.width, naturalSize.height, transform.rotation);
          setTransform((prev) => ({ ...prev, scale: fit, x: 0, y: 0 }));
          flashZoomHud(fit);
        },
        setActualSize: () => {
          isAutoFitRef.current = false;
          setTransform((prev) => ({ ...prev, scale: 1, x: 0, y: 0 }));
          flashZoomHud(1);
        },
        zoomBy: (factor: number) => {
          isAutoFitRef.current = false;
          setTransform((prev) => {
            const next = Math.max(0.05, Math.min(32, prev.scale * factor));
            flashZoomHud(next);
            return { ...prev, scale: next };
          });
        },
        setScaleExact: (scale: number) => {
          isAutoFitRef.current = false;
          const next = Math.max(0.05, Math.min(32, scale));
          setTransform((prev) => ({ ...prev, scale: next, x: 0, y: 0 }));
          flashZoomHud(next);
        },
        captureDataUrl: async (includeTransforms = true): Promise<string> => {
          if (!image) throw new Error('当前没有打开的图片');
          if (image.kind === 'pdf' && pdfCanvasRef.current) {
            if (!includeTransforms) return pdfCanvasRef.current.toDataURL('image/png');
            return renderElementToDataUrl(
              pdfCanvasRef.current,
              pdfCanvasRef.current.width,
              pdfCanvasRef.current.height,
              transform
            );
          }
          const imgEl = imgRef.current;
          if (!imgEl) throw new Error('图片尚未加载完成');
          const w = imgEl.naturalWidth || naturalSize.width || 800;
          const h = imgEl.naturalHeight || naturalSize.height || 600;
          return renderElementToDataUrl(
            imgEl,
            w,
            h,
            includeTransforms ? transform : { scale: 1, x: 0, y: 0, rotation: 0, flipH: false, flipV: false }
          );
        },
      }),
      [image, naturalSize.width, naturalSize.height, transform, stageSize.width, stageSize.height]
    );

    const handleWheel = (e: React.WheelEvent) => {
      if (!image) return;
      e.preventDefault();
      if (settings.wheelMode === 'switch' && !e.ctrlKey) {
        if (e.deltaY > 0) onNext();
        else onPrev();
        return;
      }
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const cx = e.clientX - rect.left - rect.width / 2;
      const cy = e.clientY - rect.top - rect.height / 2;
      const step = settings.zoomStep || 1.15;
      const factor = e.deltaY < 0 ? step : 1 / step;

      isAutoFitRef.current = false;
      setTransform((prev) => {
        const nextScale = Math.max(0.05, Math.min(32, prev.scale * factor));
        const ratio = nextScale / prev.scale;
        const nextX = cx - (cx - prev.x) * ratio;
        const nextY = cy - (cy - prev.y) * ratio;
        flashZoomHud(nextScale);
        return { ...prev, scale: nextScale, x: nextX, y: nextY };
      });
    };

    const canSelectPdfText = Boolean(
      image?.kind === 'pdf' && pdfTextSpans.length > 0 && pdfTextSelectMode && !colorPickerActive
    );

    const sampleColorAtEvent = (e: React.MouseEvent) => {
      const imgEl = imgRef.current;
      const sampler = pickerCanvasRef.current;
      const stage = stageRef.current;
      if (!imgEl || !sampler || !stage) return;
      const imgRect = imgEl.getBoundingClientRect();
      if (
        e.clientX < imgRect.left ||
        e.clientX > imgRect.right ||
        e.clientY < imgRect.top ||
        e.clientY > imgRect.bottom
      ) {
        setPickerSample(null);
        return;
      }
      // Invert rotation & flip so color sampling is accurate at any rotation/flip state
      const imgCenterX = imgRect.left + imgRect.width / 2;
      const imgCenterY = imgRect.top + imgRect.height / 2;
      const dxScreen = (e.clientX - imgCenterX) / transform.scale;
      const dyScreen = (e.clientY - imgCenterY) / transform.scale;
      const rad = ((-transform.rotation % 360) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      let ux = dxScreen * cos - dyScreen * sin;
      let uy = dxScreen * sin + dyScreen * cos;
      if (transform.flipH) ux = -ux;
      if (transform.flipV) uy = -uy;
      const px = Math.max(0, Math.min(sampler.width - 1, Math.floor(ux + sampler.width / 2)));
      const py = Math.max(0, Math.min(sampler.height - 1, Math.floor(uy + sampler.height / 2)));

      const ctx = sampler.getContext('2d', { willReadFrequently: true })!;
      const grid = 11;
      const half = Math.floor(grid / 2);
      const readX = Math.max(0, px - half);
      const readY = Math.max(0, py - half);
      const readRight = Math.min(sampler.width, px + half + 1);
      const readBottom = Math.min(sampler.height, py + half + 1);
      const readW = Math.max(1, readRight - readX);
      const readH = Math.max(1, readBottom - readY);
      const block = ctx.getImageData(readX, readY, readW, readH).data;
      const centerOff = ((py - readY) * readW + (px - readX)) * 4;
      const r = block[centerOff] ?? 0;
      const g = block[centerOff + 1] ?? 0;
      const b = block[centerOff + 2] ?? 0;
      const hex = rgbToHex(r, g, b);
      const stageRect = stage.getBoundingClientRect();
      setPickerSample({
        screenX: e.clientX - stageRect.left,
        screenY: e.clientY - stageRect.top,
        px,
        py,
        r,
        g,
        b,
        hex,
      });

      // Draw 11x11 zoomed pixel grid in loupe from the single getImageData block
      requestAnimationFrame(() => {
        const loupe = loupeCanvasRef.current;
        if (!loupe) return;
        const lctx = loupe.getContext('2d')!;
        const cell = loupe.width / grid;
        lctx.imageSmoothingEnabled = false;
        lctx.fillStyle = '#0f172a';
        lctx.fillRect(0, 0, loupe.width, loupe.height);
        for (let dy = -half; dy <= half; dy++) {
          for (let dx = -half; dx <= half; dx++) {
            const sx = px + dx;
            const sy = py + dy;
            if (sx >= readX && sy >= readY && sx < readRight && sy < readBottom) {
              const off = ((sy - readY) * readW + (sx - readX)) * 4;
              lctx.fillStyle = `rgb(${block[off]},${block[off + 1]},${block[off + 2]})`;
              lctx.fillRect((dx + half) * cell, (dy + half) * cell, cell, cell);
            }
          }
        }
        // Subtle pixel grid lines + center highlight box
        lctx.strokeStyle = 'rgba(255,255,255,0.16)';
        lctx.lineWidth = 0.5;
        for (let i = 0; i <= grid; i++) {
          lctx.beginPath();
          lctx.moveTo(i * cell, 0);
          lctx.lineTo(i * cell, loupe.height);
          lctx.stroke();
          lctx.beginPath();
          lctx.moveTo(0, i * cell);
          lctx.lineTo(loupe.width, i * cell);
          lctx.stroke();
        }
        lctx.strokeStyle = '#38bdf8';
        lctx.lineWidth = 2;
        lctx.strokeRect(half * cell, half * cell, cell, cell);
      });
    };

    const handleMouseDown = (e: React.MouseEvent) => {
      if (!image) return;
      if (colorPickerActive) {
        if (pickerSample) {
          const val = e.button === 2 ? `rgb(${pickerSample.r}, ${pickerSample.g}, ${pickerSample.b})` : pickerSample.hex;
          window.kantu.copyTextToClipboard(val);
          setPickedHistory((prev) => [pickerSample.hex, ...prev.filter((c) => c !== pickerSample.hex)].slice(0, 8));
          onToast(`已复制色值 ${val}（坐标 ${pickerSample.px}, ${pickerSample.py}）`);
        }
        return;
      }
      if (e.button === 0 && canSelectPdfText && (e.target as HTMLElement)?.closest('.pdf-text-layer')) {
        return;
      }
      if (e.button !== 0 && e.button !== 1) return;
      isAutoFitRef.current = false;
      setIsDragging(true);
      dragStart.current = { mx: e.clientX, my: e.clientY, x: transform.x, y: transform.y };
    };

    // Bind mousemove/mouseup to window while dragging so panning never sticks if cursor leaves window
    useEffect(() => {
      if (!isDragging) return;
      const onWinMove = (e: MouseEvent) => {
        const dx = e.clientX - dragStart.current.mx;
        const dy = e.clientY - dragStart.current.my;
        setTransform((prev) => ({
          ...prev,
          x: dragStart.current.x + dx,
          y: dragStart.current.y + dy,
        }));
      };
      const onWinUp = () => setIsDragging(false);
      window.addEventListener('mousemove', onWinMove);
      window.addEventListener('mouseup', onWinUp);
      return () => {
        window.removeEventListener('mousemove', onWinMove);
        window.removeEventListener('mouseup', onWinUp);
      };
    }, [isDragging, setTransform]);

    const handleMouseMove = (e: React.MouseEvent) => {
      if (colorPickerActive) {
        sampleColorAtEvent(e);
      }
    };

    const handleMouseUp = () => setIsDragging(false);

    const handleDoubleClick = (e: React.MouseEvent) => {
      if (!image || colorPickerActive) return;
      // Ignore double-click on interactive overlays or PDF selectable text
      if (
        (e.target as HTMLElement)?.closest('.pdf-text-layer') ||
        (e.target as HTMLElement)?.closest('.page-pill') ||
        (e.target as HTMLElement)?.closest('.nav-arrow') ||
        (e.target as HTMLElement)?.closest('.birdseye-box') ||
        (e.target as HTMLElement)?.closest('.welcome-card')
      ) {
        return;
      }
      const fit = computeFitScale(naturalSize.width, naturalSize.height, transform.rotation);
      const isNearActual = Math.abs(transform.scale - 1) < 0.05;
      const target = isNearActual ? fit : 1;
      isAutoFitRef.current = isNearActual;
      setTransform((prev) => ({ ...prev, scale: target, x: 0, y: 0 }));
      flashZoomHud(target);
    };

    // Bird's-Eye Navigator calculations (exact rotated aspect ratio)
    const isSwapped = transform.rotation % 180 !== 0;
    const effNatW = isSwapped ? naturalSize.height : naturalSize.width;
    const effNatH = isSwapped ? naturalSize.width : naturalSize.height;
    const dispW = effNatW * transform.scale;
    const dispH = effNatH * transform.scale;
    const showBirdseye = Boolean(
      image && activeImageSrc && !colorPickerActive && (dispW > stageSize.width + 20 || dispH > stageSize.height + 20)
    );
    const birdMaxW = 160;
    const birdMaxH = 112;
    const birdRatio = effNatW > 0 && effNatH > 0 ? Math.min(birdMaxW / effNatW, birdMaxH / effNatH) : 1;
    const birdInnerW = Math.max(24, Math.round(effNatW * birdRatio));
    const birdInnerH = Math.max(24, Math.round(effNatH * birdRatio));

    const handleBirdseyeMove = (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.buttons !== 1 && e.type !== 'mousedown') return;
      isAutoFitRef.current = false;
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      setTransform((prev) => ({ ...prev, x: -nx * dispW, y: -ny * dispH }));
    };

    const bgClass =
      settings.canvasBg === 'light'
        ? 'bg-light'
        : settings.canvasBg === 'checker'
        ? 'bg-checker'
        : 'bg-dark';

    let miniRect = { left: 0, top: 0, width: 100, height: 100 };
    if (showBirdseye && dispW > 0 && dispH > 0) {
      const vwPct = Math.min(100, (stageSize.width / dispW) * 100);
      const vhPct = Math.min(100, (stageSize.height / dispH) * 100);
      const cxPct = 50 - (transform.x / dispW) * 100;
      const cyPct = 50 - (transform.y / dispH) * 100;
      miniRect = {
        width: vwPct,
        height: vhPct,
        left: Math.max(0, Math.min(100 - vwPct, cxPct - vwPct / 2)),
        top: Math.max(0, Math.min(100 - vhPct, cyPct - vhPct / 2)),
      };
    }

    return (
      <div
        ref={stageRef}
        className={`canvas-stage ${bgClass}`}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          setPickerSample(null);
        }}
        onContextMenu={(e) => {
          if (colorPickerActive) e.preventDefault();
        }}
        onDoubleClick={handleDoubleClick}
        style={{
          cursor: colorPickerActive ? 'crosshair' : isDragging ? 'grabbing' : image ? 'grab' : 'default',
        }}
      >
        {/* PDF Left Thumbnail Navigation Sidebar */}
        {image?.kind === 'pdf' && pageCount > 1 && showPdfSidebar && (
          <PdfPageSidebar
            pdfUrl={image.displayUrl}
            pageCount={pageCount}
            activePage={pageIndex}
            onSelectPage={onPageChange}
            onClose={() => setShowPdfSidebar(false)}
          />
        )}

        {/* Top Stacked Floating Capsules (Never Overlap) */}
        <div className="canvas-top-stack" onMouseDown={(e) => e.stopPropagation()}>
          {/* Color Picker Status Banner */}
          {colorPickerActive && (
            <div className="page-pill" style={{ borderColor: 'var(--accent)' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-text)' }}>吸管取色中</span>
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>左键复制 HEX · 右键复制 RGB</span>
              {pickedHistory.length > 0 && (
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  {pickedHistory.map((hex) => (
                    <button
                      key={hex}
                      title={`点击再次复制 ${hex}`}
                      onClick={() => {
                        window.kantu.copyTextToClipboard(hex);
                        onToast(`已复制 ${hex}`);
                      }}
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: 4,
                        background: hex,
                        border: '1px solid rgba(255,255,255,0.45)',
                      }}
                    />
                  ))}
                </div>
              )}
              <button className="tb-btn" onClick={onExitColorPicker}>
                <X size={13} /> 退出 (Esc)
              </button>
            </div>
          )}

          {/* PSD Layered Viewing Quick Toggle Pill */}
          {!colorPickerActive && image?.metadata.psdLayers && image.metadata.psdLayers.length > 0 && onToggleInfo && (
            <div className="page-pill">
              <Layers size={14} style={{ color: 'var(--accent-text)' }} />
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                PSD 分层文件 · 共 {image.metadata.psdLayers.length} 个图层
              </span>
              <button
                className={`tb-btn ${showInfo ? 'active' : ''}`}
                onClick={onToggleInfo}
                title="展开或收起右侧 PSD 图层面板 (I)"
              >
                <span>{showInfo ? '收起图层' : '查看图层'}</span>
              </button>
            </div>
          )}

          {/* Multi-page & PDF Native Text Bar */}
          {!colorPickerActive && image && (pageCount > 1 || (image.kind === 'pdf' && pdfTextSpans.length > 0)) && (
            <div className="page-pill">
              {image.kind === 'pdf' && pageCount > 1 && (
                <button
                  className={`tb-btn ${showPdfSidebar ? 'active' : ''}`}
                  onClick={() => setShowPdfSidebar((v) => !v)}
                  title="展开/收起左侧页面缩略图目录"
                >
                  <PanelLeft size={14} />
                  <span>目录</span>
                </button>
              )}
              <FileText size={14} style={{ color: 'var(--accent-text)' }} />
              {pageCount > 1 && (
                <>
                  <button className="tb-btn" disabled={pageIndex <= 0} onClick={() => onPageChange(pageIndex - 1)}>
                    <ChevronLeft size={14} />
                  </button>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    第 {pageIndex + 1} / {pageCount} 页
                  </span>
                  <button
                    className="tb-btn"
                    disabled={pageIndex >= pageCount - 1}
                    onClick={() => onPageChange(pageIndex + 1)}
                  >
                    <ChevronRight size={14} />
                  </button>
                </>
              )}
              {image.kind === 'pdf' && pdfTextSpans.length > 0 && (
                <>
                  {pageCount > 1 && <div className="tool-sep" />}
                  <button
                    className={`tb-btn ${pdfTextSelectMode ? 'active' : ''}`}
                    onClick={() => setPdfTextSelectMode((v) => !v)}
                    title={pdfTextSelectMode ? '当前：可直接划选 PDF 文字复制（点击切为拖拽）' : '当前：拖拽平移（点击切为划选 PDF 文字）'}
                  >
                    {pdfTextSelectMode ? <MousePointer size={13} /> : <Hand size={13} />}
                    <span>{pdfTextSelectMode ? '划选文字中' : '拖拽模式'}</span>
                  </button>
                  <button
                    className="tb-btn"
                    onClick={async () => {
                      if (!pdfPlainText) return;
                      await window.kantu.copyTextToClipboard(pdfPlainText);
                      onToast(`已无损复制本页 PDF 全部文字 (${pdfPlainText.length} 字)`);
                    }}
                  >
                    <Copy size={13} />
                    <span>复制本页文字</span>
                  </button>
                </>
              )}
            </div>
          )}

          {/* Animated GIF / WebP Frame Control Pill */}
          {!colorPickerActive && image?.metadata.isAnimated && (
            <div className="page-pill">
              <Film size={14} style={{ color: 'var(--accent-text)' }} />
              <button className="tb-btn" disabled={gifLoadingFrames} onClick={handleGifTogglePlay} title="播放/暂停动图">
                {gifLoadingFrames ? (
                  <Loader2 size={13} style={{ animation: 'spin 0.9s linear infinite' }} />
                ) : gifPlaying ? (
                  <Pause size={13} />
                ) : (
                  <Play size={13} />
                )}
              </button>
              <button className="tb-btn" disabled={gifLoadingFrames} onClick={() => handleGifStep(-1)} title="上一帧">
                <SkipBack size={13} />
              </button>
              <button className="tb-btn" disabled={gifLoadingFrames} onClick={() => handleGifStep(1)} title="下一帧">
                <SkipForward size={13} />
              </button>
              {gifFrames ? (
                <>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, gifFrames.length - 1)}
                    value={gifFrameIdx}
                    onChange={(e) => {
                      setGifPlaying(false);
                      setGifFrameIdx(Number(e.target.value));
                    }}
                    style={{ width: 96 }}
                  />
                  <span style={{ fontSize: 11.5, fontWeight: 600 }}>
                    {gifFrameIdx + 1}/{gifTotalFrames} 帧
                  </span>
                  <button
                    className="tb-btn"
                    onClick={() => setGifSpeed((s) => (s === 0.5 ? 1 : s === 1 ? 2 : 0.5))}
                    title="切换播放倍速"
                  >
                    {gifSpeed}x
                  </button>
                </>
              ) : (
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  动图 ({image.metadata.pages || '?'} 帧)
                </span>
              )}
              <div className="tool-sep" />
              <button className="tb-btn" onClick={handleExportCurrentGifFrame} title="导出当前帧为 PNG">
                <Download size={13} /> 导出帧
              </button>
              <button className="tb-btn" onClick={handleSplitAllGifFrames} title="一键拆分导出全部帧到文件夹">
                拆全部帧
              </button>
            </div>
          )}

          {/* Warning banner */}
          {image?.warning && (
            <div
              style={{
                background: 'rgba(245, 158, 11, 0.16)',
                border: '1px solid rgba(245, 158, 11, 0.4)',
                color: '#fbbf24',
                padding: '5px 12px',
                borderRadius: 99,
                fontSize: 12,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                backdropFilter: 'blur(16px)',
              }}
            >
              <AlertTriangle size={14} />
              <span>{image.warning}</span>
            </div>
          )}
        </div>

        {/* Left / Right Floating Arrows */}
        {canNav && !colorPickerActive && (
          <>
            <button
              className="nav-arrow left"
              style={{ left: showPdfSidebar ? 166 : 18 }}
              onClick={(e) => {
                e.stopPropagation();
                onPrev();
              }}
              onMouseDown={(e) => e.stopPropagation()}
              title="上一张 (←)"
            >
              <ChevronLeft size={20} strokeWidth={1.75} />
            </button>
            <button
              className="nav-arrow right"
              onClick={(e) => {
                e.stopPropagation();
                onNext();
              }}
              onMouseDown={(e) => e.stopPropagation()}
              title="下一张 (→)"
            >
              <ChevronRight size={20} strokeWidth={1.75} />
            </button>
          </>
        )}

        {/* Zoom HUD */}
        {zoomHud && <div className="zoom-hud">{zoomHud}</div>}

        {/* Loading / Error / Empty / Image */}
        {(loading || pdfLoading) && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, color: 'var(--text-secondary)' }}>
            <Loader2 size={34} className="spin" style={{ animation: 'spin 0.9s linear infinite' }} />
            <span>正在极速解码渲染...</span>
          </div>
        )}

        {!loading && !pdfLoading && (error || pdfError) && (
          <div className="welcome-card" style={{ maxWidth: 480 }}>
            <AlertTriangle size={40} style={{ color: '#f87171' }} />
            <div style={{ fontSize: 16, fontWeight: 700 }}>无法解码此文件</div>
            <div style={{ color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.6 }}>{error || pdfError}</div>
            <button className="btn btn-primary" onClick={onOpenFile}>
              打开其他文件
            </button>
          </div>
        )}

        {!loading && !pdfLoading && !error && !pdfError && !image && (
          <div className="welcome-card">
            <img
              src={appLogo}
              alt="小智看图"
              draggable={false}
              style={{
                width: 84,
                height: 84,
                objectFit: 'contain',
                filter: 'drop-shadow(0 8px 20px rgba(0, 0, 0, 0.28))',
              }}
            />
            <div>
              <h1 style={{ fontSize: 20, fontWeight: 600, letterSpacing: '-0.02em', marginBottom: 6 }}>小智看图</h1>
              <p style={{ color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.55 }}>
                拖放图片、设计源文件或文件夹到此处打开
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <button className="btn btn-primary" onClick={onOpenFile}>
                打开文件
              </button>
              <button className="btn btn-secondary" onClick={onOpenFolder}>
                打开文件夹
              </button>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.7, maxWidth: 360, marginTop: 6 }}>
              JPG · PNG · WebP · GIF · SVG · HEIC · PSD · AI · TIFF · PDF · AVIF · TGA
            </div>
          </div>
        )}

        {!loading && !pdfLoading && !error && !pdfError && image && activeImageSrc && (() => {
          const dpr = window.devicePixelRatio || 1;
          const snapPx = (v: number) => Math.round(v * dpr) / dpr;
          const hasSize = naturalSize.width > 0 && naturalSize.height > 0;
          const dispImgW = hasSize ? Math.max(1, snapPx(naturalSize.width * transform.scale)) : undefined;
          const dispImgH = hasSize ? Math.max(1, snapPx(naturalSize.height * transform.scale)) : undefined;
          const tx = snapPx(transform.x);
          const ty = snapPx(transform.y);
          return (
            <div
              style={{
                position: 'relative',
                display: 'inline-block',
                width: dispImgW,
                height: dispImgH,
                transform: `translate(${tx}px, ${ty}px) rotate(${transform.rotation}deg) scaleX(${
                  transform.flipH ? -1 : 1
                }) scaleY(${transform.flipV ? -1 : 1})`,
                transformOrigin: 'center center',
              }}
            >
              <img
                ref={imgRef}
                src={activeImageSrc}
                alt={image.metadata.fileName}
                draggable={false}
                onLoad={handleImgLoad}
                style={{
                  width: dispImgW,
                  height: dispImgH,
                  maxWidth: 'none',
                  maxHeight: 'none',
                  display: 'block',
                  imageRendering: transform.scale >= 2.5 ? 'pixelated' : 'auto',
                  boxShadow: '0 8px 36px rgba(0,0,0,0.45)',
                }}
              />
              {canSelectPdfText && (
                <div
                  className="pdf-text-layer"
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: naturalSize.width || '100%',
                    height: naturalSize.height || '100%',
                    transform: `scale(${transform.scale})`,
                    transformOrigin: 'top left',
                    overflow: 'hidden',
                    userSelect: 'text',
                    WebkitUserSelect: 'text',
                    cursor: 'text',
                  }}
                >
                  {pdfTextSpans.map((span, idx) => (
                    <span
                      key={idx}
                      style={{
                        position: 'absolute',
                        left: span.left,
                        top: span.top,
                        fontSize: span.fontSize,
                        lineHeight: 1.05,
                        whiteSpace: 'pre',
                        color: 'transparent',
                        transform: span.angle ? `rotate(${span.angle}deg)` : undefined,
                        transformOrigin: 'left top',
                      }}
                    >
                      {span.str}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* Pixel Magnifier Loupe for Color Picker */}
        {colorPickerActive && pickerSample && (
          <div
            style={{
              position: 'absolute',
              left: Math.min(stageSize.width - 170, pickerSample.screenX + 20),
              top: Math.min(stageSize.height - 190, pickerSample.screenY + 20),
              background: 'rgba(15, 18, 24, 0.94)',
              border: '1px solid rgba(56, 189, 248, 0.6)',
              borderRadius: 12,
              padding: 8,
              pointerEvents: 'none',
              zIndex: 45,
              boxShadow: '0 12px 32px rgba(0,0,0,0.65)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <canvas
              ref={loupeCanvasRef}
              width={132}
              height={132}
              style={{ borderRadius: 6, display: 'block', border: '1px solid rgba(255,255,255,0.15)' }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
              <span
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 4,
                  background: pickerSample.hex,
                  border: '1px solid rgba(255,255,255,0.4)',
                  flexShrink: 0,
                }}
              />
              <div style={{ fontSize: 11, lineHeight: 1.3 }}>
                <div style={{ fontWeight: 700, color: '#fff', fontFamily: 'Consolas, monospace' }}>
                  {pickerSample.hex}
                </div>
                <div style={{ color: '#94a3b8', fontFamily: 'Consolas, monospace' }}>
                  {pickerSample.r}, {pickerSample.g}, {pickerSample.b}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Bird's-Eye Navigator */}
        {showBirdseye && (
          <div className="birdseye-box" title="鸟瞰图导航：点击或拖动快速定位">
            <div
              onMouseDown={(e) => {
                e.stopPropagation();
                handleBirdseyeMove(e);
              }}
              onMouseMove={(e) => {
                e.stopPropagation();
                handleBirdseyeMove(e);
              }}
              style={{
                position: 'relative',
                width: birdInnerW,
                height: birdInnerH,
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <img
                src={activeImageSrc}
                alt="navigator"
                draggable={false}
                style={{
                  width: isSwapped ? birdInnerH : birdInnerW,
                  height: isSwapped ? birdInnerW : birdInnerH,
                  maxWidth: 'none',
                  maxHeight: 'none',
                  objectFit: 'fill',
                  transform: `rotate(${transform.rotation}deg) scaleX(${transform.flipH ? -1 : 1}) scaleY(${
                    transform.flipV ? -1 : 1
                  })`,
                }}
              />
              <div
                className="birdseye-viewport"
                style={{
                  left: `${miniRect.left}%`,
                  top: `${miniRect.top}%`,
                  width: `${miniRect.width}%`,
                  height: `${miniRect.height}%`,
                }}
              />
            </div>
          </div>
        )}
      </div>
    );
  }
);

function renderElementToDataUrl(
  source: HTMLImageElement | HTMLCanvasElement,
  width: number,
  height: number,
  transform: TransformState
): string {
  const rad = ((transform.rotation % 360) * Math.PI) / 180;
  const swapped = Math.abs(transform.rotation % 180) === 90;
  const outW = swapped ? height : width;
  const outH = swapped ? width : height;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate(rad);
  ctx.scale(transform.flipH ? -1 : 1, transform.flipV ? -1 : 1);
  ctx.drawImage(source, -width / 2, -height / 2, width, height);
  return canvas.toDataURL('image/png');
}
