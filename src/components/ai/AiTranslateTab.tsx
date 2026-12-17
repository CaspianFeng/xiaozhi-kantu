import React, { useEffect, useRef, useState } from 'react';
import { Copy, Download, Languages, Loader2, Sparkles } from 'lucide-react';
import { AiProviderConfig, OcrLineBox } from '../../types';

interface TranslatedLine {
  box: OcrLineBox;
  original: string;
  translated: string;
  enabled: boolean;
}

interface AiTranslateTabProps {
  sourceDataUrl: string;
  filePath: string;
  provider: AiProviderConfig;
  onSaved: (savedPath: string) => void;
  onToast: (msg: string) => void;
}

function sampleEdgeBgColor(srcData: ImageData, box: OcrLineBox): { bg: string; fg: string } {
  const w = srcData.width;
  const h = srcData.height;
  const data = srcData.data;
  const pts = [
    [Math.max(0, box.x - 3), Math.max(0, box.y - 3)],
    [Math.min(w - 1, box.x + box.width + 3), Math.max(0, box.y - 3)],
    [Math.max(0, box.x - 3), Math.min(h - 1, box.y + box.height + 3)],
    [Math.min(w - 1, box.x + box.width + 3), Math.min(h - 1, box.y + box.height + 3)],
  ];
  let r = 0, g = 0, b = 0;
  for (const [px, py] of pts) {
    const ix = Math.max(0, Math.min(w - 1, Math.round(px)));
    const iy = Math.max(0, Math.min(h - 1, Math.round(py)));
    const off = (iy * w + ix) * 4;
    r += data[off];
    g += data[off + 1];
    b += data[off + 2];
  }
  r = Math.round(r / pts.length);
  g = Math.round(g / pts.length);
  b = Math.round(b / pts.length);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return {
    bg: `rgb(${r},${g},${b})`,
    fg: luma > 138 ? '#111827' : '#f8fafc',
  };
}

