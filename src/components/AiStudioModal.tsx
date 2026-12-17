import React, { useEffect, useRef, useState } from 'react';
import {
  Brush,
  Copy,
  Download,
  Eraser,
  Eye,
  FileSpreadsheet,
  Languages,
  Loader2,
  Plus,
  Save,
  Settings2,
  ShieldAlert,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { AiProviderConfig, AppSettings } from '../types';
import { AiPrivacyTab } from './ai/AiPrivacyTab';
import { AiTranslateTab } from './ai/AiTranslateTab';
import { AiStructuredTab } from './ai/AiStructuredTab';

export type AiStudioTab = 'edit' | 'privacy' | 'translate' | 'structured' | 'vision' | 'config';

interface AiStudioModalProps {
  sourceDataUrl: string;
  filePath: string;
  initialTab?: AiStudioTab;
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onSaved: (savedPath: string) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const EDIT_PRESETS = [
  '老照片智能修复：去除折痕污渍、锐化五官细节并自然还原色彩',
  '无损高清超分放大：显著提升清晰度与纹理质感，消除模糊锯齿',
  '去除翻拍屏幕的摩尔纹、反光与眩光，还原清晰原图',
  '移除画面中的文字水印和多余杂物，保持背景自然',
  '将背景替换为唯美的蓝天白云与柔和自然光',
  '转换为精致的日系二次元动漫插画风格',
  '转为专业影棚级纯白背景电商产品图',
];

const VISION_PRESETS = [
  { label: '精准识字与排版', prompt: '请精准提取图中的所有文字和表格内容，按原格式清晰输出。' },
  { label: '翻译图中文字', prompt: '请识别图片中的文字，并将其自然流畅地翻译为中文（若已是中文则翻译为英文）。' },
  { label: '反推 AI 绘画提示词', prompt: '请详细分析这张图片的构图、光影、风格与主体，输出一段可用于 Midjourney / Stable Diffusion 的高质量中英文提示词。' },
  { label: '设计/摄影点评', prompt: '请从构图、色彩搭配、清晰度和视觉层次角度点评这张图片，并给出可落地的后期优化建议。' },
];

export const AiStudioModal: React.FC<AiStudioModalProps> = ({
  sourceDataUrl,
  filePath,
  initialTab = 'edit',
  settings,
  onUpdateSettings,
  onSaved,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<AiStudioTab>(initialTab);
  const [providers, setProviders] = useState<AiProviderConfig[]>(settings.aiProviders);
  const [activeId, setActiveId] = useState<string>(settings.activeAiProviderId);

  const activeProvider = providers.find((p) => p.id === activeId) || providers[0];

  // Edit state
  const [editPrompt, setEditPrompt] = useState('');
  const [useMask, setUseMask] = useState(false);
  const [brushSize, setBrushSize] = useState(28);
  const maskCanvasRef = useRef<HTMLCanvasElement>(null);
  const maskImgRef = useRef<HTMLImageElement>(null);
  const isMaskDrawing = useRef(false);
  const lastMaskPtRef = useRef<{ x: number; y: number } | null>(null);
  const [editLoading, setEditLoading] = useState(false);
  const [editResultUrl, setEditResultUrl] = useState<string | null>(null);
  const [editMessage, setEditMessage] = useState<string | null>(null);
  const [comparePct, setComparePct] = useState(50);

  // Vision state
  const [visionPrompt, setVisionPrompt] = useState('请详细描述这张图片的内容，并列出关键信息。');
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionOutput, setVisionOutput] = useState('');

  const [error, setError] = useState<string | null>(null);

  const syncMaskCanvasSize = () => {
    if (maskCanvasRef.current && maskImgRef.current && maskImgRef.current.naturalWidth > 0) {
      const c = maskCanvasRef.current;
      if (c.width !== maskImgRef.current.naturalWidth || c.height !== maskImgRef.current.naturalHeight) {
        c.width = maskImgRef.current.naturalWidth;
        c.height = maskImgRef.current.naturalHeight;
      }
    }
  };

  useEffect(() => {
    if (useMask) syncMaskCanvasSize();
  }, [useMask]);

  // Draw mask strokes at full 1.0 alpha with smooth lineTo interpolation (displayed with CSS opacity 0.65)
  // so destination-out produces true alpha=0 pixels for OpenAI /v1/images/edits!
  const drawMaskPoint = (e: React.MouseEvent<HTMLCanvasElement>, isStart = false) => {
    const c = maskCanvasRef.current;
    if (!c) return;
    syncMaskCanvasSize();
    const rect = c.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * c.width;
    const y = ((e.clientY - rect.top) / rect.height) * c.height;
    const ctx = c.getContext('2d')!;
    const strokeW = (brushSize * c.width) / Math.max(rect.width, 1);
    ctx.strokeStyle = '#ef4444';
    ctx.fillStyle = '#ef4444';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = strokeW;
    if (isStart || !lastMaskPtRef.current) {
      ctx.beginPath();
      ctx.arc(x, y, strokeW / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(lastMaskPtRef.current.x, lastMaskPtRef.current.y);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    lastMaskPtRef.current = { x, y };
  };

  const clearMask = () => {
    const c = maskCanvasRef.current;
    if (!c) return;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
  };

  const buildOpenAiMaskDataUrl = (): string | undefined => {
    const c = maskCanvasRef.current;
    if (!useMask || !c) return undefined;
    // OpenAI /v1/images/edits expects transparent pixels (alpha=0) for areas to edit, opaque for preserved areas
    const out = document.createElement('canvas');
    out.width = c.width;
    out.height = c.height;
    const octx = out.getContext('2d')!;
    octx.fillStyle = '#000000';
    octx.fillRect(0, 0, out.width, out.height);
    octx.globalCompositeOperation = 'destination-out';
    octx.drawImage(c, 0, 0);
    return out.toDataURL('image/png');
  };

  const handleRunEdit = async () => {
    if (!editPrompt.trim()) {
      setError('请输入您希望 AI 执行的修图/编辑指令');
      return;
    }
    setError(null);
    setEditLoading(true);
    setEditMessage(null);
    try {
      const maskDataUrl =
        useMask && maskCanvasRef.current
          ? activeProvider.type === 'openai-compatible'
            ? buildOpenAiMaskDataUrl()
            : maskCanvasRef.current.toDataURL('image/png')
          : undefined;

      const res = await window.kantu.runAiImageEdit({
        provider: activeProvider,
        imageDataUrl: sourceDataUrl,
        maskDataUrl,
        prompt: editPrompt.trim(),
      });
      setEditResultUrl(res.imageDataUrl);
      setEditMessage(res.message || `已使用 ${res.model} 完成 AI 图像编辑`);
    } catch (err: any) {
      setError(err?.message || 'AI 图像编辑请求失败，请检查 API Key、网络或模型名称');
    } finally {
      setEditLoading(false);
    }
  };

  const handleRunVision = async (customPrompt?: string) => {
    const p = (customPrompt ?? visionPrompt).trim();
    if (!p) return;
    setError(null);
    setVisionLoading(true);
    try {
      const res = await window.kantu.runAiVision({
        provider: activeProvider,
        imageDataUrl: sourceDataUrl,
        prompt: p,
      });
      setVisionOutput(res.text);
    } catch (err: any) {
      setError(err?.message || 'AI 识图分析请求失败');
    } finally {
      setVisionLoading(false);
    }
  };

  const handleSaveAiConfig = async () => {
    await onUpdateSettings({
      activeAiProviderId: activeId,
      aiProviders: providers,
    });
    onToast('AI 接口配置已保存！');
  };

  const updateActiveProviderField = (field: keyof AiProviderConfig, value: string) => {
    setProviders((prev) => prev.map((p) => (p.id === activeId ? { ...p, [field]: value } : p)));
  };

  const handleAddCustomProvider = () => {
    const newId = `custom_${Date.now()}`;
    const next: AiProviderConfig = {
      id: newId,
      name: '新建自定义 API 渠道',
      type: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      visionModel: 'deepseek-chat',
      imageEditModel: 'gpt-image-1',
    };
    setProviders((prev) => [...prev, next]);
    setActiveId(newId);
  };

  const handleSaveResultAs = async () => {
    if (!editResultUrl) return;
    const base = filePath.replace(/\.[^/.]+$/, '');
    const outPath = await window.kantu.saveFileDialog(`${base}_ai.png`);
    if (!outPath) return;
    await window.kantu.saveDataUrl(editResultUrl, outPath);
    onSaved(outPath);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 1080, height: '87vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
            <span>AI 助手</span>
            <span className="pill-tag">{activeProvider?.name}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="apple-segmented">
              {(
                [
                  { id: 'edit', label: '修图', icon: Wand2 },
                  { id: 'privacy', label: '隐私打码', icon: ShieldAlert },
                  { id: 'translate', label: '原位翻译', icon: Languages },
                  { id: 'structured', label: '表格 / 代码', icon: FileSpreadsheet },
                  { id: 'vision', label: '识图', icon: Eye },
                  { id: 'config', label: '接口', icon: Settings2 },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    className={`apple-seg-item ${tab === t.id ? 'active' : ''}`}
                    onClick={() => {
                      setError(null);
                      setTab(t.id);
                    }}
                  >
                    <Icon size={13} strokeWidth={1.75} /> {t.label}
                  </button>
                );
              })}
            </div>
            <button className="tb-btn" onClick={onClose}>
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14, overflow: 'hidden' }}>
          {tab === 'privacy' && activeProvider && (
            <AiPrivacyTab
              sourceDataUrl={sourceDataUrl}
              filePath={filePath}
              provider={activeProvider}
              onSaved={onSaved}
              onToast={onToast}
            />
          )}

          {tab === 'translate' && activeProvider && (
            <AiTranslateTab
              sourceDataUrl={sourceDataUrl}
              filePath={filePath}
              provider={activeProvider}
              onSaved={onSaved}
              onToast={onToast}
            />
          )}

          {tab === 'structured' && activeProvider && (
            <AiStructuredTab sourceDataUrl={sourceDataUrl} provider={activeProvider} onToast={onToast} />
          )}
          {/* TAB 1: AI IMAGE EDIT */}
          {tab === 'edit' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 16, flex: 1, overflow: 'hidden' }}>
              {/* Visual Preview / Mask Painter / Before-After Compare */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflow: 'hidden' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {!editResultUrl ? (
                      <>
                        <button
                          className={`tb-btn ${useMask ? 'active' : ''}`}
                          onClick={() => setUseMask((v) => !v)}
                        >
                          <Brush size={13} /> {useMask ? '局部涂抹蒙版：已开启' : '开启局部涂抹蒙版 (可选)'}
                        </button>
                        {useMask && (
                          <>
                            <input
                              type="range"
                              min={10}
                              max={80}
                              value={brushSize}
                              onChange={(e) => setBrushSize(Number(e.target.value))}
                              style={{ width: 72 }}
                              title="画笔大小"
                            />
                            <button className="tb-btn" onClick={clearMask}>
                              <Eraser size={13} /> 清除蒙版
                            </button>
                          </>
                        )}
                      </>
                    ) : (
                      <span style={{ color: '#4ade80', fontWeight: 600 }}>
                        拖动下方滑块对比「原图 vs AI 处理结果」
                      </span>
                    )}
                  </div>
                  {editResultUrl && (
                    <button className="tb-btn" onClick={() => setEditResultUrl(null)}>
                      返回原图重新编辑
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
                    padding: 10,
                    overflow: 'hidden',
                    position: 'relative',
                  }}
                >
                  {editResultUrl ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, width: '100%' }}>
                      <div className="compare-box" style={{ position: 'relative', display: 'inline-block', maxHeight: '52vh' }}>
                        <img
                          src={editResultUrl}
                          alt="AI result"
                          style={{ maxWidth: '100%', maxHeight: '52vh', display: 'block' }}
                        />
                        <div
                          style={{
                            position: 'absolute',
                            inset: 0,
                            clipPath: `inset(0 ${100 - comparePct}% 0 0)`,
                          }}
                        >
                          <img
                            src={sourceDataUrl}
                            alt="Original"
                            style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                          />
                        </div>
                        <div
                          style={{
                            position: 'absolute',
                            top: 0,
                            bottom: 0,
                            left: `${comparePct}%`,
                            width: 2,
                            background: '#fff',
                            boxShadow: '0 0 8px rgba(0,0,0,0.8)',
                          }}
                        />
                        <span
                          style={{
                            position: 'absolute',
                            top: 8,
                            left: 8,
                            background: 'rgba(0,0,0,0.68)',
                            color: '#ffffff',
                            padding: '2px 7px',
                            borderRadius: 5,
                            fontSize: 11,
                          }}
                        >
                          原图
                        </span>
                        <span
                          style={{
                            position: 'absolute',
                            top: 8,
                            right: 8,
                            background: 'var(--accent)',
                            color: '#ffffff',
                            padding: '2px 7px',
                            borderRadius: 5,
                            fontSize: 11,
                          }}
                        >
                          AI 编辑后
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={comparePct}
                        onChange={(e) => setComparePct(Number(e.target.value))}
                        style={{ width: '70%' }}
                      />
                    </div>
                  ) : (
                    <div style={{ position: 'relative', display: 'inline-block' }}>
                      <img
                        ref={maskImgRef}
                        src={sourceDataUrl}
                        alt="Source"
                        draggable={false}
                        onLoad={syncMaskCanvasSize}
                        style={{ maxWidth: '100%', maxHeight: '56vh', display: 'block', borderRadius: 4 }}
                      />
                      {useMask && (
                        <canvas
                          ref={maskCanvasRef}
                          onMouseDown={(e) => {
                            isMaskDrawing.current = true;
                            drawMaskPoint(e, true);
                          }}
                          onMouseMove={(e) => {
                            if (isMaskDrawing.current) drawMaskPoint(e, false);
                          }}
                          onMouseUp={() => {
                            isMaskDrawing.current = false;
                            lastMaskPtRef.current = null;
                          }}
                          onMouseLeave={() => {
                            isMaskDrawing.current = false;
                            lastMaskPtRef.current = null;
                          }}
                          style={{
                            position: 'absolute',
                            inset: 0,
                            width: '100%',
                            height: '100%',
                            opacity: 0.65,
                            cursor: 'crosshair',
                          }}
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Controls */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
                <div>
                  <label className="field-label">当前使用的 AI 渠道</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <select
                      className="select"
                      value={activeId}
                      onChange={(e) => {
                        setActiveId(e.target.value);
                        onUpdateSettings({ activeAiProviderId: e.target.value });
                      }}
                    >
                      {providers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.imageEditModel})
                        </option>
                      ))}
                    </select>
                    <button className="btn btn-secondary" style={{ flexShrink: 0 }} onClick={() => setTab('config')}>
                      配置 Key
                    </button>
                  </div>
                </div>

                <div>
                  <label className="field-label">修图 / 编辑提示词 (Prompt)</label>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 110 }}
                    value={editPrompt}
                    onChange={(e) => setEditPrompt(e.target.value)}
                    placeholder="描述你想要对图片做的修改，例如：去掉右下角水印、把背景换成海边夕阳、转为吉卜力动漫风格..."
                  />
                </div>

                <div>
                  <label className="field-label">快捷修图模板</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {EDIT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        className="tb-btn"
                        style={{
                          background: 'var(--bg-surface-2)',
                          border: '1px solid var(--border)',
                          height: 'auto',
                          padding: '5px 8px',
                          textAlign: 'left',
                          fontSize: 11.5,
                        }}
                        onClick={() => setEditPrompt(preset)}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {error && (
                  <div style={{ color: '#f87171', fontSize: 12, background: 'rgba(239,68,68,0.12)', padding: 10, borderRadius: 8 }}>
                    {error}
                  </div>
                )}

                {editMessage && (
                  <div style={{ color: '#4ade80', fontSize: 12, background: 'rgba(34,197,94,0.12)', padding: 9, borderRadius: 8 }}>
                    {editMessage}
                  </div>
                )}

                <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button
                    className="btn btn-primary"
                    style={{ height: 36 }}
                    disabled={editLoading}
                    onClick={handleRunEdit}
                  >
                    {editLoading ? (
                      <Loader2 size={15} style={{ animation: 'spin 0.9s linear infinite' }} />
                    ) : (
                      <Sparkles size={15} strokeWidth={1.75} />
                    )}
                    <span>{editLoading ? '正在处理...' : '开始编辑'}</span>
                  </button>

                  {editResultUrl && (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        className="btn btn-secondary"
                        style={{ flex: 1 }}
                        onClick={async () => {
                          await window.kantu.copyImageToClipboard(editResultUrl);
                          onToast('已复制 AI 处理后的图片！');
                        }}
                      >
                        <Copy size={14} /> 复制结果
                      </button>
                      <button className="btn btn-success" style={{ flex: 1 }} onClick={handleSaveResultAs}>
                        <Download size={14} /> 另存为图片
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: AI VISION ANALYSIS */}
          {tab === 'vision' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: 16, flex: 1, overflow: 'hidden' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
                <div
                  style={{
                    flex: 1,
                    background: 'var(--bg-canvas)',
                    borderRadius: 10,
                    border: '1px solid var(--border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 8,
                    overflow: 'hidden',
                  }}
                >
                  <img
                    src={sourceDataUrl}
                    alt="Vision target"
                    style={{ maxWidth: '100%', maxHeight: '48vh', objectFit: 'contain' }}
                  />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  {VISION_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      className="btn btn-secondary"
                      style={{ height: 32, fontSize: 12 }}
                      disabled={visionLoading}
                      onClick={() => {
                        setVisionPrompt(p.prompt);
                        handleRunVision(p.prompt);
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
                <div>
                  <label className="field-label">向 AI 提问关于此图的问题</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input"
                      value={visionPrompt}
                      onChange={(e) => setVisionPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (!e.nativeEvent.isComposing && e.key === 'Enter') handleRunVision();
                      }}
                    />
                    <button
                      className="btn btn-primary"
                      style={{ flexShrink: 0 }}
                      disabled={visionLoading}
                      onClick={() => handleRunVision()}
                    >
                      {visionLoading ? <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> : '发送'}
                    </button>
                  </div>
                </div>

                {error && (
                  <div style={{ color: '#f87171', fontSize: 12, background: 'rgba(239,68,68,0.12)', padding: 10, borderRadius: 8 }}>
                    {error}
                  </div>
                )}

                <textarea
                  className="textarea"
                  style={{ flex: 1, lineHeight: 1.65 }}
                  value={visionOutput}
                  onChange={(e) => setVisionOutput(e.target.value)}
                  placeholder="AI 识图分析结果将显示在这里..."
                />

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    className="btn btn-secondary"
                    disabled={!visionOutput}
                    onClick={async () => {
                      await window.kantu.copyTextToClipboard(visionOutput);
                      onToast('已复制 AI 分析结果');
                    }}
                  >
                    <Copy size={14} /> 复制回答
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: API CONFIG */}
          {tab === 'config' && (
            <div style={{ display: 'grid', gridTemplateColumns: '240px 1fr', gap: 16, flex: 1, overflow: 'hidden' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderRight: '1px solid var(--border)', paddingRight: 12, overflowY: 'auto' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div className="info-section-title" style={{ marginBottom: 0 }}>选择 / 管理 API 渠道</div>
                  <button className="tb-btn" style={{ height: 24, padding: '0 6px', fontSize: 11 }} onClick={handleAddCustomProvider} title="新增一个自定义 API 渠道">
                    <Plus size={12} /> 新增
                  </button>
                </div>
                {providers.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setActiveId(p.id)}
                    style={{
                      padding: '10px 10px',
                      borderRadius: 8,
                      textAlign: 'left',
                      background: p.id === activeId ? 'var(--bg-active)' : 'var(--bg-surface-2)',
                      border: p.id === activeId ? '1px solid rgba(59,130,246,0.45)' : '1px solid var(--border)',
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>{p.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{p.type}</div>
                  </button>
                ))}
              </div>

              {activeProvider && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
                  <div>
                    <label className="field-label">渠道名称</label>
                    <input
                      className="input"
                      value={activeProvider.name}
                      onChange={(e) => updateActiveProviderField('name', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-label">协议类型</label>
                    <select
                      className="select"
                      value={activeProvider.type}
                      onChange={(e) => updateActiveProviderField('type', e.target.value)}
                    >
                      <option value="openai-compatible">OpenAI 兼容协议 (支持 OpenAI / OneAPI / 通义千问 / 硅基流动 / DeepSeek)</option>
                      <option value="gemini">Google Gemini 原生协议 (支持 gemini-2.5-flash-image 原生修图)</option>
                      <option value="custom-http">自定义 HTTP / 本地 Stable Diffusion WebUI img2img</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label">API 地址 (Base URL)</label>
                    <input
                      className="input"
                      value={activeProvider.baseUrl}
                      onChange={(e) => updateActiveProviderField('baseUrl', e.target.value)}
                      placeholder="https://api.openai.com/v1"
                    />
                  </div>
                  <div>
                    <label className="field-label">API Key (保存在本地配置文件中，不会上传)</label>
                    <input
                      type="password"
                      className="input"
                      value={activeProvider.apiKey}
                      onChange={(e) => updateActiveProviderField('apiKey', e.target.value)}
                      placeholder="sk-..."
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div>
                      <label className="field-label">识图/OCR 视觉模型名</label>
                      <input
                        className="input"
                        value={activeProvider.visionModel}
                        onChange={(e) => updateActiveProviderField('visionModel', e.target.value)}
                        placeholder="gpt-4o-mini / gemini-2.5-flash"
                      />
                    </div>
                    <div>
                      <label className="field-label">修图/图像编辑模型名</label>
                      <input
                        className="input"
                        value={activeProvider.imageEditModel}
                        onChange={(e) => updateActiveProviderField('imageEditModel', e.target.value)}
                        placeholder="gpt-image-1 / gemini-2.5-flash-image"
                      />
                    </div>
                  </div>

                  {activeProvider.id === 'deepseek' && (
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--text-secondary)',
                        background: 'rgba(59, 130, 246, 0.1)',
                        border: '1px solid rgba(59, 130, 246, 0.25)',
                        borderRadius: 8,
                        padding: '8px 10px',
                        lineHeight: 1.55,
                      }}
                    >
                      提示：DeepSeek 官方接口默认地址为 <code>https://api.deepseek.com/v1</code>（支持 <code>deepseek-chat</code> / <code>deepseek-reasoner</code>）。若用于图片视觉识别或图像编辑，也可填入硅基流动等支持 <code>deepseek-ai/deepseek-vl2</code> 或多模态模型的兼容地址与模型名。
                    </div>
                  )}

                  <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
                    <button className="btn btn-primary" onClick={handleSaveAiConfig}>
                      <Save size={14} /> 保存并设为当前默认 AI 渠道
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
