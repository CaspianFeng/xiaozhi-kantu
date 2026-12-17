import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Download, LayoutGrid, Loader2, Plus, Trash2, X } from 'lucide-react';
import { FileEntry } from '../types';

type CollageMode = 'vertical' | 'horizontal' | 'grid2' | 'grid3';

interface CollageModalProps {
  allFiles: FileEntry[];
  onSaved: (savedPath: string) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}

export const CollageModal: React.FC<CollageModalProps> = ({ allFiles, onSaved, onClose, onToast }) => {
  const candidates = allFiles.filter((f) => !['.pdf', '.ai', '.eps'].includes(f.ext.toLowerCase()));
  const [selected, setSelected] = useState<Array<{ path: string; name: string }>>(() =>
    candidates.slice(0, 4).map((f) => ({ path: f.path, name: f.name }))
  );
  const [mode, setMode] = useState<CollageMode>('vertical');
  const [gap, setGap] = useState(12);
  const [padding, setPadding] = useState(16);
  const [bgColor, setBgColor] = useState('#ffffff');
  const [rendering, setRendering] = useState(false);
  const [outDim, setOutDim] = useState({ w: 0, h: 0 });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const renderSeqRef = useRef(0);

  const renderCollage = async () => {
    const canvas = canvasRef.current;
    if (!canvas || selected.length === 0) return;
    const seq = ++renderSeqRef.current;
    const needsDecode = selected.some((item) => !imgCacheRef.current.has(item.path));
    if (needsDecode) setRendering(true);
    try {
      const imgs: HTMLImageElement[] = [];
      for (const item of selected) {
        let im = imgCacheRef.current.get(item.path);
        if (!im) {
          const loaded = await window.kantu.loadImage(item.path, 0);
          im = await loadImg(loaded.displayUrl);
          imgCacheRef.current.set(item.path, im);
        }
        if (seq !== renderSeqRef.current) return;
        imgs.push(im);
      }

      const ctx = canvas.getContext('2d')!;
      if (mode === 'vertical') {
        // Align widths cleanly (cap at 2000px for crisp manageable long-screenshots)
        const targetW = Math.min(2000, Math.max(...imgs.map((i) => i.naturalWidth)));
        const scaledHeights = imgs.map((i) => Math.round((i.naturalHeight * targetW) / Math.max(1, i.naturalWidth)));
        const totalH = scaledHeights.reduce((a, b) => a + b, 0) + gap * (imgs.length - 1) + padding * 2;
        const totalW = targetW + padding * 2;
        canvas.width = totalW;
        canvas.height = totalH;
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, totalW, totalH);
        let y = padding;
        imgs.forEach((im, idx) => {
          ctx.drawImage(im, padding, y, targetW, scaledHeights[idx]);
          y += scaledHeights[idx] + gap;
        });
      } else if (mode === 'horizontal') {
        const targetH = Math.min(1600, Math.max(...imgs.map((i) => i.naturalHeight)));
        const scaledWidths = imgs.map((i) => Math.round((i.naturalWidth * targetH) / Math.max(1, i.naturalHeight)));
        const totalW = scaledWidths.reduce((a, b) => a + b, 0) + gap * (imgs.length - 1) + padding * 2;
        const totalH = targetH + padding * 2;
        canvas.width = totalW;
        canvas.height = totalH;
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, totalW, totalH);
        let x = padding;
        imgs.forEach((im, idx) => {
          ctx.drawImage(im, x, padding, scaledWidths[idx], targetH);
          x += scaledWidths[idx] + gap;
        });
      } else {
        const cols = mode === 'grid2' ? 2 : 3;
        const rows = Math.ceil(imgs.length / cols);
        const cellSize = cols === 2 ? 720 : 520;
        const totalW = cols * cellSize + (cols - 1) * gap + padding * 2;
        const totalH = rows * cellSize + (rows - 1) * gap + padding * 2;
        canvas.width = totalW;
        canvas.height = totalH;
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, totalW, totalH);
        imgs.forEach((im, idx) => {
          const r = Math.floor(idx / cols);
          const c = idx % cols;
          const dx = padding + c * (cellSize + gap);
          const dy = padding + r * (cellSize + gap);
          // Center-crop cover fit into square cell
          const scale = Math.max(cellSize / im.naturalWidth, cellSize / im.naturalHeight);
          const sw = cellSize / scale;
          const sh = cellSize / scale;
          const sx = (im.naturalWidth - sw) / 2;
          const sy = (im.naturalHeight - sh) / 2;
          ctx.drawImage(im, sx, sy, sw, sh, dx, dy, cellSize, cellSize);
        });
      }
      setOutDim({ w: canvas.width, h: canvas.height });
    } catch (err: any) {
      if (seq === renderSeqRef.current) onToast(err?.message || '拼图渲染失败');
    } finally {
      if (seq === renderSeqRef.current) setRendering(false);
    }
  };

  useEffect(() => {
    renderCollage();
  }, [selected, mode, gap, padding, bgColor]);

  const move = (idx: number, delta: number) => {
    const next = [...selected];
    const t = idx + delta;
    if (t < 0 || t >= next.length) return;
    [next[idx], next[t]] = [next[t], next[idx]];
    setSelected(next);
  };

  const handleAddFile = async () => {
    const p = await window.kantu.openFileDialog();
    if (!p) return;
    setSelected((prev) => [...prev, { path: p, name: p.split(/[\\/]/).pop() || p }]);
  };

  const handleCopy = async () => {
    if (!canvasRef.current) return;
    await window.kantu.copyImageToClipboard(canvasRef.current.toDataURL('image/png'));
    onToast('已复制拼图到剪贴板！');
  };

  const handleSave = async () => {
    if (!canvasRef.current) return;
    const outPath = await window.kantu.saveFileDialog(`collage_${Date.now()}.png`);
    if (!outPath) return;
    await window.kantu.saveDataUrl(canvasRef.current.toDataURL('image/png'), outPath);
    onSaved(outPath);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 1020, height: '86vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <LayoutGrid size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
            <span>拼图</span>
            {outDim.w > 0 && (
              <span className="pill-tag">
                {outDim.w} × {outDim.h}
              </span>
            )}
          </div>
          <button className="tb-btn" onClick={onClose}>
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 16, overflow: 'hidden' }}>
          {/* Left: Preview */}
          <div
            style={{
              background: 'var(--bg-canvas)',
              borderRadius: 12,
              border: '1px solid var(--border)',
              overflow: 'auto',
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'center',
              padding: 14,
              position: 'relative',
            }}
          >
            {rendering && (
              <div style={{ position: 'absolute', top: 12, right: 12, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--accent-text)', fontSize: 12 }}>
                <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> 渲染中...
              </div>
            )}
            <canvas ref={canvasRef} style={{ maxWidth: '100%', height: 'auto', borderRadius: 4, boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }} />
          </div>

          {/* Right: Controls */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, overflow: 'hidden' }}>
            <div>
              <label className="field-label">拼接布局</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {(
                  [
                    { id: 'vertical', label: '纵向无缝拼长图' },
                    { id: 'horizontal', label: '横向长图拼接' },
                    { id: 'grid2', label: '2×N 双列网格' },
                    { id: 'grid3', label: '3×3 九宫格' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    className={`btn ${mode === m.id ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ height: 32, fontSize: 12 }}
                    onClick={() => setMode(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, alignItems: 'center' }}>
              <div>
                <label className="field-label">图片间距 ({gap}px)</label>
                <input type="range" min={0} max={48} value={gap} onChange={(e) => setGap(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
              <div>
                <label className="field-label">外边距 ({padding}px)</label>
                <input type="range" min={0} max={60} value={padding} onChange={(e) => setPadding(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
              <div>
                <label className="field-label">底色</label>
                <input
                  type="color"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  style={{ width: 34, height: 28, border: 'none', background: 'transparent', cursor: 'pointer' }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="field-label" style={{ margin: 0 }}>
                拼图图片列表 ({selected.length} 张)
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-secondary" style={{ height: 26, fontSize: 11.5 }} onClick={handleAddFile}>
                  <Plus size={12} /> 添加图片
                </button>
              </div>
            </div>

            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                background: 'var(--bg-surface-2)',
                borderRadius: 10,
                border: '1px solid var(--border)',
                padding: 6,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {selected.map((item, idx) => (
                <div
                  key={`${item.path}_${idx}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 8px',
                    borderRadius: 6,
                    background: 'var(--bg-surface)',
                    fontSize: 12,
                  }}
                >
                  <span style={{ width: 20, color: 'var(--text-muted)', fontWeight: 700 }}>{idx + 1}.</span>
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</span>
                  <button className="tb-btn" style={{ height: 22 }} disabled={idx === 0} onClick={() => move(idx, -1)}>
                    <ArrowUp size={12} />
                  </button>
                  <button className="tb-btn" style={{ height: 22 }} disabled={idx === selected.length - 1} onClick={() => move(idx, 1)}>
                    <ArrowDown size={12} />
                  </button>
                  <button
                    className="tb-btn"
                    style={{ height: 22, color: '#f87171' }}
                    onClick={() => setSelected((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>
            关闭
          </button>
          <button className="btn btn-secondary" disabled={selected.length === 0 || rendering} onClick={handleCopy}>
            <Copy size={14} /> 复制拼图
          </button>
          <button className="btn btn-success" disabled={selected.length === 0 || rendering} onClick={handleSave}>
            <Download size={14} /> 导出保存拼图
          </button>
        </div>
      </div>
    </div>
  );
};
