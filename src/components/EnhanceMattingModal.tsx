import React, { useEffect, useRef, useState } from 'react';
import { Copy, Download, FileCheck2, RotateCcw, Save, Scissors, Sliders, X } from 'lucide-react';
import { LoadedImageResult } from '../types';

interface EnhanceMattingModalProps {
  sourceDataUrl: string;
  currentImage: LoadedImageResult;
  initialTab?: 'doc' | 'matting';
  onSaved: (savedPath: string, overwritten: boolean) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

type MattingMode = 'bg-remove' | 'red-stamp' | 'signature';

export const EnhanceMattingModal: React.FC<EnhanceMattingModalProps> = ({
  sourceDataUrl,
  currentImage,
  initialTab = 'doc',
  onSaved,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<'doc' | 'matting'>(initialTab);
  const baseImgRef = useRef<HTMLImageElement | null>(null);
  const previewSrcRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  // Tab 1: Document Bleach & Color Adjustments
  const [docPreset, setDocPreset] = useState<'none' | 'bleach' | 'bw-scan' | 'vivid'>('bleach');
  const [brightness, setBrightness] = useState(105);
  const [contrast, setContrast] = useState(125);
  const [saturation, setSaturation] = useState(100);
  const [bleachStrength, setBleachStrength] = useState(48);

  // Tab 2: Local Offline Matting / ID Photo / Stamp / Signature
  const [mattingMode, setMattingMode] = useState<MattingMode>('bg-remove');
  const [tolerance, setTolerance] = useState(46);
  const [feather, setFeather] = useState(18);
  const [replaceBg, setReplaceBg] = useState<'transparent' | '#ffffff' | '#438EDB' | '#D9232E'>('transparent');

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      baseImgRef.current = img;
      // Create a fast <=1100px preview source so live slider dragging stays 60fps even on 24MP photos
      const maxDim = 1100;
      const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const pCanvas = document.createElement('canvas');
      pCanvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
      pCanvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
      pCanvas.getContext('2d')!.drawImage(img, 0, 0, pCanvas.width, pCanvas.height);
      previewSrcRef.current = pCanvas;
      setReady(true);
    };
    img.src = sourceDataUrl;
  }, [sourceDataUrl]);

  const processSourceIntoCanvas = (src: HTMLImageElement | HTMLCanvasElement, canvas: HTMLCanvasElement) => {
    const w = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
    const h = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

    if (tab === 'doc') {
      ctx.save();
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${
        docPreset === 'bw-scan' ? 0 : saturation
      }%)`;
      ctx.drawImage(src, 0, 0, w, h);
      ctx.restore();

      if (docPreset === 'bleach' || docPreset === 'bw-scan') {
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        const whiteCut = 255 - bleachStrength;
        const blackCut = docPreset === 'bw-scan' ? Math.min(whiteCut - 15, 130) : 24;
        const span = Math.max(10, whiteCut - blackCut);

        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;

          if (docPreset === 'bw-scan') {
            const v = luma >= whiteCut ? 255 : luma <= blackCut ? 0 : Math.round(((luma - blackCut) / span) * 255);
            d[i] = v;
            d[i + 1] = v;
            d[i + 2] = v;
          } else {
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const chroma = maxC - minC;
            if (luma >= whiteCut && chroma < 38) {
              d[i] = 255;
              d[i + 1] = 255;
              d[i + 2] = 255;
            } else if (luma > whiteCut - 35 && chroma < 32) {
              const t = (luma - (whiteCut - 35)) / 35;
              d[i] = Math.round(r + (255 - r) * t);
              d[i + 1] = Math.round(g + (255 - g) * t);
              d[i + 2] = Math.round(b + (255 - b) * t);
            }
          }
        }
        ctx.putImageData(imgData, 0, 0);
      }
      return;
    }

    // Tab 2: Local Offline Matting / Stamp / Signature
    ctx.drawImage(src, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;

    if (mattingMode === 'red-stamp') {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const redness = r - Math.max(g, b);
        if (redness < tolerance) {
          d[i + 3] = 0;
        } else {
          const alpha = Math.min(255, Math.round(((redness - tolerance) / Math.max(12, feather + 15)) * 255));
          d[i] = Math.min(255, r + 20);
          d[i + 1] = Math.max(0, g - 15);
          d[i + 2] = Math.max(0, b - 15);
          d[i + 3] = alpha;
        }
      }
      ctx.putImageData(imgData, 0, 0);
    } else if (mattingMode === 'signature') {
      const cut = 255 - tolerance * 2;
      for (let i = 0; i < d.length; i += 4) {
        const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (luma >= cut) {
          d[i + 3] = 0;
        } else {
          const alpha = Math.min(255, Math.round(((cut - luma) / Math.max(12, feather + 20)) * 255));
          d[i] = 15;
          d[i + 1] = 20;
          d[i + 2] = 30;
          d[i + 3] = alpha;
        }
      }
      ctx.putImageData(imgData, 0, 0);
    } else {
      const corners = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + (w - 1)) * 4];
      let bgR = 0, bgG = 0, bgB = 0;
      for (const idx of corners) {
        bgR += d[idx];
        bgG += d[idx + 1];
        bgB += d[idx + 2];
      }
      bgR /= 4;
      bgG /= 4;
      bgB /= 4;

      const visited = new Uint8Array(w * h);
      const distMap = new Float32Array(w * h);
      const maxDist = tolerance * 2.2;
      const queue = new Int32Array(w * h);
      let qHead = 0;
      let qTail = 0;

      const tryPush = (x: number, y: number) => {
        const p = y * w + x;
        if (visited[p]) return;
        const idx = p * 4;
        const dist = Math.hypot(d[idx] - bgR, d[idx + 1] - bgG, d[idx + 2] - bgB);
        if (dist <= maxDist) {
          visited[p] = 1;
          distMap[p] = dist;
          queue[qTail++] = p;
        }
      };

      for (let x = 0; x < w; x++) {
        tryPush(x, 0);
        tryPush(x, h - 1);
      }
      for (let y = 0; y < h; y++) {
        tryPush(0, y);
        tryPush(w - 1, y);
      }

      while (qHead < qTail) {
        const p = queue[qHead++];
        const x = p % w;
        const y = (p - x) / w;
        if (x > 0) tryPush(x - 1, y);
        if (x + 1 < w) tryPush(x + 1, y);
        if (y > 0) tryPush(x, y - 1);
        if (y + 1 < h) tryPush(x, y + 1);
      }

      const hardCut = Math.max(0, maxDist - feather * 2.2);
      for (let p = 0; p < w * h; p++) {
        if (!visited[p]) continue;
        const idx = p * 4;
        const dist = distMap[p];
        if (dist <= hardCut || feather === 0) {
          d[idx + 3] = 0;
        } else {
          const t = (dist - hardCut) / Math.max(1, maxDist - hardCut);
          d[idx + 3] = Math.round(d[idx + 3] * t);
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }

    if (replaceBg !== 'transparent') {
      const tmp = document.createElement('canvas');
      tmp.width = w;
      tmp.height = h;
      const tctx = tmp.getContext('2d')!;
      tctx.fillStyle = replaceBg;
      tctx.fillRect(0, 0, w, h);
      tctx.drawImage(canvas, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(tmp, 0, 0);
    }
  };

  // Run live preview on capped downscaled canvas via requestAnimationFrame
  useEffect(() => {
    if (!ready || !previewSrcRef.current || !previewCanvasRef.current) return;
    const raf = requestAnimationFrame(() => {
      if (previewSrcRef.current && previewCanvasRef.current) {
        processSourceIntoCanvas(previewSrcRef.current, previewCanvasRef.current);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [ready, tab, docPreset, brightness, contrast, saturation, bleachStrength, mattingMode, tolerance, feather, replaceBg]);

  const renderFullResDataUrl = (): string => {
    const out = document.createElement('canvas');
    processSourceIntoCanvas(baseImgRef.current!, out);
    return out.toDataURL('image/png');
  };

  const applyDocPreset = (p: 'none' | 'bleach' | 'bw-scan' | 'vivid') => {
    setDocPreset(p);
    if (p === 'none') {
      setBrightness(100);
      setContrast(100);
      setSaturation(100);
    } else if (p === 'bleach') {
      setBrightness(106);
      setContrast(126);
      setSaturation(105);
      setBleachStrength(48);
    } else if (p === 'bw-scan') {
      setBrightness(108);
      setContrast(155);
      setSaturation(0);
      setBleachStrength(58);
    } else {
      setBrightness(104);
      setContrast(114);
      setSaturation(122);
    }
  };

  const handleCopy = async () => {
    if (!baseImgRef.current) return;
    await window.kantu.copyImageToClipboard(renderFullResDataUrl());
    onToast('已复制全分辨率处理结果到剪贴板！');
  };

  const handleSaveAs = async () => {
    if (!baseImgRef.current) return;
    const base = currentImage.filePath.replace(/\.[^/.]+$/, '');
    const suffix = tab === 'doc' ? '_scan' : '_cutout';
    const outPath = await window.kantu.saveFileDialog(`${base}${suffix}.png`);
    if (!outPath) return;
    await window.kantu.saveDataUrl(renderFullResDataUrl(), outPath);
    onSaved(outPath, false);
  };

  const canOverwrite = /\.(png|jpe?g|webp|bmp)$/i.test(currentImage.filePath);
  const handleOverwrite = async () => {
    if (!baseImgRef.current) return;
    if (!canOverwrite || (tab === 'matting' && replaceBg === 'transparent' && !/\.png$/i.test(currentImage.filePath))) {
      return handleSaveAs();
    }
    const ok = window.confirm('确定直接覆盖保存原文件吗？（如需保留原图请点「另存为 PNG」）');
    if (!ok) return;
    await window.kantu.saveDataUrl(renderFullResDataUrl(), currentImage.filePath);
    onSaved(currentImage.filePath, true);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 1020, height: '86vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {tab === 'doc' ? (
              <FileCheck2 size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
            ) : (
              <Scissors size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
            )}
            <span>图像调整与抠图</span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div className="apple-segmented">
              <button
                className={`apple-seg-item ${tab === 'doc' ? 'active' : ''}`}
                onClick={() => setTab('doc')}
              >
                <Sliders size={13} strokeWidth={1.75} /> 文档漂白与调色
              </button>
              <button
                className={`apple-seg-item ${tab === 'matting' ? 'active' : ''}`}
                onClick={() => setTab('matting')}
              >
                <Scissors size={13} strokeWidth={1.75} /> 抠图 · 换底 · 印章
              </button>
            </div>
            <button className="tb-btn" onClick={onClose}>
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 18, overflow: 'hidden' }}>
          {/* Live Preview with checkerboard so transparent cutouts show cleanly! */}
          <div
            className="bg-checker"
            style={{
              borderRadius: 12,
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              padding: 12,
            }}
          >
            <canvas
              ref={previewCanvasRef}
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 4, boxShadow: '0 8px 28px rgba(0,0,0,0.45)' }}
            />
          </div>

          {/* Right Controls */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
            {tab === 'doc' ? (
              <>
                <div>
                  <label className="field-label">一键场景预设</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    {(
                      [
                        { id: 'bleach', label: '彩色文档漂白（保红章）' },
                        { id: 'bw-scan', label: '黑白高清扫描件' },
                        { id: 'vivid', label: '通透鲜艳增强' },
                        { id: 'none', label: '还原原图' },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        className={`btn ${docPreset === p.id ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ height: 34, fontSize: 12 }}
                        onClick={() => applyDocPreset(p.id)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {(docPreset === 'bleach' || docPreset === 'bw-scan') && (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <label className="field-label">去底灰漂白力度</label>
                      <span style={{ fontSize: 12, color: 'var(--accent-text)' }}>{bleachStrength}</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={110}
                      value={bleachStrength}
                      onChange={(e) => setBleachStrength(Number(e.target.value))}
                      style={{ width: '100%' }}
                    />
                  </div>
                )}

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <label className="field-label">亮度</label>
                    <span style={{ fontSize: 12, color: 'var(--accent-text)' }}>{brightness}%</span>
                  </div>
                  <input type="range" min={50} max={180} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} style={{ width: '100%' }} />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <label className="field-label">对比度</label>
                    <span style={{ fontSize: 12, color: 'var(--accent-text)' }}>{contrast}%</span>
                  </div>
                  <input type="range" min={50} max={220} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} style={{ width: '100%' }} />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <label className="field-label">饱和度</label>
                    <span style={{ fontSize: 12, color: 'var(--accent-text)' }}>{saturation}%</span>
                  </div>
                  <input type="range" min={0} max={200} value={saturation} onChange={(e) => setSaturation(Number(e.target.value))} style={{ width: '100%' }} />
                </div>

                <button className="btn btn-secondary" onClick={() => applyDocPreset('none')}>
                  <RotateCcw size={14} /> 重置参数
                </button>
              </>
            ) : (
              <>
                <div>
                  <label className="field-label">抠图 / 提取模式（100% 离线实时处理）</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {(
                      [
                        { id: 'bg-remove', label: '智能去除背景（证件照 / 商品纯色底）' },
                        { id: 'red-stamp', label: '一键提取电子红章（保留印章，背景变透明）' },
                        { id: 'signature', label: '一键提取手写电子签名（白纸黑字变透明 PNG）' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        className={`btn ${mattingMode === m.id ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ justifyContent: 'flex-start', height: 36, fontSize: 12 }}
                        onClick={() => setMattingMode(m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <label className="field-label">抠图容差 / 阈值</label>
                    <span style={{ fontSize: 12, color: 'var(--accent-text)' }}>{tolerance}</span>
                  </div>
                  <input type="range" min={10} max={100} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} style={{ width: '100%' }} />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <label className="field-label">边缘柔和羽化</label>
                    <span style={{ fontSize: 12, color: 'var(--accent-text)' }}>{feather}</span>
                  </div>
                  <input type="range" min={0} max={50} value={feather} onChange={(e) => setFeather(Number(e.target.value))} style={{ width: '100%' }} />
                </div>

                <div>
                  <label className="field-label">背景替换（证件照一键换底色）</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                    {(
                      [
                        { id: 'transparent', label: '透明底', bg: 'repeating-conic-gradient(#334155 0% 25%, #1e293b 0% 50%) 50% / 12px 12px' },
                        { id: '#ffffff', label: '纯白底', bg: '#ffffff' },
                        { id: '#438EDB', label: '证件蓝', bg: '#438EDB' },
                        { id: '#D9232E', label: '证件红', bg: '#D9232E' },
                      ] as const
                    ).map((bg) => (
                      <button
                        key={bg.id}
                        onClick={() => setReplaceBg(bg.id)}
                        style={{
                          padding: '8px 4px',
                          borderRadius: 8,
                          border: replaceBg === bg.id ? '2px solid #38bdf8' : '1px solid var(--border-strong)',
                          background: 'var(--bg-surface-2)',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 5,
                          fontSize: 11.5,
                        }}
                      >
                        <span style={{ width: 24, height: 24, borderRadius: 6, background: bg.bg, border: '1px solid rgba(255,255,255,0.25)' }} />
                        <span>{bg.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>
            关闭
          </button>
          <button className="btn btn-secondary" onClick={handleCopy}>
            <Copy size={14} /> 复制结果
          </button>
          <button className="btn btn-secondary" onClick={handleSaveAs}>
            <Download size={14} /> 另存为 PNG
          </button>
          <button className="btn btn-success" onClick={handleOverwrite}>
            <Save size={14} /> {canOverwrite ? '覆盖原图保存' : '导出图片'}
          </button>
        </div>
      </div>
    </div>
  );
};
