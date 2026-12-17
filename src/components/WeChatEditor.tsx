import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Circle,
  Copy,
  Crop,
  Download,
  Grid,
  Hash,
  Highlighter,
  MousePointer2,
  PenTool,
  Redo2,
  Save,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';

type EditorTool = 'select' | 'rect' | 'ellipse' | 'arrow' | 'step' | 'brush' | 'highlighter' | 'text' | 'mosaic' | 'crop';
type MosaicStyle = 'pixel' | 'blur';
type MosaicMode = 'brush' | 'box';

interface AnnotationBase {
  id: string;
  color: string;
  strokeWidth: number;
}

type Annotation =
  | (AnnotationBase & { type: 'rect'; x: number; y: number; w: number; h: number })
  | (AnnotationBase & { type: 'ellipse'; x: number; y: number; w: number; h: number })
  | (AnnotationBase & { type: 'arrow'; x1: number; y1: number; x2: number; y2: number })
  | (AnnotationBase & { type: 'step'; x: number; y: number; num: number; radius: number })
  | (AnnotationBase & { type: 'brush' | 'highlighter'; points: Array<{ x: number; y: number }> })
  | (AnnotationBase & { type: 'text'; x: number; y: number; text: string; fontSize: number });

interface EditorSnapshot {
  baseImage: ImageData;
  annotations: Annotation[];
  nextStepNum: number;
}

interface WeChatEditorProps {
  sourceDataUrl: string;
  filePath: string;
  onClose: () => void;
  onSaved: (savedPath: string, overwritten: boolean) => void;
  onToast: (msg: string) => void;
}

const WECHAT_COLORS = ['#FA5151', '#FF9F1C', '#FFC300', '#07C160', '#10AEFF', '#8B5CF6', '#FFFFFF', '#111827'];
const STROKE_SIZES = [
  { label: '细', value: 3, dot: 6 },
  { label: '中', value: 6, dot: 10 },
  { label: '粗', value: 11, dot: 14 },
];

