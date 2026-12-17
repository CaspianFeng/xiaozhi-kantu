import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, FileOutput, FileText, FolderOpen, Loader2, Plus, Trash2, X } from 'lucide-react';
import { FileEntry, LoadedImageResult } from '../types';
import { renderPdfPageToCanvas } from '../utils/pdfRenderer';
import { formatBytes } from '../utils/formatUtils';

interface PdfToolsModalProps {
  currentImage: LoadedImageResult | null;
  pageCount: number;
  allFiles: FileEntry[];
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const PdfToolsModal: React.FC<PdfToolsModalProps> = ({
  currentImage,
  pageCount,
  allFiles,
  onClose,
  onToast,
}) => {
  const isPdf = currentImage?.kind === 'pdf';
  const [tab, setTab] = useState<'export' | 'merge'>(isPdf ? 'export' : 'merge');

  // Export PDF pages state
  const [exportFmt, setExportFmt] = useState<'png' | 'jpg'>('png');
  const [exportScale, setExportScale] = useState(2);
  const [fromPage, setFromPage] = useState(1);
  const [toPage, setToPage] = useState(Math.max(1, pageCount));

  useEffect(() => {
    setToPage(Math.max(1, pageCount));
  }, [pageCount]);

  // Merge Images -> PDF state
  const imageFiles = allFiles.filter((f) => !['.pdf', '.ai', '.eps'].includes(f.ext.toLowerCase()));
  const [mergeList, setMergeList] = useState<Array<{ path: string; name: string }>>(() =>
    imageFiles.slice(0, 30).map((f) => ({ path: f.path, name: f.name }))
  );
  const [pageMode, setPageMode] = useState<'fit-image' | 'a4-portrait' | 'a4-landscape'>('a4-portrait');
  const [margin, setMargin] = useState(20);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [doneInfo, setDoneInfo] = useState<{ text: string; target: string; isDir: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const moveItem = (idx: number, delta: number) => {
    const next = [...mergeList];
    const target = idx + delta;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setMergeList(next);
  };

  const handleAddImage = async () => {
    const p = await window.kantu.openFileDialog();
    if (!p) return;
    const name = p.split(/[\\/]/).pop() || p;
    setMergeList((prev) => [...prev, { path: p, name }]);
  };

  const handleMerge = async () => {
    if (!mergeList.length) {
      setError('请至少保留 1 张待合并的图片');
      return;
    }
    setError(null);
    setDoneInfo(null);
    const outPath = await window.kantu.saveFileDialog('merged_document.pdf', [{ name: 'PDF 文档', extensions: ['pdf'] }]);
    if (!outPath) return;

    setBusy(true);
    setProgress(`正在将 ${mergeList.length} 张图片合成为 PDF...`);
    try {
      const res = await window.kantu.mergeImagesToPdf({
        filePaths: mergeList.map((m) => m.path),
        outputPath: outPath,
        pageMode,
        margin,
      });
      setDoneInfo({
        text: `合成成功！共 ${res.pageCount} 页 · 大小 ${formatBytes(res.size)}`,
        target: res.outputPath,
        isDir: false,
      });
      onToast('多图合并 PDF 完成！');
    } catch (err: any) {
      setError(err?.message || '合成 PDF 失败');
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const handleExportPdfPages = async () => {
    if (!currentImage || currentImage.kind !== 'pdf') return;
    setError(null);
    setDoneInfo(null);
    const outDir = await window.kantu.openFolderDialog();
    if (!outDir) return;

    const cleanDir = outDir.replace(/[\\/]+$/, '');
    const start = Math.max(1, Math.min(fromPage, pageCount));
    const end = Math.max(start, Math.min(toPage, pageCount));
    const baseName = currentImage.metadata.fileName.replace(/\.[^/.]+$/, '');

    setBusy(true);
    try {
      let exported = 0;
      for (let p = start; p <= end; p++) {
        setProgress(`正在渲染导出第 ${p} / ${end} 页...`);
        const { canvas } = await renderPdfPageToCanvas(currentImage.displayUrl, p - 1, exportScale);
        const dataUrl = exportFmt === 'jpg' ? canvas.toDataURL('image/jpeg', 0.92) : canvas.toDataURL('image/png');
        const outPath = `${cleanDir}\\${baseName}_page_${String(p).padStart(3, '0')}.${exportFmt}`;
        await window.kantu.saveDataUrl(dataUrl, outPath);
        exported++;
      }
      setDoneInfo({
        text: `已成功导出 ${exported} 页高清 ${exportFmt.toUpperCase()} 图片！`,
        target: cleanDir,
        isDir: true,
      });
      onToast(`PDF 批量导出完成 (${exported} 页)`);
    } catch (err: any) {
      setError(err?.message || '导出 PDF 页面失败');
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 680, maxHeight: '86vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileText size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
            <span>PDF 工具</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="apple-segmented">
              <button
                className={`apple-seg-item ${tab === 'merge' ? 'active' : ''}`}
                onClick={() => {
                  setTab('merge');
                  setError(null);
                  setDoneInfo(null);
                }}
              >
                多图合并为 PDF
              </button>
              <button
                className={`apple-seg-item ${tab === 'export' ? 'active' : ''}`}
                disabled={!isPdf}
                onClick={() => {
                  setTab('export');
                  setError(null);
                  setDoneInfo(null);
                }}
              >
                导出页面 {isPdf ? `(${pageCount}页)` : ''}
              </button>
            </div>
            <button className="tb-btn" onClick={onClose}>
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {tab === 'merge' ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  已选 {mergeList.length} 张图片（可调整先后顺序或增删）
                </span>
                <button className="btn btn-secondary" style={{ height: 28, fontSize: 12 }} onClick={handleAddImage}>
                  <Plus size={13} /> 添加图片
                </button>
              </div>

              <div
                style={{
                  maxHeight: 240,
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
                {mergeList.length === 0 ? (
                  <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                    暂无图片，点击右上角「添加图片」
                  </div>
                ) : (
                  mergeList.map((item, idx) => (
                    <div
                      key={`${item.path}_${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '5px 8px',
                        borderRadius: 6,
                        background: 'var(--bg-surface)',
                        fontSize: 12,
                      }}
                    >
                      <span style={{ width: 22, color: 'var(--text-muted)', fontWeight: 700 }}>{idx + 1}.</span>
                      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.name}
                      </span>
                      <button className="tb-btn" style={{ height: 24 }} disabled={idx === 0} onClick={() => moveItem(idx, -1)}>
                        <ArrowUp size={12} />
                      </button>
                      <button
                        className="tb-btn"
                        style={{ height: 24 }}
                        disabled={idx === mergeList.length - 1}
                        onClick={() => moveItem(idx, 1)}
                      >
                        <ArrowDown size={12} />
                      </button>
                      <button
                        className="tb-btn"
                        style={{ height: 24, color: '#f87171' }}
                        onClick={() => setMergeList((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label className="field-label">PDF 页面排版</label>
                  <select className="select" value={pageMode} onChange={(e) => setPageMode(e.target.value as any)}>
                    <option value="a4-portrait">标准 A4 竖版（居中自适应，适合打印）</option>
                    <option value="a4-landscape">标准 A4 横版</option>
                    <option value="fit-image">按每张原图精确尺寸（无白边）</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">页边距 ({margin} pt)</label>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    disabled={pageMode === 'fit-image'}
                    value={margin}
                    onChange={(e) => setMargin(Number(e.target.value))}
                    style={{ width: '100%', marginTop: 8 }}
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                当前文档：<strong>{currentImage?.metadata.fileName}</strong>（共 {pageCount} 页）
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label className="field-label">起始页码</label>
                  <input
                    type="number"
                    className="input"
                    min={1}
                    max={pageCount}
                    value={fromPage}
                    onChange={(e) => setFromPage(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="field-label">结束页码</label>
                  <input
                    type="number"
                    className="input"
                    min={1}
                    max={pageCount}
                    value={toPage}
                    onChange={(e) => setToPage(Number(e.target.value))}
                  />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label className="field-label">导出图片格式</label>
                  <select className="select" value={exportFmt} onChange={(e) => setExportFmt(e.target.value as any)}>
                    <option value="png">PNG 无损高清</option>
                    <option value="jpg">JPG 轻量通用</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">渲染清晰度倍率</label>
                  <select className="select" value={exportScale} onChange={(e) => setExportScale(Number(e.target.value))}>
                    <option value={1.5}>标准清晰 (1.5x)</option>
                    <option value={2}>高清推荐 (2.0x / ~144 DPI)</option>
                    <option value={3}>印刷超清 (3.0x / ~216 DPI)</option>
                  </select>
                </div>
              </div>
            </>
          )}

          {error && (
            <div style={{ color: '#f87171', fontSize: 12, background: 'rgba(239,68,68,0.12)', padding: 10, borderRadius: 8 }}>
              {error}
            </div>
          )}

          {doneInfo && (
            <div
              style={{
                background: 'rgba(34,197,94,0.12)',
                border: '1px solid rgba(34,197,94,0.35)',
                borderRadius: 10,
                padding: '10px 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span style={{ color: '#4ade80', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={16} /> {doneInfo.text}
              </span>
              <button
                className="btn btn-secondary"
                style={{ height: 28, fontSize: 12 }}
                onClick={() =>
                  doneInfo.isDir ? window.kantu.openExternal(doneInfo.target) : window.kantu.revealInExplorer(doneInfo.target)
                }
              >
                <FolderOpen size={13} /> 打开位置
              </button>
            </div>
          )}
        </div>

        <div className="modal-footer">
          {progress && (
            <span style={{ marginRight: 'auto', fontSize: 12, color: 'var(--accent-text)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> {progress}
            </span>
          )}
          <button className="btn btn-secondary" onClick={onClose}>
            关闭
          </button>
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={tab === 'merge' ? handleMerge : handleExportPdfPages}
          >
            <FileOutput size={15} />
            <span>{tab === 'merge' ? '一键合成为 PDF' : '选择目录并批量导出'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
