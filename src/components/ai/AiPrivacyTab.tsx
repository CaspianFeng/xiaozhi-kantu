import React, { useEffect, useRef, useState } from 'react';
import { Copy, Download, Loader2, Save, ShieldAlert, Sparkles } from 'lucide-react';
import { AiProviderConfig, OcrLineBox } from '../../types';

interface RedactItem {
  id: string;
  label: string;
  category: string;
  line: OcrLineBox;
  checked: boolean;
  source: 'regex' | 'ai';
}

interface AiPrivacyTabProps {
  sourceDataUrl: string;
  filePath: string;
  provider: AiProviderConfig;
  onSaved: (savedPath: string) => void;
  onToast: (msg: string) => void;
}

const REGEX_RULES: Array<{ category: string; regex: RegExp }> = [
  { category: '身份证号', regex: /\b[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/ },
  { category: '手机号', regex: /(?<!\d)1[3-9]\d{9}(?!\d)/ },
  { category: '银行卡/长账号', regex: /(?<!\d)\d{16,19}(?!\d)/ },
  { category: '邮箱地址', regex: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ },
  { category: '金额数字', regex: /(?:￥|¥|RMB|USD|\$)\s?\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s?元/i },
  { category: '车牌号', regex: /[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-HJ-NP-Z0-9]{4,5}[A-HJ-NP-Z0-9挂学警港澳]/ },
  { category: '统一社会信用代码', regex: /\b[0-9A-HJ-NPQRTUWXY]{2}\d{6}[0-9A-HJ-NPQRTUWXY]{10}\b/ },
  { category: '姓名/证件标签', regex: /(?:姓名|住址|地址|电话|手机|身份证|户籍|账号|开户行|联系人)[：:]/ },
];

function applyBoxMask(
  ctx: CanvasRenderingContext2D,
  box: OcrLineBox,
  style: 'pixel' | 'black' | 'blur'
) {
  const pad = 4;
  const x = Math.max(0, Math.floor(box.x - pad));
  const y = Math.max(0, Math.floor(box.y - pad));
  const w = Math.min(ctx.canvas.width - x, Math.ceil(box.width + pad * 2));
  const h = Math.min(ctx.canvas.height - y, Math.ceil(box.height + pad * 2));
  if (w <= 2 || h <= 2) return;

  if (style === 'black') {
    ctx.save();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x, y, w, h);
    ctx.restore();
    return;
  }

  if (style === 'blur') {
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const tctx = tmp.getContext('2d')!;
    tctx.filter = `blur(${Math.max(8, Math.round(h * 0.35))}px)`;
    tctx.drawImage(ctx.canvas, x, y, w, h, 0, 0, w, h);
    ctx.drawImage(tmp, x, y);
    return;
  }

  // Pixel mosaic
  const bs = Math.max(8, Math.round(Math.min(w, h) * 0.35));
  const imgData = ctx.getImageData(x, y, w, h);
  const d = imgData.data;
  for (let by = 0; by < h; by += bs) {
    for (let bx = 0; bx < w; bx += bs) {
      const bw = Math.min(bs, w - bx);
      const bh = Math.min(bs, h - by);
      let r = 0, g = 0, b = 0, a = 0, cnt = 0;
      for (let py = by; py < by + bh; py++) {
        for (let px = bx; px < bx + bw; px++) {
          const i = (py * w + px) * 4;
          r += d[i]; g += d[i + 1]; b += d[i + 2]; a += d[i + 3];
          cnt++;
        }
      }
      r = Math.round(r / cnt); g = Math.round(g / cnt); b = Math.round(b / cnt); a = Math.round(a / cnt);
      for (let py = by; py < by + bh; py++) {
        for (let px = bx; px < bx + bw; px++) {
          const i = (py * w + px) * 4;
          d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a;
        }
      }
    }
  }
  ctx.putImageData(imgData, x, y);
}