function getAnnotationBounds(ann: Annotation): { x: number; y: number; w: number; h: number } {
  if (ann.type === 'rect' || ann.type === 'ellipse') {
    const x = Math.min(ann.x, ann.x + ann.w);
    const y = Math.min(ann.y, ann.y + ann.h);
    return { x, y, w: Math.abs(ann.w), h: Math.abs(ann.h) };
  }
  if (ann.type === 'arrow') {
    const x = Math.min(ann.x1, ann.x2) - 12;
    const y = Math.min(ann.y1, ann.y2) - 12;
    return { x, y, w: Math.abs(ann.x2 - ann.x1) + 24, h: Math.abs(ann.y2 - ann.y1) + 24 };
  }
  if (ann.type === 'step') {
    return { x: ann.x - ann.radius, y: ann.y - ann.radius, w: ann.radius * 2, h: ann.radius * 2 };
  }
  if (ann.type === 'brush' || ann.type === 'highlighter') {
    const xs = ann.points.map((p) => p.x);
    const ys = ann.points.map((p) => p.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    return { x: minX - 8, y: minY - 8, w: Math.max(...xs) - minX + 16, h: Math.max(...ys) - minY + 16 };
  }
  if (ann.type === 'text') {
    const lines = ann.text.split('\n');
    const maxLen = Math.max(...lines.map((l) => l.length), 1);
    return {
      x: ann.x,
      y: ann.y,
      w: Math.max(ann.fontSize * 1.5, maxLen * ann.fontSize * 0.9),
      h: lines.length * ann.fontSize * 1.28,
    };
  }
  return { x: 0, y: 0, w: 0, h: 0 };
}

function hitTestAnnotation(ann: Annotation, px: number, py: number): boolean {
  const b = getAnnotationBounds(ann);
  const pad = Math.max(10, ann.strokeWidth * 1.5);
  return px >= b.x - pad && px <= b.x + b.w + pad && py >= b.y - pad && py <= b.y + b.h + pad;
}

function translateAnnotation(ann: Annotation, dx: number, dy: number): Annotation {
  if (ann.type === 'rect' || ann.type === 'ellipse' || ann.type === 'step' || ann.type === 'text') {
    return { ...ann, x: ann.x + dx, y: ann.y + dy };
  }
  if (ann.type === 'arrow') {
    return { ...ann, x1: ann.x1 + dx, y1: ann.y1 + dy, x2: ann.x2 + dx, y2: ann.y2 + dy };
  }
  return { ...ann, points: ann.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
}

function drawWeChatArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  w: number,
  fill: string
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 2) return;

  const angle = Math.atan2(dy, dx);
  const headLen = Math.min(len * 0.45, Math.max(w * 3.8, 22));
  const headWidth = headLen * 0.72;
  const shaftEnd = len - headLen * 0.65;
  const tailHalf = Math.max(1.2, w * 0.28);
  const neckHalf = Math.max(2.5, w * 0.65);

  ctx.save();
  ctx.translate(x1, y1);
  ctx.rotate(angle);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, -tailHalf);
  ctx.lineTo(shaftEnd, -neckHalf);
  ctx.lineTo(shaftEnd - headLen * 0.12, -headWidth / 2);
  ctx.lineTo(len, 0);
  ctx.lineTo(shaftEnd - headLen * 0.12, headWidth / 2);
  ctx.lineTo(shaftEnd, neckHalf);
  ctx.lineTo(0, tailHalf);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawAnnotation(ctx: CanvasRenderingContext2D, ann: Annotation, selected = false) {
  ctx.save();
  if (ann.type === 'rect') {
    ctx.strokeStyle = ann.color;
    ctx.lineWidth = ann.strokeWidth;
    ctx.lineJoin = 'round';
    ctx.strokeRect(ann.x, ann.y, ann.w, ann.h);
  } else if (ann.type === 'ellipse') {
    ctx.strokeStyle = ann.color;
    ctx.lineWidth = ann.strokeWidth;
    ctx.beginPath();
    ctx.ellipse(ann.x + ann.w / 2, ann.y + ann.h / 2, Math.abs(ann.w) / 2, Math.abs(ann.h) / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (ann.type === 'arrow') {
    drawWeChatArrow(ctx, ann.x1, ann.y1, ann.x2, ann.y2, ann.strokeWidth, ann.color);
  } else if (ann.type === 'step') {
    ctx.fillStyle = ann.color;
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = Math.max(4, ann.radius * 0.25);
    ctx.beginPath();
    ctx.arc(ann.x, ann.y, ann.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(2, ann.radius * 0.12);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = ann.color.toLowerCase() === '#ffffff' ? '#111827' : '#ffffff';
    ctx.font = `800 ${Math.round(ann.radius * 1.15)}px "Microsoft YaHei UI", "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(ann.num), ann.x, ann.y + ann.radius * 0.04);
  } else if (ann.type === 'brush' || ann.type === 'highlighter') {
    if (ann.points.length > 1) {
      ctx.strokeStyle = ann.color;
      ctx.globalAlpha = ann.type === 'highlighter' ? 0.42 : 1;
      ctx.lineWidth = ann.type === 'highlighter' ? ann.strokeWidth * 3 : ann.strokeWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(ann.points[0].x, ann.points[0].y);
      for (let i = 1; i < ann.points.length; i++) {
        ctx.lineTo(ann.points[i].x, ann.points[i].y);
      }
      ctx.stroke();
    }
  } else if (ann.type === 'text') {
    ctx.font = `700 ${ann.fontSize}px "Microsoft YaHei UI", "Segoe UI", sans-serif`;
    ctx.textBaseline = 'top';
    const lines = ann.text.split('\n');
    const lineHeight = ann.fontSize * 1.28;
    ctx.lineWidth = Math.max(2, ann.fontSize * 0.08);
    ctx.strokeStyle = ann.color.toLowerCase() === '#111827' ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.45)';
    ctx.fillStyle = ann.color;
    lines.forEach((line, i) => {
      const ly = ann.y + i * lineHeight;
      ctx.strokeText(line, ann.x, ly);
      ctx.fillText(line, ann.x, ly);
    });
  }

  if (selected) {
    const b = getAnnotationBounds(ann);
    ctx.setLineDash([8, 5]);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = Math.max(2, ann.strokeWidth * 0.45);
    ctx.strokeRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12);
  }
  ctx.restore();
}

export const WeChatEditor: React.FC<WeChatEditorProps> = ({
  sourceDataUrl,
  filePath,
  onClose,
  onSaved,
  onToast,
}) => {
  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const [imgDim, setImgDim] = useState({ width: 0, height: 0 });
  const [displayScale, setDisplayScale] = useState(1);

  const [tool, setTool] = useState<EditorTool>('rect');
  const [color, setColor] = useState('#FA5151');
  const [strokeWidth, setStrokeWidth] = useState(6);
  const [fontSize, setFontSize] = useState(28);
  const [nextStepNum, setNextStepNum] = useState(1);
  const nextStepNumRef = useRef(1);
  nextStepNumRef.current = nextStepNum;
  const [mosaicStyle, setMosaicStyle] = useState<MosaicStyle>('pixel');
  const [mosaicMode, setMosaicMode] = useState<MosaicMode>('brush');
  const [mosaicStrength, setMosaicStrength] = useState(16);

  // Vector annotations (selectable & movable!)
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const annotationsRef = useRef<Annotation[]>([]);
  annotationsRef.current = annotations;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftAnn, setDraftAnn] = useState<Annotation | null>(null);

  // Undo / Redo snapshots
  const historyRef = useRef<EditorSnapshot[]>([]);
  const historyIndexRef = useRef(-1);
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });

  // Drawing / Moving state
  const isDrawingRef = useRef(false);
  const draggingObjRef = useRef<{ id: string; lastX: number; lastY: number; moved: boolean } | null>(null);
  const lastMosaicPtRef = useRef<{ x: number; y: number } | null>(null);
  const startPtRef = useRef({ x: 0, y: 0 });
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  // Inline Text Box state (create or edit existing text annotation!)
  const [textBox, setTextBox] = useState<{ x: number; y: number; value: string; editingId?: string } | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);

  const syncHistoryFlags = () => {
    setHistoryState({
      canUndo: historyIndexRef.current > 0,
      canRedo: historyIndexRef.current < historyRef.current.length - 1,
    });
  };

  // Zero-copy snapshot for vector-only edits; only read full ImageData when baseCanvas actually mutated (mosaic/crop)
  const pushSnapshot = (
    nextAnns: Annotation[] = annotationsRef.current,
    baseMutated = false,
    stepNum = nextStepNumRef.current
  ) => {
    const canvas = baseCanvasRef.current;
    if (!canvas) return;
    const prevSnap = historyRef.current[historyIndexRef.current];
    const baseImage =
      baseMutated || !prevSnap
        ? canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height)
        : prevSnap.baseImage;
    const snap: EditorSnapshot = {
      baseImage,
      annotations: JSON.parse(JSON.stringify(nextAnns)),
      nextStepNum: stepNum,
    };
    const nextStack = historyRef.current.slice(0, historyIndexRef.current + 1);
    nextStack.push(snap);
    if (nextStack.length > 35) nextStack.shift();
    historyRef.current = nextStack;
    historyIndexRef.current = nextStack.length - 1;
    syncHistoryFlags();
  };

  const restoreSnapshot = (idx: number) => {
    const canvas = baseCanvasRef.current;
    const overlay = overlayCanvasRef.current;
    const snap = historyRef.current[idx];
    if (!canvas || !overlay || !snap) return;
    const prevSnap = historyRef.current[historyIndexRef.current];
    if (!prevSnap || prevSnap.baseImage !== snap.baseImage) {
      canvas.width = snap.baseImage.width;
      canvas.height = snap.baseImage.height;
      overlay.width = snap.baseImage.width;
      overlay.height = snap.baseImage.height;
      setImgDim({ width: snap.baseImage.width, height: snap.baseImage.height });
      canvas.getContext('2d', { willReadFrequently: true })!.putImageData(snap.baseImage, 0, 0);
    }
    const cloned = JSON.parse(JSON.stringify(snap.annotations));
    setAnnotations(cloned);
    setNextStepNum(snap.nextStepNum);
    setSelectedId(null);
    historyIndexRef.current = idx;
    syncHistoryFlags();
  };

  const handleUndo = () => {
    if (historyIndexRef.current > 0) restoreSnapshot(historyIndexRef.current - 1);
  };
  const handleRedo = () => {
    if (historyIndexRef.current < historyRef.current.length - 1) restoreSnapshot(historyIndexRef.current + 1);
  };

  // Load initial image
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const canvas = baseCanvasRef.current;
      const overlay = overlayCanvasRef.current;
      if (!canvas || !overlay) return;
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      overlay.width = img.naturalWidth;
      overlay.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      setImgDim({ width: img.naturalWidth, height: img.naturalHeight });

      const maxW = window.innerWidth - 80;
      const maxH = window.innerHeight - 205;
      const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
      setDisplayScale(Math.max(0.1, scale));

      historyRef.current = [
        { baseImage: ctx.getImageData(0, 0, canvas.width, canvas.height), annotations: [], nextStepNum: 1 },
      ];
      historyIndexRef.current = 0;
      syncHistoryFlags();
    };
    img.src = sourceDataUrl;
  }, [sourceDataUrl]);

  // Redraw vector overlay canvas whenever annotations / selection / draft / crop changes
  useEffect(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d')!;
    ctx.clearRect(0, 0, overlay.width, overlay.height);

    for (const ann of annotations) {
      if (textBox?.editingId === ann.id) continue;
      drawAnnotation(ctx, ann, ann.id === selectedId);
    }
    if (draftAnn) {
      drawAnnotation(ctx, draftAnn, false);
    }
    if (cropRect) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(0, 0, overlay.width, overlay.height);
      ctx.clearRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
      ctx.strokeStyle = '#07C160';
      ctx.lineWidth = Math.max(2, Math.round(2 / Math.max(displayScale, 0.25)));
      ctx.strokeRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
    }
  }, [annotations, selectedId, draftAnn, cropRect, displayScale, textBox?.editingId]);

  const deleteSelected = () => {
    if (!selectedId) return;
    const next = annotationsRef.current.filter((a) => a.id !== selectedId);
    setAnnotations(next);
    setSelectedId(null);
    pushSnapshot(next);
  };

  // Keyboard shortcuts inside editor
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (textBox) {
        if (e.key === 'Escape') setTextBox(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleCopy();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        deleteSelected();
      } else if (e.key === 'Escape') {
        if (selectedId) setSelectedId(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [textBox, selectedId]);

  useEffect(() => {
    if (textBox) setTimeout(() => textInputRef.current?.focus(), 20);
  }, [textBox]);

  const getCanvasPoint = (e: React.MouseEvent): { x: number; y: number } => {
    const canvas = overlayCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(canvas.width, ((e.clientX - rect.left) * canvas.width) / rect.width)),
      y: Math.max(0, Math.min(canvas.height, ((e.clientY - rect.top) * canvas.height) / rect.height)),
    };
  };

  const effectiveStroke = Math.max(strokeWidth, Math.round(strokeWidth / Math.max(displayScale, 0.25)));
  const effectiveFontSize = Math.round(fontSize / Math.max(displayScale, 0.25));
  const effectiveStepRadius = Math.max(18, Math.round(20 / Math.max(displayScale, 0.25)));

  const applyMosaicRegion = (
    ctx: CanvasRenderingContext2D,
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    style: MosaicStyle,
    blockSize: number
  ) => {
    const x = Math.max(0, Math.floor(rx));
    const y = Math.max(0, Math.floor(ry));
    const w = Math.min(ctx.canvas.width - x, Math.ceil(rw));
    const h = Math.min(ctx.canvas.height - y, Math.ceil(rh));
    if (w <= 1 || h <= 1) return;

    if (style === 'blur') {
      const blurPx = Math.max(4, Math.round(blockSize * 0.7));
      const pad = blurPx * 2;
      const sx = Math.max(0, x - pad);
      const sy = Math.max(0, y - pad);
      const sw = Math.min(ctx.canvas.width - sx, w + (x - sx) + pad);
      const sh = Math.min(ctx.canvas.height - sy, h + (y - sy) + pad);
      const tmp = document.createElement('canvas');
      tmp.width = sw;
      tmp.height = sh;
      const tctx = tmp.getContext('2d')!;
      tctx.filter = `blur(${blurPx}px)`;
      tctx.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
      ctx.drawImage(tmp, x - sx, y - sy, w, h, x, y, w, h);
      return;
    }

    const bs = Math.max(4, Math.round(blockSize));
    const imgData = ctx.getImageData(x, y, w, h);
    const data = imgData.data;
    for (let by = 0; by < h; by += bs) {
      for (let bx = 0; bx < w; bx += bs) {
        const bw = Math.min(bs, w - bx);
        const bh = Math.min(bs, h - by);
        let r = 0, g = 0, b = 0, a = 0, count = 0;
        for (let py = by; py < by + bh; py++) {
          for (let px = bx; px < bx + bw; px++) {
            const idx = (py * w + px) * 4;
            r += data[idx]; g += data[idx + 1]; b += data[idx + 2]; a += data[idx + 3];
            count++;
          }
        }
        r = Math.round(r / count); g = Math.round(g / count); b = Math.round(b / count); a = Math.round(a / count);
        for (let py = by; py < by + bh; py++) {
          for (let px = bx; px < bx + bw; px++) {
            const idx = (py * w + px) * 4;
            data[idx] = r; data[idx + 1] = g; data[idx + 2] = b; data[idx + 3] = a;
          }
        }
      }
    }
    ctx.putImageData(imgData, x, y);
  };

  const commitTextBox = (): Annotation[] => {
    if (!textBox) return annotationsRef.current;
    const txt = textBox.value.trim();
    let next = annotationsRef.current;
    if (textBox.editingId) {
      next = txt
        ? annotationsRef.current.map((a) =>
            a.id === textBox.editingId && a.type === 'text' ? { ...a, text: txt, color, fontSize: effectiveFontSize } : a
          )
        : annotationsRef.current.filter((a) => a.id !== textBox.editingId);
      annotationsRef.current = next;
      setAnnotations(next);
      pushSnapshot(next);
    } else if (txt) {
      const ann: Annotation = {
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'text',
        x: textBox.x,
        y: textBox.y,
        text: txt,
        color,
        strokeWidth: effectiveStroke,
        fontSize: effectiveFontSize,
      };
      next = [...annotationsRef.current, ann];
      annotationsRef.current = next;
      setAnnotations(next);
      setSelectedId(ann.id);
      pushSnapshot(next);
    }
    setTextBox(null);
    return next;
  };

  // Update color of currently selected annotation immediately!
  const handlePickColor = (c: string) => {
    setColor(c);
    if (selectedId) {
      const next = annotationsRef.current.map((a) => (a.id === selectedId ? { ...a, color: c } : a));
      setAnnotations(next);
      pushSnapshot(next);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (textBox) {
      commitTextBox();
      return;
    }
    const pt = getCanvasPoint(e);

    if (tool === 'select') {
      // Hit-test topmost annotation first
      let hit: Annotation | null = null;
      for (let i = annotationsRef.current.length - 1; i >= 0; i--) {
        if (hitTestAnnotation(annotationsRef.current[i], pt.x, pt.y)) {
          hit = annotationsRef.current[i];
          break;
        }
      }
      if (hit) {
        setSelectedId(hit.id);
        draggingObjRef.current = { id: hit.id, lastX: pt.x, lastY: pt.y, moved: false };
      } else {
        setSelectedId(null);
      }
      return;
    }

    if (tool === 'step') {
      const nextNum = nextStepNum + 1;
      const ann: Annotation = {
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'step',
        x: pt.x,
        y: pt.y,
        num: nextStepNum,
        radius: effectiveStepRadius,
        color,
        strokeWidth: effectiveStroke,
      };
      const next = [...annotationsRef.current, ann];
      setAnnotations(next);
      setSelectedId(ann.id);
      setNextStepNum(nextNum);
      pushSnapshot(next, false, nextNum);
      return;
    }

    if (tool === 'text') {
      setTextBox({ x: pt.x, y: pt.y, value: '' });
      return;
    }

    setSelectedId(null);
    isDrawingRef.current = true;
    startPtRef.current = pt;

    if (tool === 'brush' || tool === 'highlighter') {
      setDraftAnn({
        id: 'draft',
        type: tool,
        points: [pt],
        color,
        strokeWidth: effectiveStroke,
      });
    } else if (tool === 'mosaic' && mosaicMode === 'brush' && baseCanvasRef.current) {
      const ctx = baseCanvasRef.current.getContext('2d', { willReadFrequently: true })!;
      const brushRadius = Math.max(18, effectiveStroke * 3.2);
      const block = Math.max(6, Math.round(mosaicStrength / Math.max(displayScale, 0.3)));
      lastMosaicPtRef.current = pt;
      applyMosaicRegion(ctx, pt.x - brushRadius, pt.y - brushRadius, brushRadius * 2, brushRadius * 2, mosaicStyle, block);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    const pt = getCanvasPoint(e);
    for (let i = annotationsRef.current.length - 1; i >= 0; i--) {
      const a = annotationsRef.current[i];
      if (a.type === 'text' && hitTestAnnotation(a, pt.x, pt.y)) {
        setFontSize(Math.max(14, Math.min(72, Math.round(a.fontSize * Math.max(displayScale, 0.25)))));
        setTextBox({ x: a.x, y: a.y, value: a.text, editingId: a.id });
        setColor(a.color);
        return;
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const pt = getCanvasPoint(e);

    if (draggingObjRef.current) {
      const dx = pt.x - draggingObjRef.current.lastX;
      const dy = pt.y - draggingObjRef.current.lastY;
      if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1) {
        draggingObjRef.current.moved = true;
      }
      draggingObjRef.current.lastX = pt.x;
      draggingObjRef.current.lastY = pt.y;
      const targetId = draggingObjRef.current.id;
      setAnnotations((prev) => prev.map((a) => (a.id === targetId ? translateAnnotation(a, dx, dy) : a)));
      return;
    }

    if (!isDrawingRef.current) return;
    const sx = startPtRef.current.x;
    const sy = startPtRef.current.y;

    if (tool === 'rect' || tool === 'ellipse') {
      setDraftAnn({
        id: 'draft',
        type: tool,
        x: sx,
        y: sy,
        w: pt.x - sx,
        h: pt.y - sy,
        color,
        strokeWidth: effectiveStroke,
      });
    } else if (tool === 'arrow') {
      setDraftAnn({
        id: 'draft',
        type: 'arrow',
        x1: sx,
        y1: sy,
        x2: pt.x,
        y2: pt.y,
        color,
        strokeWidth: effectiveStroke,
      });
    } else if (tool === 'brush' || tool === 'highlighter') {
      setDraftAnn((prev) =>
        prev && (prev.type === 'brush' || prev.type === 'highlighter')
          ? { ...prev, points: [...prev.points, pt] }
          : prev
      );
    } else if (tool === 'mosaic') {
      if (mosaicMode === 'brush' && baseCanvasRef.current) {
        const bctx = baseCanvasRef.current.getContext('2d', { willReadFrequently: true })!;
        const brushRadius = Math.max(18, effectiveStroke * 3.2);
        const block = Math.max(6, Math.round(mosaicStrength / Math.max(displayScale, 0.3)));
        const prevPt = lastMosaicPtRef.current || pt;
        const dist = Math.hypot(pt.x - prevPt.x, pt.y - prevPt.y);
        const stepLen = Math.max(8, brushRadius * 0.65);
        const steps = Math.max(1, Math.ceil(dist / stepLen));
        for (let s = 1; s <= steps; s++) {
          const ix = prevPt.x + ((pt.x - prevPt.x) * s) / steps;
          const iy = prevPt.y + ((pt.y - prevPt.y) * s) / steps;
          applyMosaicRegion(bctx, ix - brushRadius, iy - brushRadius, brushRadius * 2, brushRadius * 2, mosaicStyle, block);
        }
        lastMosaicPtRef.current = pt;
      } else {
        setDraftAnn({
          id: 'draft',
          type: 'rect',
          x: sx,
          y: sy,
          w: pt.x - sx,
          h: pt.y - sy,
          color: '#07C160',
          strokeWidth: Math.max(2, effectiveStroke * 0.5),
        });
      }
    } else if (tool === 'crop') {
      setCropRect({
        x: Math.round(Math.min(sx, pt.x)),
        y: Math.round(Math.min(sy, pt.y)),
        w: Math.round(Math.abs(pt.x - sx)),
        h: Math.round(Math.abs(pt.y - sy)),
      });
    }
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    if (draggingObjRef.current) {
      const wasMoved = draggingObjRef.current.moved;
      draggingObjRef.current = null;
      if (wasMoved) pushSnapshot(annotationsRef.current, false);
      return;
    }

    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastMosaicPtRef.current = null;
    const pt = getCanvasPoint(e);
    const sx = startPtRef.current.x;
    const sy = startPtRef.current.y;

    if (tool === 'crop') return;

    if (tool === 'mosaic') {
      setDraftAnn(null);
      if (mosaicMode === 'box' && baseCanvasRef.current) {
        const rx = Math.min(sx, pt.x);
        const ry = Math.min(sy, pt.y);
        const rw = Math.abs(pt.x - sx);
        const rh = Math.abs(pt.y - sy);
        if (rw > 4 && rh > 4) {
          const bctx = baseCanvasRef.current.getContext('2d', { willReadFrequently: true })!;
          const block = Math.max(6, Math.round(mosaicStrength / Math.max(displayScale, 0.3)));
          applyMosaicRegion(bctx, rx, ry, rw, rh, mosaicStyle, block);
          pushSnapshot(annotationsRef.current, true);
        }
      } else {
        pushSnapshot(annotationsRef.current, true);
      }
      return;
    }

    if (draftAnn) {
      const committed: Annotation = {
        ...draftAnn,
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      };
      setDraftAnn(null);
      const next = [...annotationsRef.current, committed];
      setAnnotations(next);
      setSelectedId(committed.id);
      pushSnapshot(next);
    }
  };

  const flattenToCanvas = (anns: Annotation[] = annotationsRef.current): HTMLCanvasElement => {
    const base = baseCanvasRef.current!;
    const out = document.createElement('canvas');
    out.width = base.width;
    out.height = base.height;
    const ctx = out.getContext('2d')!;
    ctx.drawImage(base, 0, 0);
    for (const ann of anns) {
      drawAnnotation(ctx, ann, false);
    }
    return out;
  };

  const applyCrop = () => {
    if (!cropRect || cropRect.w < 4 || cropRect.h < 4 || !baseCanvasRef.current || !overlayCanvasRef.current) return;
    // Flatten annotations first, then crop cleanly
    const flat = flattenToCanvas();
    const fctx = flat.getContext('2d', { willReadFrequently: true })!;
    const cropped = fctx.getImageData(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
    baseCanvasRef.current.width = cropRect.w;
    baseCanvasRef.current.height = cropRect.h;
    overlayCanvasRef.current.width = cropRect.w;
    overlayCanvasRef.current.height = cropRect.h;
    baseCanvasRef.current.getContext('2d', { willReadFrequently: true })!.putImageData(cropped, 0, 0);
    setImgDim({ width: cropRect.w, height: cropRect.h });
    setAnnotations([]);
    setSelectedId(null);
    setCropRect(null);
    pushSnapshot([], true);
    onToast(`已裁剪为 ${cropRect.w} × ${cropRect.h}`);
  };

  const exportDataUrl = () => {
    const finalAnns = textBox ? commitTextBox() : annotationsRef.current;
    return flattenToCanvas(finalAnns).toDataURL('image/png');
  };

  const handleCopy = async () => {
    await window.kantu.copyImageToClipboard(exportDataUrl());
    onToast('已复制编辑后的图片到剪贴板！');
  };

  const handleSaveAs = async () => {
    const baseName = filePath.replace(/\.[^/.]+$/, '');
    const outPath = await window.kantu.saveFileDialog(`${baseName}_edited.png`);
    if (!outPath) return;
    await window.kantu.saveDataUrl(exportDataUrl(), outPath);
    onSaved(outPath, false);
  };

  const canOverwrite = /\.(png|jpe?g|webp|bmp)$/i.test(filePath);
  const handleOverwrite = async () => {
    if (!canOverwrite) return handleSaveAs();
    const ok = window.confirm('确定直接覆盖保存原文件吗？（原图 EXIF 元数据将被清除；如需保留原图请点「另存为」）');
    if (!ok) return;
    await window.kantu.saveDataUrl(exportDataUrl(), filePath);
    onSaved(filePath, true);
  };

  return (
    <div className="editor-overlay">
      {/* Top Status Strip */}
      <div
        style={{
          height: 38,
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 16px',
          fontSize: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>标注编辑</span>
          <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
            {imgDim.width} × {imgDim.height} · {Math.round(displayScale * 100)}% · 切换「选择」可移动或删除标注
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="tb-btn" onClick={() => setDisplayScale((s) => Math.max(0.15, Number((s - 0.1).toFixed(2))))}>
            缩小视图
          </button>
          <button className="tb-btn" onClick={() => setDisplayScale((s) => Math.min(3, Number((s + 0.1).toFixed(2))))}>
            放大视图
          </button>
          <button className="tb-btn" onClick={onClose}>
            <X size={15} />
            <span>退出编辑 (Esc)</span>
          </button>
        </div>
      </div>

      {/* Canvas Stage */}
      <div className="editor-canvas-wrap">
        <div
          style={{
            position: 'relative',
            width: Math.round(imgDim.width * displayScale),
            height: Math.round(imgDim.height * displayScale),
            boxShadow: '0 16px 60px rgba(0,0,0,0.65)',
            flexShrink: 0,
          }}
        >
          <canvas ref={baseCanvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
          <canvas
            ref={overlayCanvasRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onDoubleClick={handleDoubleClick}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              cursor: tool === 'select' ? 'move' : tool === 'text' ? 'text' : 'crosshair',
              display: 'block',
            }}
          />

          {/* Live Inline Text Box */}
          {textBox && (
            <textarea
              ref={textInputRef}
              value={textBox.value}
              onChange={(e) => setTextBox({ ...textBox, value: e.target.value })}
              onBlur={commitTextBox}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  commitTextBox();
                }
              }}
              placeholder="输入标注文字..."
              style={{
                position: 'absolute',
                left: textBox.x * displayScale,
                top: textBox.y * displayScale,
                minWidth: 160,
                minHeight: 40,
                fontSize: `${fontSize}px`,
                fontWeight: 700,
                color,
                background: 'rgba(0,0,0,0.45)',
                border: '1.5px dashed #07C160',
                borderRadius: 6,
                padding: '4px 8px',
                outline: 'none',
                resize: 'both',
                zIndex: 10,
              }}
            />
          )}

          {/* Crop confirm bar */}
          {cropRect && cropRect.w > 10 && cropRect.h > 10 && (
            <div
              style={{
                position: 'absolute',
                left: Math.max(8, Math.min(cropRect.x * displayScale, imgDim.width * displayScale - 190)),
                top: Math.max(8, Math.min((cropRect.y + cropRect.h) * displayScale + 8, imgDim.height * displayScale - 44)),
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: 8,
                padding: '5px 8px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                boxShadow: 'var(--shadow-md)',
                zIndex: 20,
              }}
            >
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {cropRect.w} × {cropRect.h}
              </span>
              <button className="btn btn-success" style={{ height: 26, padding: '0 10px', fontSize: 12 }} onClick={applyCrop}>
                <Check size={13} /> 裁剪
              </button>
              <button className="btn btn-secondary" style={{ height: 26, padding: '0 8px', fontSize: 12 }} onClick={() => setCropRect(null)}>
                取消
              </button>
            </div>
          )}
        </div>
      </div>

      {/* WeChat-Style Floating Bottom Toolbar */}
      <div className="wechat-bar">
        <div className="wechat-bar-row">
          {(
            [
              { id: 'select', label: '选择/移动', icon: MousePointer2 },
              { id: 'rect', label: '画框', icon: Square },
              { id: 'ellipse', label: '椭圆', icon: Circle },
              { id: 'arrow', label: '箭头', icon: ArrowUpRight },
              { id: 'step', label: '序号①②③', icon: Hash },
              { id: 'brush', label: '画笔', icon: PenTool },
              { id: 'highlighter', label: '荧光笔', icon: Highlighter },
              { id: 'text', label: '文字', icon: Type },
              { id: 'mosaic', label: '马赛克', icon: Grid },
              { id: 'crop', label: '裁剪', icon: Crop },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                className={`wechat-tool ${tool === t.id ? 'active' : ''}`}
                onClick={() => {
                  if (cropRect) setCropRect(null);
                  setTool(t.id);
                }}
              >
                <Icon size={15} />
                <span>{t.label}</span>
              </button>
            );
          })}

          <div className="tool-sep" />

          {selectedId && (
            <button className="wechat-tool" style={{ color: '#f87171' }} onClick={deleteSelected} title="删除选中标注 (Delete)">
              <Trash2 size={15} />
            </button>
          )}
          <button className="wechat-tool" disabled={!historyState.canUndo} onClick={handleUndo} title="撤销 (Ctrl+Z)">
            <Undo2 size={15} />
          </button>
          <button className="wechat-tool" disabled={!historyState.canRedo} onClick={handleRedo} title="重做 (Ctrl+Y)">
            <Redo2 size={15} />
          </button>

          <div className="tool-sep" />

          <button className="btn btn-secondary" style={{ height: 32, padding: '0 11px', fontSize: 12 }} onClick={handleCopy}>
            <Copy size={14} /> 复制
          </button>
          <button className="btn btn-secondary" style={{ height: 32, padding: '0 11px', fontSize: 12 }} onClick={handleSaveAs}>
            <Download size={14} /> 另存为
          </button>
          <button className="btn btn-success" style={{ height: 32, padding: '0 14px', fontSize: 12 }} onClick={handleOverwrite}>
            <Save size={14} /> {canOverwrite ? '覆盖原图保存' : '导出图片'}
          </button>
        </div>

        {/* Row 2: Contextual Options */}
        <div
          className="wechat-bar-row"
          style={{ borderTop: '1px solid var(--border)', paddingTop: 7, justifyContent: 'center', gap: 12 }}
        >
          {tool === 'mosaic' ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>方式:</span>
                <button className={`wechat-tool ${mosaicMode === 'brush' ? 'active' : ''}`} style={{ height: 26 }} onClick={() => setMosaicMode('brush')}>
                  涂抹打码
                </button>
                <button className={`wechat-tool ${mosaicMode === 'box' ? 'active' : ''}`} style={{ height: 26 }} onClick={() => setMosaicMode('box')}>
                  框选打码
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>样式:</span>
                <button className={`wechat-tool ${mosaicStyle === 'pixel' ? 'active' : ''}`} style={{ height: 26 }} onClick={() => setMosaicStyle('pixel')}>
                  像素格子
                </button>
                <button className={`wechat-tool ${mosaicStyle === 'blur' ? 'active' : ''}`} style={{ height: 26 }} onClick={() => setMosaicStyle('blur')}>
                  高斯模糊
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>强度: {mosaicStrength}</span>
                <input type="range" min={6} max={36} value={mosaicStrength} onChange={(e) => setMosaicStrength(Number(e.target.value))} style={{ width: 96 }} />
              </div>
            </>
          ) : tool === 'crop' ? (
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>在画面上按住鼠标左键拖动框选裁剪区域，松开后点击「裁剪」确认</span>
          ) : (
            <>
              {tool === 'step' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 12, color: 'var(--text-primary)' }}>下一个序号: <strong>{nextStepNum}</strong></span>
                  <button className="wechat-tool" style={{ height: 24, fontSize: 11 }} onClick={() => setNextStepNum(1)}>
                    重置为 1
                  </button>
                </div>
              )}

              {tool === 'text' ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>字号: {fontSize}px</span>
                  <input type="range" min={14} max={72} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} style={{ width: 100 }} />
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {STROKE_SIZES.map((s) => (
                    <button
                      key={s.value}
                      onClick={() => setStrokeWidth(s.value)}
                      title={`线条粗细：${s.label}`}
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: strokeWidth === s.value ? 'var(--bg-active)' : 'var(--seg-bg)',
                      }}
                    >
                      <span
                        style={{
                          width: s.dot,
                          height: s.dot,
                          borderRadius: '50%',
                          background: strokeWidth === s.value ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      />
                    </button>
                  ))}
                </div>
              )}

              <div className="tool-sep" />

              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                {WECHAT_COLORS.map((c) => (
                  <button
                    key={c}
                    className={`color-dot ${color === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => handlePickColor(c)}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