export const AiTranslateTab: React.FC<AiTranslateTabProps> = ({
  sourceDataUrl,
  filePath,
  provider,
  onSaved,
  onToast,
}) => {
  const baseImgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [imgReady, setImgReady] = useState(false);

  const [targetLang, setTargetLang] = useState('简体中文');
  const [lines, setLines] = useState<TranslatedLine[]>([]);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      baseImgRef.current = img;
      setImgReady(true);
    };
    img.src = sourceDataUrl;
  }, [sourceDataUrl]);

  // Redraw translated overlay in-place whenever lines update
  useEffect(() => {
    if (!imgReady || !baseImgRef.current || !canvasRef.current) return;
    const img = baseImgRef.current;
    const c = canvasRef.current;
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    // Capture clean immutable source pixels once before drawing any translated patches
    const srcPixels = ctx.getImageData(0, 0, c.width, c.height);

    for (const item of lines) {
      if (!item.enabled || !item.translated.trim()) continue;
      const b = item.box;
      const { bg, fg } = sampleEdgeBgColor(srcPixels, b);

      // Erase original text cleanly with matched local background
      const pad = 3;
      ctx.save();
      ctx.fillStyle = bg;
      ctx.fillRect(Math.max(0, b.x - pad), Math.max(0, b.y - pad), b.width + pad * 2, b.height + pad * 2);

      // Fit translated text neatly inside the original bounding box
      let fontSize = Math.max(11, Math.round(b.height * 0.78));
      ctx.font = `600 ${fontSize}px "Microsoft YaHei UI", "Segoe UI", sans-serif`;
      let measured = ctx.measureText(item.translated).width;
      const maxW = Math.max(b.width * 1.15, 24);
      while (measured > maxW && fontSize > 10) {
        fontSize = Math.max(10, Math.floor(fontSize * 0.88));
        ctx.font = `600 ${fontSize}px "Microsoft YaHei UI", "Segoe UI", sans-serif`;
        measured = ctx.measureText(item.translated).width;
      }

      ctx.fillStyle = fg;
      ctx.textBaseline = 'middle';
      ctx.fillText(item.translated, b.x, b.y + b.height / 2, maxW);
      ctx.restore();
    }
  }, [imgReady, lines]);

  const handleRunTranslate = async () => {
    setError(null);
    setRunning(true);
    try {
      setStatus('第 1 步：PaddleOCR 正在定位图中所有文字...');
      const ocrRes = await window.kantu.runPaddleOcr({ dataUrl: sourceDataUrl });
      const detected = ocrRes.lines || [];
      if (!detected.length) {
        setError('图片中未识别到可翻译的文字');
        return;
      }

      setStatus(`第 2 步：正在调用 ${provider.name} 翻译 ${detected.length} 处文字...`);
      const payload = detected.map((l, idx) => ({ id: idx, text: l.text }));
      const aiRes = await window.kantu.runAiTextChat({
        provider,
        jsonMode: true,
        systemPrompt: `你是专业图片排版翻译专家。请将用户提供的 JSON 文本数组逐条自然、地道、简练地翻译为「${targetLang}」，译文长度尽量贴近原文以利于原位排版。只返回 JSON：{"translations":[{"id":0,"translated":"..."}]}。`,
        userPrompt: JSON.stringify(payload),
      });

      const jsonMatch = aiRes.text.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : aiRes.text);
      const tMap = new Map<number, string>();
      for (const t of parsed?.translations || []) {
        tMap.set(Number(t.id), String(t.translated ?? ''));
      }

      setLines(
        detected.map((box, idx) => ({
          box,
          original: box.text,
          translated: tMap.get(idx) ?? box.text,
          enabled: true,
        }))
      );
      onToast(`原位翻译完成：已替换 ${detected.length} 处文字！`);
    } catch (err: any) {
      setError(err?.message || '原位翻译失败（请确认已填写 DeepSeek / OpenAI / Gemini API Key）');
    } finally {
      setRunning(false);
      setStatus('');
    }
  };

  const handleCopy = async () => {
    if (!canvasRef.current) return;
    await window.kantu.copyImageToClipboard(canvasRef.current.toDataURL('image/png'));
    onToast('已复制翻译后的图片到剪贴板！');
  };

  const handleSaveAs = async () => {
    if (!canvasRef.current) return;
    const base = filePath.replace(/\.[^/.]+$/, '');
    const outPath = await window.kantu.saveFileDialog(`${base}_translated.png`);
    if (!outPath) return;
    await window.kantu.saveDataUrl(canvasRef.current.toDataURL('image/png'), outPath);
    onSaved(outPath);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 16, flex: 1, overflow: 'hidden' }}>
      {/* Preview */}
      <div
        style={{
          background: 'var(--bg-canvas)',
          borderRadius: 10,
          border: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 10,
          overflow: 'hidden',
        }}
      >
        <canvas ref={canvasRef} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 4 }} />
      </div>

      {/* Controls */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <select className="select" value={targetLang} onChange={(e) => setTargetLang(e.target.value)} style={{ maxWidth: 140 }}>
            <option value="简体中文">译为：简体中文</option>
            <option value="English">译为：English</option>
            <option value="日本語">译为：日本語</option>
            <option value="한국어">译为：한국어</option>
          </select>
          <button
            className="btn btn-primary"
            style={{ flex: 1 }}
            disabled={running}
            onClick={handleRunTranslate}
          >
            {running ? <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> : <Languages size={14} strokeWidth={1.75} />}
            <span>{running ? '正在翻译...' : '原位翻译'}</span>
          </button>
        </div>

        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          结合本地 PaddleOCR 定位 + DeepSeek / Gemini / OpenAI 翻译，纯文本模型也可直接实现海报/说明书原位翻译！
        </div>

        {status && <div style={{ fontSize: 12, color: 'var(--accent-text)' }}>{status}</div>}
        {error && (
          <div style={{ color: '#f87171', fontSize: 12, background: 'rgba(239,68,68,0.12)', padding: 8, borderRadius: 8 }}>
            {error}
          </div>
        )}

        {/* Editable Translation Lines */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            background: 'var(--bg-surface-2)',
            borderRadius: 10,
            border: '1px solid var(--border)',
            padding: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {lines.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
              点击上方「一键原位覆盖翻译」开始，翻译完成后可在此逐条微调译文并实时生效
            </div>
          ) : (
            lines.map((item, idx) => (
              <div
                key={idx}
                style={{
                  background: 'var(--bg-surface)',
                  borderRadius: 8,
                  padding: 8,
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-muted)' }}>
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) =>
                      setLines((prev) => prev.map((p, i) => (i === idx ? { ...p, enabled: e.target.checked } : p)))
                    }
                  />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    原文：{item.original}
                  </span>
                </div>
                <input
                  className="input"
                  style={{ height: 30, fontSize: 12.5 }}
                  value={item.translated}
                  onChange={(e) =>
                    setLines((prev) => prev.map((p, i) => (i === idx ? { ...p, translated: e.target.value } : p)))
                  }
                />
              </div>
            ))
          )}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary" style={{ flex: 1 }} disabled={lines.length === 0} onClick={handleCopy}>
            <Copy size={14} /> 复制译图
          </button>
          <button className="btn btn-success" style={{ flex: 1 }} disabled={lines.length === 0} onClick={handleSaveAs}>
            <Download size={14} /> 另存为翻译图
          </button>
        </div>
      </div>
    </div>
  );
};