export const AiPrivacyTab: React.FC<AiPrivacyTabProps> = ({
  sourceDataUrl,
  filePath,
  provider,
  onSaved,
  onToast,
}) => {
  const baseImgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [imgReady, setImgReady] = useState(false);

  const [ocrLines, setOcrLines] = useState<OcrLineBox[]>([]);
  const [items, setItems] = useState<RedactItem[]>([]);
  const [maskStyle, setMaskStyle] = useState<'pixel' | 'black' | 'blur'>('pixel');
  const [scanningOcr, setScanningOcr] = useState(false);
  const [scanningAi, setScanningAi] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      baseImgRef.current = img;
      setImgReady(true);
    };
    img.src = sourceDataUrl;
  }, [sourceDataUrl]);

  // Auto-run fast local OCR + regex privacy detection on open
  useEffect(() => {
    runLocalScan();
  }, [sourceDataUrl]);

  const runLocalScan = async () => {
    setScanningOcr(true);
    setError(null);
    try {
      const res = await window.kantu.runPaddleOcr({ dataUrl: sourceDataUrl });
      const lines = res.lines || [];
      setOcrLines(lines);

      const detected: RedactItem[] = [];
      lines.forEach((line, idx) => {
        for (const rule of REGEX_RULES) {
          if (rule.regex.test(line.text)) {
            detected.push({
              id: `line_${idx}`,
              label: line.text,
              category: rule.category,
              line,
              checked: true,
              source: 'regex',
            });
            return;
          }
        }
        // Also keep non-sensitive lines available as unchecked items so user can manually tick any line to mask!
        detected.push({
          id: `line_${idx}`,
          label: line.text,
          category: '普通文字',
          line,
          checked: false,
          source: 'regex',
        });
      });
      setItems(detected);
    } catch (err: any) {
      setError(err?.message || 'OCR 扫描失败');
    } finally {
      setScanningOcr(false);
    }
  };

  const runAiSemanticScan = async () => {
    if (!ocrLines.length) {
      setError('当前图片未识别到文字行');
      return;
    }
    setScanningAi(true);
    setError(null);
    try {
      const numbered = ocrLines.map((l, i) => `${i}: ${l.text}`).join('\n');
      const res = await window.kantu.runAiTextChat({
        provider,
        jsonMode: true,
        systemPrompt:
          '你是隐私脱敏专家。分析编号文本行，找出所有包含个人隐私或商业机密的行（如人名、公司名、家庭/办公住址、手机号、身份证号、银行卡、金额、合同号、微信号、车牌等）。只返回 JSON：{"sensitive":[{"index":0,"category":"人名"}]}。',
        userPrompt: `请识别以下文本行中需要打码脱敏的行：\n${numbered}`,
      });
      const jsonMatch = res.text.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : res.text);
      const list: Array<{ index: number; category: string }> = parsed?.sensitive || [];
      const map = new Map<number, string>();
      list.forEach((s) => map.set(Number(s.index), s.category || 'AI敏感信息'));

      setItems((prev) =>
        prev.map((it, idx) =>
          map.has(idx)
            ? { ...it, checked: true, category: map.get(idx)!, source: 'ai' }
            : it
        )
      );
      onToast(`AI 语义扫描完成：共标出 ${map.size} 处敏感隐私信息`);
    } catch (err: any) {
      setError(err?.message || 'AI 语义扫描失败（请检查 API Key）');
    } finally {
      setScanningAi(false);
    }
  };

  // Redraw masked canvas whenever items or style change
  useEffect(() => {
    if (!imgReady || !baseImgRef.current || !canvasRef.current) return;
    const img = baseImgRef.current;
    const c = canvasRef.current;
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    for (const item of items) {
      if (item.checked) {
        applyBoxMask(ctx, item.line, maskStyle);
      }
    }
  }, [imgReady, items, maskStyle]);

  const checkedCount = items.filter((i) => i.checked).length;

  const handleCopy = async () => {
    if (!canvasRef.current) return;
    await window.kantu.copyImageToClipboard(canvasRef.current.toDataURL('image/png'));
    onToast('已复制脱敏后的图片到剪贴板！');
  };

  const handleSaveAs = async () => {
    if (!canvasRef.current) return;
    const base = filePath.replace(/\.[^/.]+$/, '');
    const outPath = await window.kantu.saveFileDialog(`${base}_redacted.png`);
    if (!outPath) return;
    await window.kantu.saveDataUrl(canvasRef.current.toDataURL('image/png'), outPath);
    onSaved(outPath);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 16, flex: 1, overflow: 'hidden' }}>
      {/* Preview */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
          <span style={{ color: 'var(--text-secondary)' }}>
            已自动打码 <strong style={{ color: '#4ade80' }}>{checkedCount}</strong> 处隐私区域（可点击右侧列表精确勾选）
          </span>
          <div style={{ display: 'flex', gap: 4 }}>
            {(
              [
                { id: 'pixel', label: '像素马赛克' },
                { id: 'black', label: '黑色遮挡条' },
                { id: 'blur', label: '高斯模糊' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                className={`tb-btn ${maskStyle === s.id ? 'active' : ''}`}
                onClick={() => setMaskStyle(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div
          style={{
            flex: 1,
            background: '#0b0d11',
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
      </div>

      {/* Controls */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary" style={{ flex: 1, fontSize: 12 }} disabled={scanningOcr} onClick={runLocalScan}>
            {scanningOcr ? <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> : <ShieldAlert size={14} />}
            <span>本地规则扫描</span>
          </button>
          <button
            className="btn btn-primary"
            style={{ flex: 1, fontSize: 12 }}
            disabled={scanningOcr || scanningAi || ocrLines.length === 0}
            onClick={runAiSemanticScan}
            title="调用 DeepSeek / OpenAI / Gemini 识别人名、公司名、地址等语义隐私"
          >
            {scanningAi ? <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> : <Sparkles size={14} strokeWidth={1.75} />}
            <span>AI 语义扫描</span>
          </button>
        </div>

        {error && (
          <div style={{ color: '#f87171', fontSize: 12, background: 'rgba(239,68,68,0.12)', padding: 8, borderRadius: 8 }}>
            {error}
          </div>
        )}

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
            gap: 5,
          }}
        >
          {scanningOcr ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 12.5 }}>
              正在使用 PaddleOCR 定位图中所有文字坐标...
            </div>
          ) : items.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
              未检测到可打码的文字行
            </div>
          ) : (
            items.map((item) => (
              <label
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 8px',
                  borderRadius: 7,
                  background: item.checked ? 'rgba(239,68,68,0.12)' : 'var(--bg-surface)',
                  border: item.checked ? '1px solid rgba(239,68,68,0.35)' : '1px solid var(--border)',
                  cursor: 'pointer',
                  fontSize: 12,
                }}
              >
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(e) =>
                    setItems((prev) => prev.map((p) => (p.id === item.id ? { ...p, checked: e.target.checked } : p)))
                  }
                />
                <span
                  className="pill-tag"
                  style={{
                    fontSize: 10.5,
                    background: item.checked ? 'rgba(239,68,68,0.22)' : undefined,
                    color: item.checked ? '#fca5a5' : undefined,
                  }}
                >
                  {item.category}
                </span>
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.label}>
                  {item.label}
                </span>
              </label>
            ))
          )}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary" style={{ flex: 1 }} onClick={handleCopy}>
            <Copy size={14} /> 复制脱敏图
          </button>
          <button className="btn btn-success" style={{ flex: 1 }} onClick={handleSaveAs}>
            <Download size={14} /> 另存为脱敏图
          </button>
        </div>
      </div>
    </div>
  );
};
