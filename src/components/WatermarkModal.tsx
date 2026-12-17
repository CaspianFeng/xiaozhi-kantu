import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Copy, Download, Droplets, FolderOpen, Image as ImageIcon, Loader2, Save, X } from 'lucide-react';
import { FileEntry, LoadedImageResult } from '../types';

type WatermarkMode = 'text' | 'image';
type LayoutMode = 'tile' | 'single';
type GridPos = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';

interface WatermarkConfig {
  mode: WatermarkMode;
  text: string;
  color: string;
  fontSizeRatio: number; // % of image shortest side (e.g. 4.5%)
  opacity: number; // 0.05 - 1
  angle: number; // -60 to 60 deg
  bold: boolean;
  shadow: boolean;
  layout: LayoutMode;
  gapX: number; // multiplier of watermark width (1.1 - 3.5)
  gapY: number; // multiplier of watermark height (1.5 - 5)
  position: GridPos;
  marginRatio: number; // % of min dim
  logoScale: number; // % of image width
}

interface WatermarkModalProps {
  sourceDataUrl: string;
  currentImage: LoadedImageResult;
  allFiles: FileEntry[];
  onSaved: (savedPath: string, overwritten: boolean) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const PRESETS: Array<{ name: string; patch: Partial<WatermarkConfig> }> = [
  {
    name: '证件防盗用',
    patch: {
      mode: 'text',
      text: '仅供办理业务使用，复印他用无效',
      color: '#ffffff',
      fontSizeRatio: 3.6,
      opacity: 0.34,
      angle: -28,
      bold: true,
      shadow: true,
      layout: 'tile',
      gapX: 1.35,
      gapY: 2.8,
    },
  },
  {
    name: '版权保护',
    patch: {
      mode: 'text',
      text: '© 版权所有 · 严禁盗图',
      color: '#ffffff',
      fontSizeRatio: 4.0,
      opacity: 0.32,
      angle: -30,
      bold: true,
      shadow: true,
      layout: 'tile',
      gapX: 1.5,
      gapY: 3.0,
    },
  },
  {
    name: '内部保密',
    patch: {
      mode: 'text',
      text: '机密文件 · 内部资料 · 请勿外传',
      color: '#ef4444',
      fontSizeRatio: 3.8,
      opacity: 0.28,
      angle: -25,
      bold: true,
      shadow: false,
      layout: 'tile',
      gapX: 1.4,
      gapY: 2.9,
    },
  },
  {
    name: '样稿预览',
    patch: {
      mode: 'text',
      text: 'SAMPLE · 样稿预览',
      color: '#f8fafc',
      fontSizeRatio: 7.5,
      opacity: 0.35,
      angle: -28,
      bold: true,
      shadow: true,
      layout: 'single',
      position: 'mc',
    },
  },
  {
    name: '摄影右下署名',
    patch: {
      mode: 'text',
      text: `© 小智看图 · ${todayStr()}`,
      color: '#ffffff',
      fontSizeRatio: 3.2,
      opacity: 0.78,
      angle: 0,
      bold: false,
      shadow: true,
      layout: 'single',
      position: 'br',
      marginRatio: 4,
    },
  },
];

const QUICK_COLORS = ['#ffffff', '#111827', '#ef4444', '#f59e0b', '#3b82f6', '#94a3b8'];

function renderWatermarkedCanvas(
  baseImg: HTMLImageElement,
  cfg: WatermarkConfig,
  logoImg: HTMLImageElement | null
): HTMLCanvasElement {
  const w = baseImg.naturalWidth || 800;
  const h = baseImg.naturalHeight || 600;
  const minDim = Math.min(w, h);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(baseImg, 0, 0, w, h);

  const rad = (cfg.angle * Math.PI) / 180;
  const fontSize = Math.max(12, Math.round((minDim * cfg.fontSizeRatio) / 100));
  const text = cfg.text.trim();

  // Measure watermark stamp dimensions
  let stampW = 0;
  let stampH = 0;
  if (cfg.mode === 'text') {
    if (!text) return canvas;
    ctx.save();
    ctx.font = `${cfg.bold ? '700' : '400'} ${fontSize}px "Microsoft YaHei UI", "Segoe UI", sans-serif`;
    const metrics = ctx.measureText(text);
    stampW = Math.max(fontSize, metrics.width);
    stampH = fontSize * 1.25;
    ctx.restore();
  } else {
    if (!logoImg || !logoImg.naturalWidth) return canvas;
    stampW = Math.max(24, Math.round((w * cfg.logoScale) / 100));
    stampH = Math.max(24, Math.round((stampW * logoImg.naturalHeight) / logoImg.naturalWidth));
  }

  const drawStampAt = (cx: number, cy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rad);
    ctx.globalAlpha = cfg.opacity;

    if (cfg.mode === 'text') {
      ctx.font = `${cfg.bold ? '700' : '400'} ${fontSize}px "Microsoft YaHei UI", "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (cfg.shadow) {
        ctx.shadowColor = cfg.color.toLowerCase() === '#111827' ? 'rgba(255,255,255,0.65)' : 'rgba(0,0,0,0.65)';
        ctx.shadowBlur = Math.max(3, fontSize * 0.14);
        ctx.shadowOffsetX = Math.max(1, fontSize * 0.04);
        ctx.shadowOffsetY = Math.max(1, fontSize * 0.04);
      }
      ctx.fillStyle = cfg.color;
      ctx.fillText(text, 0, 0);
    } else if (logoImg) {
      ctx.drawImage(logoImg, -stampW / 2, -stampH / 2, stampW, stampH);
    }
    ctx.restore();
  };

  if (cfg.layout === 'tile') {
    const stepX = Math.max(40, stampW * cfg.gapX);
    const stepY = Math.max(40, stampH * cfg.gapY);
    const diag = Math.hypot(w, h);
    let rowIdx = 0;
    for (let y = -diag * 0.25; y <= h + diag * 0.25; y += stepY) {
      const rowOffset = rowIdx % 2 === 1 ? stepX * 0.5 : 0;
      for (let x = -diag * 0.25; x <= w + diag * 0.25; x += stepX) {
        drawStampAt(x + rowOffset, y);
      }
      rowIdx++;
    }
  } else {
    const margin = Math.round((minDim * cfg.marginRatio) / 100);
    const halfW = stampW / 2;
    const halfH = stampH / 2;

    let cx = w / 2;
    let cy = h / 2;
    if (cfg.position.endsWith('l')) cx = margin + halfW;
    else if (cfg.position.endsWith('r')) cx = w - margin - halfW;

    if (cfg.position.startsWith('t')) cy = margin + halfH;
    else if (cfg.position.startsWith('b')) cy = h - margin - halfH;

    drawStampAt(cx, cy);
  }

  return canvas;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}

export const WatermarkModal: React.FC<WatermarkModalProps> = ({
  sourceDataUrl,
  currentImage,
  allFiles,
  onSaved,
  onClose,
  onToast,
}) => {
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const baseImgRef = useRef<HTMLImageElement | null>(null);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);

  const [cfg, setCfg] = useState<WatermarkConfig>({
    mode: 'text',
    text: '仅供办理业务使用，复印他用无效',
    color: '#ffffff',
    fontSizeRatio: 3.6,
    opacity: 0.35,
    angle: -28,
    bold: true,
    shadow: true,
    layout: 'tile',
    gapX: 1.35,
    gapY: 2.8,
    position: 'br',
    marginRatio: 4,
    logoScale: 18,
  });

  const [imgLoaded, setImgLoaded] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState('');
  const [batchDone, setBatchDone] = useState<{ count: number; outDir: string } | null>(null);

  // Load source image
  useEffect(() => {
    loadHtmlImage(sourceDataUrl).then((img) => {
      baseImgRef.current = img;
      setImgLoaded(true);
    });
  }, [sourceDataUrl]);

  // Redraw preview whenever config or logo changes
  useEffect(() => {
    if (!imgLoaded || !baseImgRef.current || !previewCanvasRef.current) return;
    const rendered = renderWatermarkedCanvas(baseImgRef.current, cfg, logoImgRef.current);
    const p = previewCanvasRef.current;
    p.width = rendered.width;
    p.height = rendered.height;
    p.getContext('2d')!.drawImage(rendered, 0, 0);
  }, [imgLoaded, cfg, logoPreviewUrl]);

  const handlePickLogo = async () => {
    const filePath = await window.kantu.openFileDialog();
    if (!filePath) return;
    try {
      const loaded = await window.kantu.loadImage(filePath, 0);
      if (loaded.kind === 'pdf') {
        onToast('Logo 水印请选择 PNG / SVG / JPG / WebP 图片');
        return;
      }
      const img = await loadHtmlImage(loaded.displayUrl);
      logoImgRef.current = img;
      setLogoPreviewUrl(loaded.displayUrl);
      setCfg((prev) => ({ ...prev, mode: 'image' }));
    } catch {
      onToast('加载 Logo 图片失败');
    }
  };

  const exportCurrentDataUrl = (): string => {
    const rendered = renderWatermarkedCanvas(baseImgRef.current!, cfg, logoImgRef.current);
    return rendered.toDataURL('image/png');
  };

  const handleCopy = async () => {
    if (!baseImgRef.current) return;
    await window.kantu.copyImageToClipboard(exportCurrentDataUrl());
    onToast('已复制带水印的图片到剪贴板！');
  };

  const handleSaveAs = async () => {
    if (!baseImgRef.current) return;
    const baseName = currentImage.filePath.replace(/\.[^/.]+$/, '');
    const outPath = await window.kantu.saveFileDialog(`${baseName}_watermark.png`);
    if (!outPath) return;
    await window.kantu.saveDataUrl(exportCurrentDataUrl(), outPath);
    onSaved(outPath, false);
  };

  const canOverwrite = /\.(png|jpe?g|webp|bmp)$/i.test(currentImage.filePath);
  const handleOverwrite = async () => {
    if (!canOverwrite) return handleSaveAs();
    const ok = window.confirm('确定直接覆盖保存原文件吗？（如需保留原图请点「另存为」）');
    if (!ok) return;
    await window.kantu.saveDataUrl(exportCurrentDataUrl(), currentImage.filePath);
    onSaved(currentImage.filePath, true);
  };

  const handleBatchWatermark = async () => {
    const outDir = await window.kantu.openFolderDialog();
    if (!outDir) return;
    const candidates = allFiles.filter((f) => !['.pdf', '.ai', '.eps'].includes(f.ext.toLowerCase()));
    if (!candidates.length) {
      onToast('当前目录没有可批量加水印的图片');
      return;
    }

    const cleanDir = outDir.replace(/[\\/]+$/, '');
    const usedNames = new Set<string>();
    setBatchRunning(true);
    setBatchDone(null);
    let ok = 0;
    let failed = 0;
    for (let i = 0; i < candidates.length; i++) {
      const f = candidates[i];
      setBatchProgress(`批量加水印 ${i + 1} / ${candidates.length}：${f.name}`);
      try {
        const loaded = await window.kantu.loadImage(f.path, 0);
        const img = await loadHtmlImage(loaded.displayUrl);
        const canvas = renderWatermarkedCanvas(img, cfg, logoImgRef.current);
        const dataUrl = canvas.toDataURL('image/png');
        const ext = /\.(jpe?g|png|webp|bmp)$/i.test(f.ext) ? f.ext : '.png';
        const pure = f.name.replace(/\.[^/.]+$/, '');
        let outName = `${pure}_wm${ext}`;
        let suffix = 2;
        while (usedNames.has(outName.toLowerCase())) {
          outName = `${pure}_wm_${suffix++}${ext}`;
        }
        usedNames.add(outName.toLowerCase());
        const outPath = `${cleanDir}\\${outName}`;
        await window.kantu.saveDataUrl(dataUrl, outPath);
        ok++;
      } catch {
        failed++;
      }
    }
    setBatchRunning(false);
    setBatchProgress('');
    setBatchDone({ count: ok, outDir: cleanDir });
    onToast(failed > 0 ? `批量加水印完成：成功 ${ok} 张，跳过/失败 ${failed} 张` : `批量加水印完成：共处理 ${ok} 张图片`);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 1020, height: '86vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Droplets size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
            <span>添加水印</span>
          </div>
          <button className="tb-btn" onClick={onClose}>
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 18, overflow: 'hidden' }}>
          {/* Left: Real-time WYSIWYG Preview */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)', marginRight: 2 }}>一键预设：</span>
              {PRESETS.map((p) => (
                <button
                  key={p.name}
                  className="tb-btn"
                  style={{
                    background: 'var(--bg-surface-2)',
                    border: '1px solid var(--border-strong)',
                    fontSize: 11.5,
                  }}
                  onClick={() => setCfg((prev) => ({ ...prev, ...p.patch }))}
                >
                  {p.name}
                </button>
              ))}
            </div>

            <div
              style={{
                flex: 1,
                background: 'var(--bg-canvas)',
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
                style={{
                  maxWidth: '100%',
                  maxHeight: '100%',
                  objectFit: 'contain',
                  boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
                  borderRadius: 4,
                }}
              />
            </div>

            {batchDone && (
              <div
                style={{
                  background: 'rgba(34, 197, 94, 0.14)',
                  border: '1px solid rgba(34, 197, 94, 0.35)',
                  borderRadius: 10,
                  padding: '8px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ color: '#4ade80', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={15} /> 已批量生成 {batchDone.count} 张带水印图片
                </span>
                <button
                  className="btn btn-secondary"
                  style={{ height: 28, fontSize: 12 }}
                  onClick={() => window.kantu.openExternal(batchDone.outDir)}
                >
                  <FolderOpen size={13} /> 打开输出文件夹
                </button>
              </div>
            )}
          </div>

          {/* Right: Watermark Controls */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto', paddingRight: 4 }}>
            {/* Mode Switch */}
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className={`btn ${cfg.mode === 'text' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ flex: 1, height: 32, fontSize: 12.5 }}
                onClick={() => setCfg((p) => ({ ...p, mode: 'text' }))}
              >
                文字水印
              </button>
              <button
                className={`btn ${cfg.mode === 'image' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ flex: 1, height: 32, fontSize: 12.5 }}
                onClick={() => setCfg((p) => ({ ...p, mode: 'image' }))}
              >
                <ImageIcon size={14} /> 图片 Logo 水印
              </button>
            </div>

            {cfg.mode === 'text' ? (
              <>
                <div>
                  <label className="field-label">水印文字内容</label>
                  <input
                    className="input"
                    value={cfg.text}
                    onChange={(e) => setCfg((p) => ({ ...p, text: e.target.value }))}
                    placeholder="输入水印文字..."
                  />
                </div>

                <div>
                  <label className="field-label">文字颜色与样式</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {QUICK_COLORS.map((c) => (
                      <button
                        key={c}
                        className={`color-dot ${cfg.color.toLowerCase() === c ? 'active' : ''}`}
                        style={{ background: c, border: '1px solid rgba(255,255,255,0.25)' }}
                        onClick={() => setCfg((p) => ({ ...p, color: c }))}
                      />
                    ))}
                    <input
                      type="color"
                      value={cfg.color}
                      onChange={(e) => setCfg((p) => ({ ...p, color: e.target.value }))}
                      title="自定义颜色"
                      style={{ width: 28, height: 24, border: 'none', background: 'transparent', cursor: 'pointer' }}
                    />
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, marginLeft: 6, cursor: 'pointer' }}>
                      <input type="checkbox" checked={cfg.bold} onChange={(e) => setCfg((p) => ({ ...p, bold: e.target.checked }))} />
                      加粗
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, cursor: 'pointer' }}>
                      <input type="checkbox" checked={cfg.shadow} onChange={(e) => setCfg((p) => ({ ...p, shadow: e.target.checked }))} />
                      防背景融合阴影
                    </label>
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <label className="field-label">字号比例</label>
                    <span style={{ fontSize: 11.5, color: 'var(--accent-text)' }}>{cfg.fontSizeRatio.toFixed(1)}%</span>
                  </div>
                  <input
                    type="range"
                    min={1.5}
                    max={14}
                    step={0.3}
                    value={cfg.fontSizeRatio}
                    onChange={(e) => setCfg((p) => ({ ...p, fontSizeRatio: Number(e.target.value) }))}
                    style={{ width: '100%' }}
                  />
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <button className="btn btn-secondary" onClick={handlePickLogo}>
                  <ImageIcon size={15} /> {logoPreviewUrl ? '更换 Logo 图片' : '选择本地透明 PNG / SVG Logo'}
                </button>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <label className="field-label">Logo 宽度占比</label>
                    <span style={{ fontSize: 11.5, color: 'var(--accent-text)' }}>{cfg.logoScale}%</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={55}
                    value={cfg.logoScale}
                    onChange={(e) => setCfg((p) => ({ ...p, logoScale: Number(e.target.value) }))}
                    style={{ width: '100%' }}
                  />
                </div>
              </div>
            )}

            {/* Common Sliders: Opacity & Angle */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <label className="field-label">透明度</label>
                  <span style={{ fontSize: 11.5, color: 'var(--accent-text)' }}>{Math.round(cfg.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.06}
                  max={1}
                  step={0.02}
                  value={cfg.opacity}
                  onChange={(e) => setCfg((p) => ({ ...p, opacity: Number(e.target.value) }))}
                  style={{ width: '100%' }}
                />
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <label className="field-label">旋转角度</label>
                  <span style={{ fontSize: 11.5, color: 'var(--accent-text)' }}>{cfg.angle}°</span>
                </div>
                <input
                  type="range"
                  min={-60}
                  max={60}
                  step={1}
                  value={cfg.angle}
                  onChange={(e) => setCfg((p) => ({ ...p, angle: Number(e.target.value) }))}
                  style={{ width: '100%' }}
                />
              </div>
            </div>

            {/* Layout Mode: Tiled vs 9-Grid Single */}
            <div
              style={{
                background: 'var(--bg-surface-2)',
                borderRadius: 10,
                padding: 12,
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className={`btn ${cfg.layout === 'tile' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, height: 30, fontSize: 12 }}
                  onClick={() => setCfg((p) => ({ ...p, layout: 'tile' }))}
                >
                  满屏平铺（防盗推荐）
                </button>
                <button
                  className={`btn ${cfg.layout === 'single' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, height: 30, fontSize: 12 }}
                  onClick={() => setCfg((p) => ({ ...p, layout: 'single' }))}
                >
                  九宫格单点位置
                </button>
              </div>

              {cfg.layout === 'tile' ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <label className="field-label">水平密度</label>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{cfg.gapX.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min={1.05}
                      max={3.0}
                      step={0.05}
                      value={cfg.gapX}
                      onChange={(e) => setCfg((p) => ({ ...p, gapX: Number(e.target.value) }))}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <label className="field-label">垂直行距</label>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{cfg.gapY.toFixed(1)}x</span>
                    </div>
                    <input
                      type="range"
                      min={1.4}
                      max={5.5}
                      step={0.1}
                      value={cfg.gapY}
                      onChange={(e) => setCfg((p) => ({ ...p, gapY: Number(e.target.value) }))}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 34px)', gap: 5 }}>
                    {(
                      [
                        ['tl', '左上'],
                        ['tc', '中上'],
                        ['tr', '右上'],
                        ['ml', '左中'],
                        ['mc', '正中'],
                        ['mr', '右中'],
                        ['bl', '左下'],
                        ['bc', '中下'],
                        ['br', '右下'],
                      ] as const
                    ).map(([pos, label]) => (
                      <button
                        key={pos}
                        title={label}
                        onClick={() => setCfg((p) => ({ ...p, position: pos }))}
                        style={{
                          height: 28,
                          borderRadius: 6,
                          fontSize: 11,
                          background: cfg.position === pos ? 'var(--accent)' : 'var(--bg-surface)',
                          color: cfg.position === pos ? '#fff' : 'var(--text-secondary)',
                          border: '1px solid var(--border-strong)',
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div style={{ flex: 1 }}>
                    <label className="field-label">边距 ({cfg.marginRatio}%)</label>
                    <input
                      type="range"
                      min={1}
                      max={15}
                      value={cfg.marginRatio}
                      onChange={(e) => setCfg((p) => ({ ...p, marginRatio: Number(e.target.value) }))}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          {batchProgress && (
            <span style={{ marginRight: 'auto', fontSize: 12, color: 'var(--accent-text)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> {batchProgress}
            </span>
          )}
          <button
            className="btn btn-secondary"
            disabled={batchRunning || allFiles.length <= 1}
            onClick={handleBatchWatermark}
            title="给当前目录所有图片一键加上相同水印并导出到新文件夹"
          >
            批量加水印 ({allFiles.length}张)
          </button>
          <button className="btn btn-secondary" disabled={batchRunning} onClick={handleCopy}>
            <Copy size={14} /> 复制图片
          </button>
          <button className="btn btn-secondary" disabled={batchRunning} onClick={handleSaveAs}>
            <Download size={14} /> 另存为
          </button>
          <button className="btn btn-success" disabled={batchRunning} onClick={handleOverwrite}>
            <Save size={14} /> {canOverwrite ? '覆盖原图保存' : '导出水印图'}
          </button>
        </div>
      </div>
    </div>
  );
};
