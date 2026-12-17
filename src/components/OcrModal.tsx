import React, { useEffect, useRef, useState } from 'react';
import { Copy, Crop, Download, FileText, Loader2, ScanText, Sparkles, X } from 'lucide-react';
import { AppSettings, LoadedImageResult, OcrLineBox, OcrPreprocessMode } from '../types';
import { extractPdfPlainText } from '../utils/pdfRenderer';

interface OcrModalProps {
  sourceDataUrl: string;
  currentImage: LoadedImageResult | null;
  pageIndex: number;
  settings: AppSettings;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const OcrModal: React.FC<OcrModalProps> = ({
  sourceDataUrl,
  currentImage,
  pageIndex,
  settings,
  onClose,
  onToast,
}) => {
  const isPdf = currentImage?.kind === 'pdf';
  const imgRef = useRef<HTMLImageElement>(null);
  const [engine, setEngine] = useState<'pdf-native' | 'paddle' | 'local' | 'ai'>(isPdf ? 'pdf-native' : 'paddle');
  const [language, setLanguage] = useState<string>(settings.ocrLanguage || 'zh-Hans-CN');
  const [preprocessMode, setPreprocessMode] = useState<OcrPreprocessMode>('auto');
  const [pdfAllPages, setPdfAllPages] = useState(false);
  const [languages, setLanguages] = useState<Array<{ tag: string; name: string }>>([
    { tag: 'zh-Hans-CN', name: '简体中文 (系统离线)' },
    { tag: 'en-US', name: 'English (系统离线)' },
  ]);

  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [lines, setLines] = useState<OcrLineBox[]>([]);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [modeBadge, setModeBadge] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imgNatural, setImgNatural] = useState({ w: 1, h: 1 });

