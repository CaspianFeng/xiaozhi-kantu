import React, { useEffect, useRef, useState } from 'react';
import { Columns2, FolderOpen, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { FileEntry, LoadedImageResult } from '../types';

interface CompareModalProps {
  leftImage: LoadedImageResult;
  leftDataUrl: string;
  allFiles: FileEntry[];
  onClose: () => void;
}

export const CompareModal: React.FC<CompareModalProps> = ({ leftImage, leftDataUrl, allFiles, onClose }) => {
  const otherFiles = allFiles.filter((f) => f.path !== leftImage.filePath && !['.pdf', '.ai', '.eps'].includes(f.ext.toLowerCase()));
  const [rightPath, setRightPath] = useState<string>(otherFiles[0]?.path || '');
  const [rightName, setRightName] = useState<string>(otherFiles[0]?.name || '');
  const [rightUrl, setRightUrl] = useState<string>('');
  const [mode, setMode] = useState<'side-by-side' | 'slider'>('side-by-side');
  const [splitPct, setSplitPct] = useState(50);

  // Synced Zoom & Pan state for side-by-side comparison
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragging = useRef(false);
  const dragStart = useRef({ mx: 0, my: 0, x: 0, y: 0 });

  useEffect(() => {
    if (!rightPath) {
      setRightUrl('');
      return;
    }
    let cancelled = false;
    window.kantu
      .loadImage(rightPath, 0)
      .then((res) => {
        if (!cancelled) {
          setRightUrl(res.displayUrl);
          setRightName(res.metadata.fileName);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [rightPath]);

  const handlePickRight = async () => {
    const p = await window.kantu.openFileDialog();
    if (p) setRightPath(p);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const rect = e.currentTarget.getBoundingClientRect();
    const halfW = rect.width / 2;
    const localX = ((e.clientX - rect.left) % halfW) - halfW / 2;
    const localY = e.clientY - rect.top - rect.height / 2;
    setScale((prevScale) => {
      const nextScale = Math.max(0.2, Math.min(12, prevScale * factor));
      const ratio = nextScale / prevScale;
      setOffset((prev) => ({
        x: localX - (localX - prev.x) * ratio,
        y: localY - (localY - prev.y) * ratio,
      }));
      return nextScale;
    });
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    dragging.current = true;
    dragStart.current = { mx: e.clientX, my: e.clientY, x: offset.x, y: offset.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging.current) return;
    setOffset({
      x: dragStart.current.x + (e.clientX - dragStart.current.mx),
      y: dragStart.current.y + (e.clientY - dragStart.current.my),
    });
  };

  const handleMouseUp = () => {
    dragging.current = false;
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 1180, height: '88vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Columns2 size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
            <span>双图对比</span>
            <span className="pill-tag">{Math.round(scale * 100)}%</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="apple-segmented">
              <button
                className={`apple-seg-item ${mode === 'side-by-side' ? 'active' : ''}`}
                onClick={() => setMode('side-by-side')}
              >
                <Columns2 size={13} strokeWidth={1.75} /> 左右分屏
              </button>
              <button
                className={`apple-seg-item ${mode === 'slider' ? 'active' : ''}`}
                onClick={() => setMode('slider')}
              >
                <SlidersHorizontal size={13} strokeWidth={1.75} /> 滑块叠层
              </button>
            </div>
            <button
              className="btn btn-secondary"
              style={{ height: 30, fontSize: 12 }}
              onClick={() => {
                setScale(1);
                setOffset({ x: 0, y: 0 });
              }}
            >
              <RotateCcw size={13} strokeWidth={1.75} /> 重置
            </button>
            <button className="tb-btn" onClick={onClose}>
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Selector bar for Image B */}
        <div
          style={{
            padding: '8px 16px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            background: 'var(--bg-surface-2)',
            fontSize: 12,
          }}
        >
          <span>
            图 A：<strong>{leftImage.metadata.fileName}</strong>
          </span>
          <span style={{ color: 'var(--text-muted)' }}>VS</span>
          <span style={{ flexShrink: 0 }}>图 B：</span>
          <select
            className="select"
            style={{ maxWidth: 340, height: 30, padding: '2px 8px' }}
            value={rightPath}
            onChange={(e) => setRightPath(e.target.value)}
          >
            {otherFiles.length === 0 && !rightPath && <option value="">（当前目录无其他图片，请点击右侧选择）</option>}
            {rightPath && !otherFiles.some((f) => f.path === rightPath) && (
              <option value={rightPath}>{rightName || rightPath.split(/[\\/]/).pop()}</option>
            )}
            {otherFiles.map((f) => (
              <option key={f.path} value={f.path}>
                {f.name}
              </option>
            ))}
          </select>
          <button className="btn btn-secondary" style={{ height: 30, fontSize: 12 }} onClick={handlePickRight}>
            <FolderOpen size={13} /> 选择任意对比图
          </button>
        </div>

        <div className="modal-body" style={{ padding: 12, overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {!rightUrl ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: 'var(--text-secondary)' }}>
              <span>请选择第二张图片进行对比</span>
              <button className="btn btn-primary" onClick={handlePickRight}>
                选择对比图片
              </button>
            </div>
          ) : mode === 'side-by-side' ? (
            <div
              onWheel={handleWheel}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              style={{
                flex: 1,
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 10,
                overflow: 'hidden',
                cursor: 'grab',
              }}
            >
              {[
                { id: 'pane-a', label: `A · ${leftImage.metadata.fileName}`, src: leftDataUrl },
                { id: 'pane-b', label: `B · ${rightName}`, src: rightUrl },
              ].map((pane) => (
                <div
                  key={pane.id}
                  style={{
                    position: 'relative',
                    background: 'var(--bg-canvas)',
                    borderRadius: 10,
                    border: '1px solid var(--border)',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <img
                    src={pane.src}
                    alt={pane.label}
                    draggable={false}
                    style={{
                      maxWidth: '94%',
                      maxHeight: '94%',
                      transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
                      transformOrigin: 'center center',
                    }}
                  />
                  <span
                    style={{
                      position: 'absolute',
                      top: 8,
                      left: 8,
                      background: 'rgba(0,0,0,0.72)',
                      color: '#ffffff',
                      padding: '3px 9px',
                      borderRadius: 6,
                      fontSize: 11.5,
                    }}
                  >
                    {pane.label}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, overflow: 'hidden' }}>
              <div className="compare-box" style={{ position: 'relative', display: 'inline-block', maxHeight: '64vh' }}>
                <img src={rightUrl} alt="B" style={{ maxWidth: '100%', maxHeight: '64vh', display: 'block' }} />
                <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}>
                  <img src={leftDataUrl} alt="A" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                </div>
                <div
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${splitPct}%`,
                    width: 2,
                    background: '#fff',
                    boxShadow: '0 0 8px rgba(0,0,0,0.85)',
                  }}
                />
                <span style={{ position: 'absolute', top: 8, left: 8, background: 'rgba(0,0,0,0.72)', color: '#ffffff', padding: '2px 8px', borderRadius: 6, fontSize: 11.5 }}>
                  图 A: {leftImage.metadata.fileName}
                </span>
                <span style={{ position: 'absolute', top: 8, right: 8, background: 'var(--accent)', color: '#ffffff', padding: '2px 8px', borderRadius: 6, fontSize: 11.5 }}>
                  图 B: {rightName}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={splitPct}
                onChange={(e) => setSplitPct(Number(e.target.value))}
                style={{ width: '60%' }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
