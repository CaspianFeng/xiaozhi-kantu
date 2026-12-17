import React, { useState } from 'react';
import { CheckCircle2, FileOutput, FolderOpen, Link2, Loader2, Unlink2, X } from 'lucide-react';
import { FileEntry, LoadedImageResult } from '../types';
import { formatBytes } from '../utils/formatUtils';

interface ConvertModalProps {
  currentImage: LoadedImageResult;
  naturalSize: { width: number; height: number };
  allFiles: FileEntry[];
  captureCurrentDataUrl: () => Promise<string>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

type TargetFormat = 'png' | 'jpeg' | 'webp' | 'avif' | 'tiff' | 'bmp' | 'ico' | 'pdf';

export const ConvertModal: React.FC<ConvertModalProps> = ({
  currentImage,
  naturalSize,
  allFiles,
  captureCurrentDataUrl,
  onClose,
  onToast,
}) => {
  const srcW = naturalSize.width || currentImage.metadata.width || 1000;
  const srcH = naturalSize.height || currentImage.metadata.height || 1000;

  const [scope, setScope] = useState<'single' | 'batch' | 'target-kb'>('single');
  const [format, setFormat] = useState<TargetFormat>('png');
  const [quality, setQuality] = useState(90);
  const [targetSizeKb, setTargetSizeKb] = useState(500);
  const [allowDownscale, setAllowDownscale] = useState(true);
  const [targetFmt, setTargetFmt] = useState<'jpeg' | 'webp' | 'avif'>('jpeg');
  const [resizeMode, setResizeMode] = useState<'none' | 'pixels' | 'percent'>('none');
  const [width, setWidth] = useState(srcW);
  const [height, setHeight] = useState(srcH);
  const [percent, setPercent] = useState(50);
  const [keepRatio, setKeepRatio] = useState(true);
  const [kernel, setKernel] = useState<'lanczos3' | 'cubic' | 'nearest'>('lanczos3');
  const [dpi, setDpi] = useState<string>('');
  const [stripMetadata, setStripMetadata] = useState(false);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState('');
  const [result, setResult] = useState<{ count: number; lastOutput: string; summary: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleWidthChange = (val: number) => {
    setWidth(val);
    if (keepRatio && srcW > 0 && val > 0) {
      setHeight(Math.max(1, Math.round((val * srcH) / srcW)));
    }
  };

  const handleHeightChange = (val: number) => {
    setHeight(val);
    if (keepRatio && srcH > 0 && val > 0) {
      setWidth(Math.max(1, Math.round((val * srcW) / srcH)));
    }
  };

  const extForFormat = (fmt: TargetFormat) => (fmt === 'jpeg' ? 'jpg' : fmt);

  const handleStart = async () => {
    setError(null);
    setResult(null);
    setRunning(true);

    try {
      if (scope === 'target-kb') {
        const ext = targetFmt === 'jpeg' ? 'jpg' : targetFmt;
        const baseName = currentImage.filePath.replace(/\.[^/.]+$/, '');
        const outPath = await window.kantu.saveFileDialog(`${baseName}_${targetSizeKb}kb.${ext}`, [
          { name: `${targetFmt.toUpperCase()} 压缩图片`, extensions: [ext] },
        ]);
        if (!outPath) {
          setRunning(false);
          return;
        }
        setProgress(`正在智能二分压缩至 ${targetSizeKb} KB 以内...`);
        let inputDataUrl: string | undefined;
        if (currentImage.kind === 'pdf' || currentImage.kind === 'svg') {
          inputDataUrl = await captureCurrentDataUrl();
        }
        const res = await window.kantu.compressToTargetSize({
          inputPath: currentImage.filePath,
          inputDataUrl,
          outputPath: outPath,
          format: targetFmt,
          targetSizeKb,
          allowDownscale,
        });
        setResult({
          count: 1,
          lastOutput: res.outputPath,
          summary: `压缩完成！最终大小 ${formatBytes(res.size)}（画质 ${res.finalQuality}%，尺寸 ${res.width}×${res.height}${
            res.scaleApplied < 0.999 ? `，缩放 ${Math.round(res.scaleApplied * 100)}%` : ''
          }）`,
        });
        onToast(`已压缩至 ${formatBytes(res.size)}！`);
        setRunning(false);
        setProgress('');
        return;
      }

      const ext = extForFormat(format);

      if (scope === 'single') {
        const baseName = currentImage.filePath.replace(/\.[^/.]+$/, '');
        const defaultOut = `${baseName}_converted.${ext}`;
        const outPath = await window.kantu.saveFileDialog(defaultOut, [
          { name: `${format.toUpperCase()} 文件`, extensions: [ext] },
        ]);
        if (!outPath) {
          setRunning(false);
          return;
        }

        setProgress('正在转换并调整分辨率...');
        let inputDataUrl: string | undefined;
        if (currentImage.kind === 'pdf' || currentImage.kind === 'svg') {
          inputDataUrl = await captureCurrentDataUrl();
        }

        const res = await window.kantu.convertImage({
          inputPath: currentImage.filePath,
          inputDataUrl,
          outputPath: outPath,
          format,
          quality,
          resizeMode,
          width: resizeMode === 'pixels' ? width : undefined,
          height: resizeMode === 'pixels' ? height : undefined,
          percent: resizeMode === 'percent' ? percent : undefined,
          keepAspectRatio: keepRatio,
          kernel,
          dpi: dpi ? Number(dpi) : undefined,
          stripMetadata,
          pageIndex: currentImage.pageIndex,
        });

        setResult({
          count: 1,
          lastOutput: res.outputPath,
          summary: `输出尺寸 ${res.width} × ${res.height} px · 文件大小 ${formatBytes(res.size)}`,
        });
        onToast('格式转换完成！');
      } else {
        // Batch convert all raster/supported files in current folder
        const outDir = await window.kantu.openFolderDialog();
        if (!outDir) {
          setRunning(false);
          return;
        }
        const cleanDir = outDir.replace(/[\\/]+$/, '');
        const candidates = allFiles.filter((f) => !['.pdf', '.ai', '.eps'].includes(f.ext.toLowerCase()));
        const usedNames = new Set<string>();
        let ok = 0;
        let failed = 0;
        let lastOut = '';
        for (let i = 0; i < candidates.length; i++) {
          const file = candidates[i];
          setProgress(`批量转换进度 ${i + 1} / ${candidates.length}：${file.name}`);
          const pureName = file.name.replace(/\.[^/.]+$/, '');
          let outName = `${pureName}.${ext}`;
          let candidatePath = `${cleanDir}\\${outName}`;
          let suffix = 2;
          while (
            usedNames.has(outName.toLowerCase()) ||
            candidatePath.toLowerCase() === file.path.toLowerCase()
          ) {
            outName = `${pureName}_${suffix++}.${ext}`;
            candidatePath = `${cleanDir}\\${outName}`;
          }
          usedNames.add(outName.toLowerCase());
          try {
            await window.kantu.convertImage({
              inputPath: file.path,
              outputPath: candidatePath,
              format,
              quality,
              resizeMode,
              width: resizeMode === 'pixels' ? width : undefined,
              height: resizeMode === 'pixels' ? height : undefined,
              percent: resizeMode === 'percent' ? percent : undefined,
              keepAspectRatio: keepRatio,
              kernel,
              dpi: dpi ? Number(dpi) : undefined,
              stripMetadata,
            });
            ok++;
            lastOut = candidatePath;
          } catch {
            failed++;
          }
        }
        setResult({
          count: ok,
          lastOutput: lastOut || cleanDir,
          summary:
            failed > 0
              ? `已成功批量转换 ${ok} 个文件，失败/跳过 ${failed} 个（共 ${candidates.length} 个）`
              : `已成功批量转换 ${ok} / ${candidates.length} 个文件至目标文件夹`,
        });
        onToast(`批量转换完成 (成功 ${ok} / ${candidates.length})`);
      }
    } catch (err: any) {
      setError(err?.message || '转换失败');
    } finally {
      setRunning(false);
      setProgress('');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileOutput size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
            <span>格式转换与压缩</span>
          </div>
          <button className="tb-btn" onClick={onClose}>
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Mode Switch */}
          <div className="apple-segmented" style={{ width: '100%' }}>
            <button
              className={`apple-seg-item ${scope === 'single' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setScope('single')}
            >
              转换与改尺寸
            </button>
            <button
              className={`apple-seg-item ${scope === 'target-kb' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setScope('target-kb')}
            >
              按目标大小压缩
            </button>
            <button
              className={`apple-seg-item ${scope === 'batch' ? 'active' : ''}`}
              style={{ flex: 1 }}
              disabled={allFiles.length <= 1}
              onClick={() => setScope('batch')}
            >
              批量转换 ({allFiles.length})
            </button>
          </div>

          {scope === 'target-kb' ? (
            <div
              style={{
                background: 'var(--bg-surface-2)',
                borderRadius: 12,
                padding: 16,
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                原文件大小：<strong>{formatBytes(currentImage.metadata.fileSize)}</strong>（{srcW} × {srcH} px）· 自动二分寻找最高画质，精准压到目标体积以内
              </div>

              <div>
                <label className="field-label">目标上限大小 (KB)</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                  <input
                    type="number"
                    min={15}
                    max={50000}
                    className="input"
                    style={{ maxWidth: 150 }}
                    value={targetSizeKb}
                    onChange={(e) => setTargetSizeKb(Math.max(15, Number(e.target.value)))}
                  />
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>KB（约 {(targetSizeKb / 1024).toFixed(2)} MB）</span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[
                    { label: '≤ 100 KB (证件照)', kb: 100 },
                    { label: '≤ 200 KB (网申)', kb: 200 },
                    { label: '≤ 500 KB (报销/合同)', kb: 500 },
                    { label: '≤ 1 MB', kb: 1024 },
                    { label: '≤ 2 MB (公众号)', kb: 2048 },
                  ].map((p) => (
                    <button
                      key={p.kb}
                      className={`tb-btn ${targetSizeKb === p.kb ? 'active' : ''}`}
                      style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)' }}
                      onClick={() => setTargetSizeKb(p.kb)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="field-label">压缩输出格式</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  {(
                    [
                      { id: 'jpeg', label: 'JPG (最通用)' },
                      { id: 'webp', label: 'WebP (同等体积更清晰)' },
                      { id: 'avif', label: 'AVIF (极限压缩)' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      className={`btn ${targetFmt === f.id ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ flex: 1, height: 32, fontSize: 12 }}
                      onClick={() => setTargetFmt(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={allowDownscale}
                  onChange={(e) => setAllowDownscale(e.target.checked)}
                />
                <span>当最低画质仍超出目标体积时，允许自动适度缩小分辨率以确保达标</span>
              </label>
            </div>
          ) : (
            <>
          {/* Target Format */}
          <div>
            <label className="field-label">目标格式</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {(
                [
                  { id: 'png', label: 'PNG 无损' },
                  { id: 'jpeg', label: 'JPG 通用' },
                  { id: 'webp', label: 'WebP 网页' },
                  { id: 'avif', label: 'AVIF 超轻' },
                  { id: 'tiff', label: 'TIFF 印刷' },
                  { id: 'bmp', label: 'BMP 位图' },
                  { id: 'ico', label: 'ICO 图标' },
                  { id: 'pdf', label: 'PDF 文档' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFormat(f.id)}
                  style={{
                    padding: '8px 6px',
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 600,
                    border: format === f.id ? '1.5px solid #3b82f6' : '1px solid var(--border-strong)',
                    background: format === f.id ? 'rgba(59,130,246,0.18)' : 'var(--bg-surface-2)',
                    color: format === f.id ? '#60a5fa' : 'var(--text-primary)',
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quality */}
          {['jpeg', 'webp', 'avif', 'tiff'].includes(format) && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <label className="field-label" style={{ margin: 0 }}>
                  压缩画质 (Quality)
                </label>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-text)' }}>{quality}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={quality}
                onChange={(e) => setQuality(Number(e.target.value))}
                style={{ width: '100%' }}
              />
            </div>
          )}

          {/* Resolution / Resize */}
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
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label className="field-label" style={{ margin: 0 }}>
                调整分辨率 (原始: {srcW} × {srcH} px)
              </label>
              <div style={{ display: 'flex', gap: 6 }}>
                {(
                  [
                    { id: 'none', label: '保持原尺寸' },
                    { id: 'pixels', label: '指定像素' },
                    { id: 'percent', label: '按百分比' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setResizeMode(m.id)}
                    style={{
                      padding: '3px 9px',
                      borderRadius: 6,
                      fontSize: 11.5,
                      background: resizeMode === m.id ? 'var(--accent)' : 'var(--bg-surface)',
                      color: resizeMode === m.id ? '#fff' : 'var(--text-secondary)',
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {resizeMode === 'pixels' && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ flex: 1 }}>
                    <label className="field-label">宽度 (px)</label>
                    <input
                      type="number"
                      min={1}
                      max={30000}
                      className="input"
                      value={width}
                      onChange={(e) => handleWidthChange(Number(e.target.value))}
                    />
                  </div>
                  <button
                    className={`tb-btn ${keepRatio ? 'active' : ''}`}
                    style={{ marginTop: 18, height: 34 }}
                    onClick={() => setKeepRatio((v) => !v)}
                    title={keepRatio ? '已锁定宽高比' : '自由拉伸'}
                  >
                    {keepRatio ? <Link2 size={16} /> : <Unlink2 size={16} />}
                  </button>
                  <div style={{ flex: 1 }}>
                    <label className="field-label">高度 (px)</label>
                    <input
                      type="number"
                      min={1}
                      max={30000}
                      className="input"
                      value={height}
                      onChange={(e) => handleHeightChange(Number(e.target.value))}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[
                    { label: '4K (3840w)', w: 3840 },
                    { label: '2K (2560w)', w: 2560 },
                    { label: '1080P (1920w)', w: 1920 },
                    { label: '720P (1280w)', w: 1280 },
                    { label: '微信表情 (512w)', w: 512 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      className="tb-btn"
                      style={{ background: 'var(--bg-surface)', fontSize: 11 }}
                      onClick={() => handleWidthChange(p.w)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </>
            )}

            {resizeMode === 'percent' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    缩放比例：{percent}% → 预计 {Math.round((srcW * percent) / 100)} × {Math.round((srcH * percent) / 100)} px
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={400}
                  step={5}
                  value={percent}
                  onChange={(e) => setPercent(Number(e.target.value))}
                  style={{ width: '100%' }}
                />
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  {[25, 50, 75, 150, 200].map((v) => (
                    <button
                      key={v}
                      className="tb-btn"
                      style={{ background: 'var(--bg-surface)', fontSize: 11.5 }}
                      onClick={() => setPercent(v)}
                    >
                      {v}%
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Advanced Options */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label className="field-label">缩放重采样算法</label>
              <select className="select" value={kernel} onChange={(e) => setKernel(e.target.value as any)}>
                <option value="lanczos3">Lanczos3 (高清锐利推荐)</option>
                <option value="cubic">Bicubic (柔和自然)</option>
                <option value="nearest">Nearest (像素画无模糊)</option>
              </select>
            </div>
            <div>
              <label className="field-label">印刷 DPI (留空保持默认)</label>
              <input
                type="number"
                className="input"
                placeholder="例如 300"
                value={dpi}
                onChange={(e) => setDpi(e.target.value)}
              />
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={stripMetadata}
              onChange={(e) => setStripMetadata(e.target.checked)}
            />
            <span>清除 EXIF / GPS 等拍摄隐私元数据</span>
          </label>
            </>
          )}

          {error && (
            <div style={{ color: '#f87171', fontSize: 12.5, background: 'rgba(239,68,68,0.12)', padding: 10, borderRadius: 8 }}>
              {error}
            </div>
          )}

          {result && (
            <div
              style={{
                background: 'rgba(34, 197, 94, 0.12)',
                border: '1px solid rgba(34, 197, 94, 0.35)',
                borderRadius: 10,
                padding: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={18} style={{ color: '#22c55e', flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 700, color: '#4ade80' }}>转换成功！</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{result.summary}</div>
                </div>
              </div>
              <button
                className="btn btn-secondary"
                style={{ height: 30, fontSize: 12 }}
                onClick={() => window.kantu.revealInExplorer(result.lastOutput)}
              >
                <FolderOpen size={14} /> 打开所在目录
              </button>
            </div>
          )}
        </div>

        <div className="modal-footer">
          {progress && <span style={{ marginRight: 'auto', fontSize: 12, color: 'var(--accent-text)' }}>{progress}</span>}
          <button className="btn btn-secondary" onClick={onClose}>
            关闭
          </button>
          <button className="btn btn-primary" disabled={running} onClick={handleStart}>
            {running ? <Loader2 size={15} style={{ animation: 'spin 0.9s linear infinite' }} /> : <FileOutput size={15} />}
            <span>
              {running
                ? '正在处理...'
                : scope === 'target-kb'
                ? `一键压至 ${targetSizeKb} KB 以内并保存`
                : scope === 'single'
                ? '开始转换并保存'
                : '选择目录并批量转换'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
