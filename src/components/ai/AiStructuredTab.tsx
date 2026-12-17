import React, { useState } from 'react';
import { Code2, Copy, Download, FileSpreadsheet, GitBranch, Loader2, ReceiptText } from 'lucide-react';
import { AiProviderConfig } from '../../types';

interface AiStructuredTabProps {
  sourceDataUrl: string;
  provider: AiProviderConfig;
  onToast: (msg: string) => void;
}

type StructuredTask = 'table' | 'invoice' | 'contract' | 'ui-code' | 'mermaid';

function escapeCsvCell(val: string): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function rowsToCsv(rows: string[][]): string {
  return rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}

function rowsToMarkdown(rows: string[][]): string {
  if (!rows.length) return '';
  const header = `| ${rows[0].join(' | ')} |`;
  const sep = `| ${rows[0].map(() => '---').join(' | ')} |`;
  const body = rows.slice(1).map((r) => `| ${r.join(' | ')} |`);
  return [header, sep, ...body].join('\n');
}

export const AiStructuredTab: React.FC<AiStructuredTabProps> = ({ sourceDataUrl, provider, onToast }) => {
  const [task, setTask] = useState<StructuredTask>('invoice');
  // Auto-select OCR+Text pipeline for DeepSeek (pure text model) or Vision for multimodal models
  const isDeepSeekOfficial =
    provider.id === 'deepseek' || (provider.baseUrl || '').toLowerCase().includes('api.deepseek.com');
  const [inputMode, setInputMode] = useState<'ocr-text' | 'vision'>(isDeepSeekOfficial ? 'ocr-text' : 'vision');

  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [tableRows, setTableRows] = useState<string[][]>([]);
  const [rawOutput, setRawOutput] = useState('');

  const handleRun = async () => {
    setError(null);
    setLoading(true);
    setTableRows([]);
    setRawOutput('');

    try {
      const isTabular = task === 'table' || task === 'invoice' || task === 'contract';

      const taskPrompts: Record<StructuredTask, string> = {
        invoice:
          '请从该发票/报销单中提取所有关键字段，返回严格 JSON：{"headers":["字段名称","提取内容"],"rows":[["发票号码","..."],["开票日期","..."],["销售方名称","..."],["购买方名称","..."],["商品/服务明细","..."],["不含税金额","..."],["税额","..."],["价税合计(含税总额)","..."]]}。缺失项填"-"。',
        table:
          '请精准还原图中的表格数据结构，返回严格 JSON：{"headers":["列1","列2",...],"rows":[["值1","值2",...],...]}，确保每一行列数与 headers 一致。',
        contract:
          '请提取该合同/单据的核心条款摘要，返回严格 JSON：{"headers":["条款维度","核心内容"],"rows":[["文档标题","..."],["甲方","..."],["乙方","..."],["合同金额","..."],["有效期/签约日期","..."],["关键权利义务/违约风险","..."]]}。',
        'ui-code':
          '请根据这张界面截图/UI设计稿，还原为一个高颜值、响应式、可直接浏览器打开运行的完整单文件 HTML（内联现代 CSS）。只输出完整 HTML 代码本身，不要多余解释。',
        mermaid:
          '请分析这张流程图/架构图/思维导图的节点与连线关系，准确转换为标准 Mermaid 语法源码（如 flowchart TD 或 sequenceDiagram）。只输出 Mermaid 代码，不要多余解释。',
      };

      if (inputMode === 'ocr-text' && isTabular) {
        setStatus('第 1 步：PaddleOCR 正在提取图中坐标化文字...');
        const ocrRes = await window.kantu.runPaddleOcr({ dataUrl: sourceDataUrl });
        if (!ocrRes.lines.length) {
          throw new Error('未在图片中检测到文字，若为无文字 UI/图片请切换为「视觉模型直读」模式');
        }
        const spatialText = ocrRes.lines
          .map((l) => `[x:${l.x}, y:${l.y}] ${l.text}`)
          .join('\n');

        setStatus(`第 2 步：正在调用 ${provider.name} 结构化解析...`);
        const aiRes = await window.kantu.runAiTextChat({
          provider,
          jsonMode: true,
          systemPrompt: '你是精准的财务与表格结构化专家，根据带坐标的 OCR 文本还原精确二维表格 JSON。',
          userPrompt: `${taskPrompts[task]}\n\n以下是图片 OCR 提取的带坐标文本：\n${spatialText}`,
        });
        parseAndSetOutput(aiRes.text, true);
      } else {
        setStatus(`正在调用 ${provider.name} 视觉模型解析...`);
        const aiRes = await window.kantu.runAiVision({
          provider,
          imageDataUrl: sourceDataUrl,
          prompt: taskPrompts[task],
        });
        parseAndSetOutput(aiRes.text, isTabular);
      }
      onToast('AI 结构化提取完成！');
    } catch (err: any) {
      setError(err?.message || 'AI 解析失败（请检查 API Key 或尝试切换「PaddleOCR+文本模型」模式）');
    } finally {
      setLoading(false);
      setStatus('');
    }
  };

  const parseAndSetOutput = (text: string, expectTable: boolean) => {
    const cleaned = text.replace(/^```[\w-]*\n?/gm, '').replace(/```$/gm, '').trim();
    if (expectTable) {
      try {
        const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
        const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
        const headers: string[] = Array.isArray(parsed.headers) ? parsed.headers.map(String) : [];
        const rows: string[][] = Array.isArray(parsed.rows)
          ? parsed.rows.map((r: any) => (Array.isArray(r) ? r.map(String) : [String(r)]))
          : [];
        const combined = headers.length ? [headers, ...rows] : rows;
        if (combined.length > 0) {
          setTableRows(combined);
          setRawOutput(rowsToMarkdown(combined));
          return;
        }
      } catch {
        // Fallback to raw text display
      }
    }
    setRawOutput(cleaned);
  };

  const handleExportExcelCsv = async () => {
    if (!tableRows.length) return;
    const outPath = await window.kantu.saveFileDialog(`ai_table_${Date.now()}.csv`, [
      { name: 'Excel CSV 表格 (UTF-8)', extensions: ['csv'] },
    ]);
    if (!outPath) return;
    await window.kantu.writeTextFile(outPath, rowsToCsv(tableRows), true);
    onToast('已导出 Excel 表格 (.csv)，双击可用 Excel 直接打开且无中文乱码！');
    window.kantu.revealInExplorer(outPath);
  };

  const handleExportCodeFile = async () => {
    if (!rawOutput) return;
    const ext = task === 'ui-code' ? 'html' : task === 'mermaid' ? 'mmd' : 'md';
    const outPath = await window.kantu.saveFileDialog(`ai_export_${Date.now()}.${ext}`, [
      { name: `${ext.toUpperCase()} 文件`, extensions: [ext] },
    ]);
    if (!outPath) return;
    await window.kantu.writeTextFile(outPath, rawOutput, false);
    onToast(`已导出 ${outPath}`);
    if (ext === 'html') window.kantu.openExternal(outPath);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '0.85fr 1.35fr', gap: 16, flex: 1, overflow: 'hidden' }}>
      {/* Left: Task & Source */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
        <div
          style={{
            height: 190,
            background: '#0b0d11',
            borderRadius: 10,
            border: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 6,
            overflow: 'hidden',
          }}
        >
          <img src={sourceDataUrl} alt="Source" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label className="field-label" style={{ marginBottom: 0 }}>
            选择专业提取任务
          </label>
          {(
            [
              { id: 'invoice', label: '发票 / 报销单结构化 → Excel', icon: ReceiptText },
              { id: 'table', label: '通用表格截图还原 → Excel', icon: FileSpreadsheet },
              { id: 'contract', label: '合同关键条款摘要 → 表格', icon: ReceiptText },
              { id: 'ui-code', label: 'UI 设计稿 / 截图 → HTML 前端代码', icon: Code2 },
              { id: 'mermaid', label: '流程图 / 架构图 → Mermaid 源码', icon: GitBranch },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                className={`btn ${task === t.id ? 'btn-primary' : 'btn-secondary'}`}
                style={{ justifyContent: 'flex-start', height: 34, fontSize: 12 }}
                onClick={() => {
                  setTask(t.id);
                  if (t.id === 'ui-code' || t.id === 'mermaid') setInputMode('vision');
                }}
              >
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>

        {(task === 'invoice' || task === 'table' || task === 'contract') && (
          <div>
            <label className="field-label">解析管线（DeepSeek 纯文本模型推荐前者）</label>
            <select className="select" value={inputMode} onChange={(e) => setInputMode(e.target.value as any)}>
              <option value="ocr-text">PaddleOCR 坐标提取 + DeepSeek/LLM 结构化（省钱且支持纯文本模型）</option>
              <option value="vision">多模态视觉模型直读（Gemini / GPT-4o / Qwen-VL）</option>
            </select>
          </div>
        )}

        <button
          className="btn btn-primary"
          style={{ marginTop: 'auto', height: 36 }}
          disabled={loading}
          onClick={handleRun}
        >
          {loading ? <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> : <FileSpreadsheet size={14} strokeWidth={1.75} />}
          <span>{loading ? '正在解析...' : '开始提取'}</span>
        </button>
      </div>

      {/* Right: Interactive Table / Code Result */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflow: 'hidden' }}>
        {status && <div style={{ fontSize: 12, color: '#60a5fa' }}>{status}</div>}
        {error && (
          <div style={{ color: '#f87171', fontSize: 12, background: 'rgba(239,68,68,0.12)', padding: 10, borderRadius: 8 }}>
            {error}
          </div>
        )}

        {tableRows.length > 0 ? (
          <div
            style={{
              flex: 1,
              overflow: 'auto',
              background: 'var(--bg-surface-2)',
              borderRadius: 10,
              border: '1px solid var(--border)',
              padding: 10,
            }}
          >
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr>
                  {tableRows[0].map((cell, ci) => (
                    <th
                      key={ci}
                      style={{
                        textAlign: 'left',
                        padding: '8px 10px',
                        borderBottom: '1.5px solid var(--border-strong)',
                        background: 'var(--bg-surface)',
                        color: '#60a5fa',
                        fontWeight: 700,
                      }}
                    >
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tableRows.slice(1).map((row, ri) => (
                  <tr key={ri}>
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        style={{
                          padding: '7px 10px',
                          borderBottom: '1px solid var(--border)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <textarea
            className="textarea"
            style={{ flex: 1, fontFamily: 'Consolas, "Microsoft YaHei UI", monospace', fontSize: 12.5 }}
            value={rawOutput}
            onChange={(e) => setRawOutput(e.target.value)}
            placeholder="提取出的 Excel 表格、HTML 前端代码或 Mermaid 流程图代码将显示在此处..."
          />
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            className="btn btn-secondary"
            disabled={!rawOutput}
            onClick={async () => {
              await window.kantu.copyTextToClipboard(rawOutput);
              onToast('已复制 Markdown / 源码到剪贴板！');
            }}
          >
            <Copy size={14} /> 复制内容
          </button>
          {tableRows.length > 0 ? (
            <button className="btn btn-success" onClick={handleExportExcelCsv}>
              <Download size={14} /> 导出 Excel (.csv)
            </button>
          ) : (
            <button className="btn btn-success" disabled={!rawOutput} onClick={handleExportCodeFile}>
              <Download size={14} /> {task === 'ui-code' ? '导出并用浏览器预览 HTML' : '导出文件'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