  // Optional region box selection
  const [selecting, setSelecting] = useState(false);
  const [selRect, setSelRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    window.kantu.getOcrLanguages().then((list) => {
      if (list && list.length > 0) setLanguages(list);
    });
  }, []);

  // Automatically trigger PDF native text extraction or high-accuracy local PaddleOCR PP-OCRv4
  useEffect(() => {
    if (isPdf && currentImage) {
      runExtract(null, 'pdf-native', language, preprocessMode, false);
    } else {
      runExtract(null, 'paddle', language, preprocessMode, false);
    }
  }, []);

  const cropDataUrl = async (rect: { x: number; y: number; w: number; h: number }): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const sx = Math.max(0, Math.round(rect.x * img.naturalWidth));
        const sy = Math.max(0, Math.round(rect.y * img.naturalHeight));
        const sw = Math.max(1, Math.round(rect.w * img.naturalWidth));
        const sh = Math.max(1, Math.round(rect.h * img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = sw;
        c.height = sh;
        c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('局部裁剪图像加载失败'));
      img.src = sourceDataUrl;
    });
  };

  const runExtract = async (
    region: { x: number; y: number; w: number; h: number } | null = selRect,
    useEngine: 'pdf-native' | 'paddle' | 'local' | 'ai' = engine,
    useLang: string = language,
    usePreprocess: OcrPreprocessMode = preprocessMode,
    useAllPages: boolean = pdfAllPages
  ) => {
    const seq = ++reqSeqRef.current;
    setError(null);
    setLoading(true);
    setLines([]);
    setModeBadge(null);

    try {
      // 1. Native PDF embedded text extraction (100% lossless!)
      if (useEngine === 'pdf-native' && isPdf && currentImage && !region) {
        const t0 = Date.now();
        const pdfRes = await extractPdfPlainText(currentImage.displayUrl, pageIndex, useAllPages);
        if (seq !== reqSeqRef.current) return;
        if (pdfRes.hasText) {
          setText(pdfRes.text);
          setDurationMs(Date.now() - t0);
          setModeBadge(useAllPages ? `PDF 原生文字无损提取 (共 ${pdfRes.pageCount} 页)` : 'PDF 原生文字无损提取 (100% 精准)');
          setLoading(false);
          return;
        }
        // Scanned PDF (no embedded text layer) — automatically fall back to PaddleOCR!
        setEngine('paddle');
        useEngine = 'paddle';
        onToast('该 PDF 为扫描图片型文档，已自动切换为 PaddleOCR 本地高精度识别');
      }

      const targetUrl = region && region.w > 0.02 && region.h > 0.02 ? await cropDataUrl(region) : sourceDataUrl;
      if (seq !== reqSeqRef.current) return;

      if (useEngine === 'paddle') {
        const res = await window.kantu.runPaddleOcr({ dataUrl: targetUrl });
        if (seq !== reqSeqRef.current) return;
        setText(res.text || '');
        setLines(region ? [] : res.lines || []);
        setDurationMs(res.durationMs);
        if (res.preprocessUsed) setModeBadge(res.preprocessUsed);
        if (!res.text) {
          setError('PaddleOCR 未检测到文字，可尝试框选局部区域或切换到 Windows OCR / AI 视觉识字。');
        }
      } else if (useEngine === 'local') {
        const res = await window.kantu.runLocalOcr({
          dataUrl: targetUrl,
          language: useLang,
          preprocessMode: usePreprocess,
        });
        if (seq !== reqSeqRef.current) return;
        setText(res.text || '');
        setLines(region ? [] : res.lines || []);
        setDurationMs(res.durationMs);
        if (res.preprocessUsed) setModeBadge(res.preprocessUsed);
        if (!res.text) {
          setError('未在图像中检测到文字。您可尝试切换「增强模式」、框选局部区域，或使用「AI 视觉超精识字」。');
        }
      } else {
        const provider =
          settings.aiProviders.find((p) => p.id === settings.activeAiProviderId) || settings.aiProviders[0];
        const t0 = Date.now();
        const res = await window.kantu.runAiVision({
          provider,
          imageDataUrl: targetUrl,
          prompt:
            '请完整、精准地提取这张图片中的所有文字内容，严格保留原有数字、标点、换行或表格排版，只输出提取到的文字本身，不要添加额外解释。',
        });
        if (seq !== reqSeqRef.current) return;
        setText(res.text || '');
        setDurationMs(Date.now() - t0);
        setModeBadge(`AI 视觉模型 (${res.model})`);
      }
    } catch (err: any) {
      if (seq === reqSeqRef.current) setError(err?.message || '文字识别失败');
    } finally {
      if (seq === reqSeqRef.current) setLoading(false);
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    dragStart.current = { x: nx, y: ny };
    setSelecting(true);
    setSelRect({ x: nx, y: ny, w: 0, h: 0 });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!selecting || !dragStart.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setSelRect({
      x: Math.min(dragStart.current.x, nx),
      y: Math.min(dragStart.current.y, ny),
      w: Math.abs(nx - dragStart.current.x),
      h: Math.abs(ny - dragStart.current.y),
    });
  };

  const handleMouseUp = () => {
    if (!selecting) return;
    setSelecting(false);
    dragStart.current = null;
    if (selRect && selRect.w > 0.02 && selRect.h > 0.02) {
      const targetEngine = engine === 'pdf-native' ? 'paddle' : engine;
      if (engine === 'pdf-native') setEngine('paddle');
      runExtract(selRect, targetEngine, language, preprocessMode, pdfAllPages);
    } else {
      setSelRect(null);
    }
  };

  const handleCopy = async () => {
    if (!text) return;
    await window.kantu.copyTextToClipboard(text);
    onToast('已复制提取的文字到剪贴板！');
  };

  const handleExportTxt = async () => {
    const outPath = await window.kantu.saveFileDialog(`ocr_result_${Date.now()}.txt`, [
      { name: '纯文本文件', extensions: ['txt'] },
    ]);
    if (!outPath) return;
    await window.kantu.writeTextFile(outPath, text, true);
    onToast(`已导出文字至 ${outPath}`);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 1000, height: '84vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ScanText size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
            <span>提取文字</span>
            {modeBadge && <span className="pill-tag">{modeBadge}</span>}
            {durationMs !== null && <span className="pill-tag">{(durationMs / 1000).toFixed(2)}s</span>}
          </div>
          <button className="tb-btn" onClick={onClose}>
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: '1.05fr 1fr', gap: 16, overflow: 'hidden' }}>
          {/* Left: Image preview with box-selection & detected line highlights */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-secondary)' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <Crop size={13} /> 在图上拖动画框可「局部放大精准识别」
              </span>
              {selRect && (
                <button
                  className="tb-btn"
                  onClick={() => {
                    setSelRect(null);
                    runExtract(null, engine, language, preprocessMode, pdfAllPages);
                  }}
                >
                  恢复全图提取
                </button>
              )}
            </div>

            <div
              style={{
                flex: 1,
                background: 'var(--bg-canvas)',
                borderRadius: 10,
                border: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                padding: 8,
              }}
            >
              <div
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                style={{ position: 'relative', display: 'inline-block', maxWidth: '100%', maxHeight: '100%', cursor: 'crosshair' }}
              >
                <img
                  ref={imgRef}
                  src={sourceDataUrl}
                  alt="OCR preview"
                  draggable={false}
                  onLoad={(e) =>
                    setImgNatural({
                      w: e.currentTarget.naturalWidth || 1,
                      h: e.currentTarget.naturalHeight || 1,
                    })
                  }
                  style={{ maxWidth: '100%', maxHeight: '58vh', display: 'block', borderRadius: 4 }}
                />

                {!selRect &&
                  lines.map((line, i) => (
                    <div
                      key={i}
                      title={line.text}
                      style={{
                        position: 'absolute',
                        left: `${(line.x / imgNatural.w) * 100}%`,
                        top: `${(line.y / imgNatural.h) * 100}%`,
                        width: `${(line.width / imgNatural.w) * 100}%`,
                        height: `${(line.height / imgNatural.h) * 100}%`,
                        border: '1.5px solid rgba(34, 197, 94, 0.85)',
                        background: 'rgba(34, 197, 94, 0.14)',
                        pointerEvents: 'none',
                      }}
                    />
                  ))}

                {selRect && (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${selRect.x * 100}%`,
                      top: `${selRect.y * 100}%`,
                      width: `${selRect.w * 100}%`,
                      height: `${selRect.h * 100}%`,
                      border: '2px dashed #3b82f6',
                      background: 'rgba(59, 130, 246, 0.18)',
                      pointerEvents: 'none',
                    }}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Right: Engine controls & Extracted Text */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {isPdf && (
                <button
                  className={`btn ${engine === 'pdf-native' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, height: 32, fontSize: 11.5, padding: '0 8px' }}
                  onClick={() => {
                    setEngine('pdf-native');
                    setSelRect(null);
                    runExtract(null, 'pdf-native', language, preprocessMode, pdfAllPages);
                  }}
                >
                  <FileText size={13} /> PDF 原生文字
                </button>
              )}
              <button
                className={`btn ${engine === 'paddle' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ flex: 1, height: 32, fontSize: 11.5, padding: '0 8px' }}
                onClick={() => {
                  setEngine('paddle');
                  runExtract(selRect, 'paddle', language, preprocessMode, pdfAllPages);
                }}
              >
                <ScanText size={13} /> PaddleOCR 高精(推荐)
              </button>
              <button
                className={`btn ${engine === 'local' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ flex: 1, height: 32, fontSize: 11.5, padding: '0 8px' }}
                onClick={() => {
                  setEngine('local');
                  runExtract(selRect, 'local', language, preprocessMode, pdfAllPages);
                }}
              >
                <ScanText size={13} /> Windows 极速 OCR
              </button>
              <button
                className={`btn ${engine === 'ai' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ flex: 1, height: 32, fontSize: 11.5, padding: '0 8px' }}
                onClick={() => {
                  setEngine('ai');
                  runExtract(selRect, 'ai', language, preprocessMode, pdfAllPages);
                }}
              >
                <Sparkles size={13} /> AI 视觉识字
              </button>
            </div>

            {engine === 'pdf-native' && isPdf && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button
                  className={`btn ${!pdfAllPages ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, height: 30, fontSize: 12 }}
                  onClick={() => {
                    setPdfAllPages(false);
                    runExtract(null, 'pdf-native', language, preprocessMode, false);
                  }}
                >
                  提取当前页文字
                </button>
                <button
                  className={`btn ${pdfAllPages ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, height: 30, fontSize: 12 }}
                  onClick={() => {
                    setPdfAllPages(true);
                    runExtract(null, 'pdf-native', language, preprocessMode, true);
                  }}
                >
                  一键提取整份 PDF 全部页面
                </button>
              </div>
            )}

            {engine === 'local' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'center' }}>
                <select
                  className="select"
                  value={language}
                  onChange={(e) => {
                    setLanguage(e.target.value);
                    runExtract(selRect, 'local', e.target.value, preprocessMode, pdfAllPages);
                  }}
                  title="识别语言"
                >
                  {languages.map((l) => (
                    <option key={l.tag} value={l.tag}>
                      {l.name}
                    </option>
                  ))}
                </select>
                <select
                  className="select"
                  value={preprocessMode}
                  onChange={(e) => {
                    const m = e.target.value as OcrPreprocessMode;
                    setPreprocessMode(m);
                    runExtract(selRect, 'local', language, m, pdfAllPages);
                  }}
                  title="图像预处理增强模式"
                >
                  <option value="auto">自动高清增强 (推荐)</option>
                  <option value="document">文档高对比增强</option>
                  <option value="invert">暗色截图反相增强</option>
                  <option value="original">原图直出</option>
                </select>
                <button
                  className="btn btn-secondary"
                  style={{ flexShrink: 0 }}
                  disabled={loading}
                  onClick={() => runExtract(selRect, engine, language, preprocessMode, pdfAllPages)}
                >
                  重新识别
                </button>
              </div>
            )}

            {loading && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--accent-text)', fontSize: 12.5 }}>
                <Loader2 size={15} style={{ animation: 'spin 0.9s linear infinite' }} />
                <span>
                  {engine === 'pdf-native'
                    ? '正在无损提取 PDF 原生文字层...'
                    : engine === 'paddle'
                    ? '正在使用本地 PaddleOCR PP-OCRv4 深度神经网络模型精准识别...'
                    : engine === 'local'
                    ? '正在执行高清锐化预处理并调用 Windows OCR 引擎...'
                    : '正在调用 AI 视觉 API 超精识字...'}
                </span>
              </div>
            )}

            {error && (
              <div style={{ color: '#fbbf24', fontSize: 12, background: 'rgba(245,158,11,0.12)', padding: 9, borderRadius: 8 }}>
                {error}
              </div>
            )}

            <textarea
              className="textarea"
              style={{ flex: 1, fontFamily: 'Consolas, "Microsoft YaHei UI", monospace', fontSize: 13 }}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="提取结果将显示在此处，可直接编辑、复制或导出..."
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>共 {text.length} 个字符</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-secondary" disabled={!text} onClick={handleExportTxt}>
                  <Download size={14} /> 导出 TXT
                </button>
                <button className="btn btn-success" disabled={!text} onClick={handleCopy}>
                  <Copy size={14} /> 复制全部文字
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
