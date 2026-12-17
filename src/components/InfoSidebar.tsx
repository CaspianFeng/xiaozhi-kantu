import React from 'react';
import { Download, Eye, EyeOff, Folder, Layers, Loader2, RotateCcw, X } from 'lucide-react';
import { LoadedImageResult, PsdLayerInfo } from '../types';
import { formatBytes, formatDateTime, getFormatCategory } from '../utils/formatUtils';

interface InfoSidebarProps {
  image: LoadedImageResult | null;
  naturalSize: { width: number; height: number };
  pageCount: number;
  hiddenPsdLayerIds: number[];
  psdCompositing: boolean;
  onTogglePsdLayer: (layerId: number) => void;
  onSoloPsdLayer: (layerId: number) => void;
  onShowAllPsdLayers: () => void;
  onResetPsdLayers: () => void;
  onExportPsdLayer: (layer: PsdLayerInfo) => void;
  onClose: () => void;
}

export const InfoSidebar: React.FC<InfoSidebarProps> = ({
  image,
  naturalSize,
  pageCount,
  hiddenPsdLayerIds,
  psdCompositing,
  onTogglePsdLayer,
  onSoloPsdLayer,
  onShowAllPsdLayers,
  onResetPsdLayers,
  onExportPsdLayer,
  onClose,
}) => {
  if (!image) return null;
  const meta = image.metadata;
  const w = naturalSize.width || meta.width || 0;
  const h = naturalSize.height || meta.height || 0;
  const megapixels = w && h ? ((w * h) / 1_000_000).toFixed(2) : null;
  const hiddenSet = new Set(hiddenPsdLayerIds);

  return (
    <aside className="info-sidebar">
      <div className="info-sidebar-header">
        <span>检查器</span>
        <button className="tb-btn" onClick={onClose}>
          <X size={14} strokeWidth={1.75} />
        </button>
      </div>

      <div className="info-sidebar-body">
        {/* Basic Info */}
        <div>
          <div className="info-section-title">文件基础信息</div>
          <div className="info-row">
            <span className="label">文件名</span>
            <span className="val">{meta.fileName}</span>
          </div>
          <div className="info-row">
            <span className="label">格式类型</span>
            <span className="val">{meta.format}</span>
          </div>
          <div className="info-row">
            <span className="label">分类</span>
            <span className="val">{getFormatCategory(meta.ext)}</span>
          </div>
          <div className="info-row">
            <span className="label">文件大小</span>
            <span className="val">{formatBytes(meta.fileSize)}</span>
          </div>
          <div className="info-row">
            <span className="label">分辨率</span>
            <span className="val">
              {w > 0 && h > 0 ? `${w} × ${h} px${megapixels ? ` (${megapixels} MP)` : ''}` : '-'}
            </span>
          </div>
          {pageCount > 1 && (
            <div className="info-row">
              <span className="label">总页数</span>
              <span className="val">{pageCount} 页</span>
            </div>
          )}
          {meta.space && (
            <div className="info-row">
              <span className="label">色彩空间</span>
              <span className="val">
                {meta.space.toUpperCase()}
                {meta.channels ? ` (${meta.channels} 通道)` : ''}
              </span>
            </div>
          )}
          {meta.density && (
            <div className="info-row">
              <span className="label">印刷分辨率</span>
              <span className="val">{meta.density} DPI</span>
            </div>
          )}
          {meta.hasAlpha !== undefined && (
            <div className="info-row">
              <span className="label">透明通道</span>
              <span className="val">{meta.hasAlpha ? '支持 (Alpha)' : '无'}</span>
            </div>
          )}
          <div className="info-row">
            <span className="label">修改时间</span>
            <span className="val">{formatDateTime(meta.mtime)}</span>
          </div>
          <div className="info-row">
            <span className="label">所在路径</span>
            <span className="val" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              {meta.filePath}
            </span>
          </div>
        </div>

        {/* Camera EXIF */}
        {meta.exif && Object.keys(meta.exif).length > 0 && (
          <div>
            <div className="info-section-title">相机 EXIF 拍摄参数</div>
            {Object.entries(meta.exif).map(([k, v]) => (
              <div className="info-row" key={k}>
                <span className="label">{k}</span>
                <span className="val">{String(v)}</span>
              </div>
            ))}
          </div>
        )}

        {/* Interactive PSD Layers Inspector */}
        {meta.psdLayers && meta.psdLayers.length > 0 && (
          <div>
            <div
              className="info-section-title"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Layers size={13} />
                <span>PSD 图层 ({meta.psdLayers.length})</span>
                {psdCompositing && (
                  <Loader2 size={12} style={{ animation: 'spin 0.9s linear infinite', color: 'var(--accent-text)' }} />
                )}
              </span>
              <div style={{ display: 'flex', gap: 3 }}>
                <button
                  className="tb-btn"
                  style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                  disabled={psdCompositing}
                  onClick={onShowAllPsdLayers}
                  title="显示全部图层"
                >
                  全显
                </button>
                <button
                  className="tb-btn"
                  style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                  disabled={psdCompositing}
                  onClick={onResetPsdLayers}
                  title="恢复 PSD 原始图层显隐状态"
                >
                  <RotateCcw size={11} /> 重置
                </button>
              </div>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>
              点眼睛开关图层 · 点图层名独显单层 · 点下载导出透明 PNG
            </div>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                background: 'var(--bg-surface-2)',
                borderRadius: 8,
                padding: 6,
                maxHeight: 380,
                overflowY: 'auto',
              }}
            >
              {meta.psdLayers.map((layer) => {
                const isHidden = hiddenSet.has(layer.id);
                const visibleLeafCount = meta.psdLayers!.filter(
                  (l) => l.type === 'layer' && !hiddenSet.has(l.id)
                ).length;
                const isSoloed = !isHidden && layer.type === 'layer' && visibleLeafCount === 1;
                return (
                  <div
                    key={layer.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '4px 6px',
                      paddingLeft: 6 + layer.depth * 12,
                      borderRadius: 6,
                      fontSize: 12,
                      opacity: isHidden ? 0.45 : 1,
                      background: isSoloed ? 'var(--bg-active)' : 'var(--bg-surface)',
                      border: isSoloed ? '0.5px solid var(--accent)' : '0.5px solid transparent',
                    }}
                  >
                    <button
                      onClick={() => onTogglePsdLayer(layer.id)}
                      disabled={psdCompositing}
                      title={isHidden ? '显示该图层' : '隐藏该图层'}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        color: isHidden ? 'var(--text-muted)' : 'var(--accent-text)',
                      }}
                    >
                      {isHidden ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                    {layer.type === 'group' && <Folder size={12} style={{ color: '#f59e0b', flexShrink: 0 }} />}
                    <button
                      onClick={() => onSoloPsdLayer(layer.id)}
                      disabled={psdCompositing}
                      style={{
                        flex: 1,
                        textAlign: 'left',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        color: isSoloed ? 'var(--accent-text)' : 'var(--text-primary)',
                        fontWeight: isSoloed ? 600 : 400,
                      }}
                      title={`点击独显/取消独显「${layer.name}」(${layer.width}×${layer.height})`}
                    >
                      {layer.name}
                    </button>
                    <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{layer.opacity}%</span>
                    {layer.type === 'layer' && layer.width > 0 && layer.height > 0 && (
                      <button
                        onClick={() => onExportPsdLayer(layer)}
                        title={`导出图层「${layer.name}」为透明 PNG`}
                        style={{ display: 'flex', alignItems: 'center', color: 'var(--text-secondary)', padding: 2 }}
                      >
                        <Download size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
