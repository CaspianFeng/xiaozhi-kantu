import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FolderKanban,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { AppSettings, FileEntry } from '../types';

interface FolderIndexEntry {
  filePath: string;
  fileName: string;
  mtime: number;
  ocrText: string;
  aiSummary: string;
  tags: string[];
}

interface RenamePlanRow {
  filePath: string;
  oldName: string;
  newName: string;
  subfolder: string;
  checked: boolean;
}

interface AiFolderModalProps {
  directory: string;
  files: FileEntry[];
  settings: AppSettings;
  onJumpToFile: (filePath: string) => void;
  onDirectoryChanged: () => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const AiFolderModal: React.FC<AiFolderModalProps> = ({
  directory,
  files,
  settings,
  onJumpToFile,
  onDirectoryChanged,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<'search' | 'organize'>('search');
  const activeProvider =
    settings.aiProviders.find((p) => p.id === settings.activeAiProviderId) || settings.aiProviders[0];

  const [indexMap, setIndexMap] = useState<Record<string, FolderIndexEntry>>({});
  const [indexing, setIndexing] = useState(false);
  const [indexProgress, setIndexProgress] = useState('');
  const [useVisionInIndex, setUseVisionInIndex] = useState(false);

  // Search state
  const [query, setQuery] = useState('');
  const [aiSearching, setAiSearching] = useState(false);
  const [aiMatchedPaths, setAiMatchedPaths] = useState<string[] | null>(null);
  const [aiSearchReason, setAiSearchReason] = useState<string | null>(null);

  // Organize / Rename state
  const [namingRule, setNamingRule] = useState('简洁中文描述（如：类型_核心主题_关键日期或金额），不超过24字');
  const [autoSubfolder, setAutoSubfolder] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [planRows, setPlanRows] = useState<RenamePlanRow[]>([]);
  const [undoRecords, setUndoRecords] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!directory) return;
    window.kantu.loadFolderIndex(directory).then((saved) => {
      if (saved) setIndexMap(saved);
    });
  }, [directory]);

  const indexedCount = useMemo(
    () => files.filter((f) => indexMap[f.path] && indexMap[f.path].mtime === f.mtime).length,
    [files, indexMap]
  );

  const handleBuildIndex = async (forceAll = false): Promise<Record<string, FolderIndexEntry>> => {
    setIndexing(true);
    setError(null);
    const nextMap: Record<string, FolderIndexEntry> = { ...indexMap };
    const rasterFiles = files.filter((f) => !['.pdf', '.ai', '.eps'].includes(f.ext.toLowerCase()));
    const limit = Math.min(rasterFiles.length, 60);

    try {
      for (let i = 0; i < limit; i++) {
        const f = rasterFiles[i];
        if (!forceAll && nextMap[f.path] && nextMap[f.path].mtime === f.mtime) {
          continue;
        }
        setIndexProgress(`正在索引 ${i + 1} / ${limit}：${f.name}`);
        let ocrText = '';
        let aiSummary = '';
        try {
          const ocrRes = await window.kantu.runPaddleOcr({ filePath: f.path });
          ocrText = (ocrRes.text || '').slice(0, 600);
        } catch {
          // ignore
        }

        if (useVisionInIndex && activeProvider?.apiKey) {
          try {
            const loaded = await window.kantu.loadImage(f.path, 0);
            const imgResp = await fetch(loaded.displayUrl);
            const blob = await imgResp.blob();
            const dataUrl = await new Promise<string>((resolve) => {
              const r = new FileReader();
              r.onload = () => resolve(String(r.result || ''));
              r.readAsDataURL(blob);
            });
            const vis = await window.kantu.runAiVision({
              provider: activeProvider,
              imageDataUrl: dataUrl,
              prompt: '用一句话（30字以内）描述这张图片的主题、颜色特征和场景，用于图片搜索索引。',
            });
            aiSummary = (vis.text || '').trim().slice(0, 180);
          } catch {
            // ignore vision failure per file
          }
        }

        nextMap[f.path] = {
          filePath: f.path,
          fileName: f.name,
          mtime: f.mtime,
          ocrText,
          aiSummary,
          tags: [],
        };
      }

      // Also index PDF/AI filenames quickly
      for (const f of files) {
        if (!nextMap[f.path]) {
          nextMap[f.path] = {
            filePath: f.path,
            fileName: f.name,
            mtime: f.mtime,
            ocrText: '',
            aiSummary: '',
            tags: [],
          };
        }
      }

      setIndexMap(nextMap);
      await window.kantu.saveFolderIndex(directory, nextMap);
      onToast(`已完成文件夹索引（共 ${Object.keys(nextMap).length} 个文件）`);
      return nextMap;
    } finally {
      setIndexing(false);
      setIndexProgress('');
    }
  };

  // Instant local keyword search across filename + OCR text + AI summary
  const localMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return files;
    const tokens = q.split(/\s+/).filter(Boolean);
    return files.filter((f) => {
      const idx = indexMap[f.path];
      const hay = `${f.name} ${idx?.ocrText || ''} ${idx?.aiSummary || ''}`.toLowerCase();
      return tokens.every((tk) => hay.includes(tk));
    });
  }, [files, indexMap, query]);

  const displayedSearchFiles = useMemo(() => {
    if (aiMatchedPaths !== null) {
      const byPath = new Map(files.map((f) => [f.path, f]));
      return aiMatchedPaths.map((p) => byPath.get(p)).filter(Boolean) as FileEntry[];
    }
    return localMatches;
  }, [aiMatchedPaths, files, localMatches]);

  const handleAiSemanticSearch = async () => {
    if (!query.trim()) return;
    setError(null);
    setAiSearching(true);
    setAiSearchReason(null);
    try {
      let curMap = indexMap;
      if (indexedCount === 0) {
        curMap = await handleBuildIndex(false);
      }
      const catalog = files.slice(0, 80).map((f, i) => {
        const info = curMap[f.path];
        return {
          id: i,
          name: f.name,
          text: (info?.ocrText || '').slice(0, 160),
          summary: (info?.aiSummary || '').slice(0, 100),
        };
      });

      const res = await window.kantu.runAiTextChat({
        provider: activeProvider,
        jsonMode: true,
        systemPrompt:
          '你是智能图片语义搜索引擎。根据用户的自然语言查询，从文件目录的 name/text/summary 中找出最相关的文件（支持同义词、场景联想、数值推理），按相关度降序返回 JSON：{"matchedIds":[0,3],"reason":"简短说明匹配依据"}。',
        userPrompt: `用户查询：${query}\n\n文件目录索引：\n${JSON.stringify(catalog)}`,
      });
      const jsonMatch = res.text.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : res.text);
      const ids: number[] = Array.isArray(parsed?.matchedIds) ? parsed.matchedIds.map(Number) : [];
      const paths = ids
        .filter((i) => i >= 0 && i < files.length)
        .map((i) => files[i].path);
      setAiMatchedPaths(paths);
      setAiSearchReason(parsed?.reason || `AI 语义匹配到 ${paths.length} 个文件`);
    } catch (err: any) {
      setError(err?.message || 'AI 语义搜索失败（请检查 API Key）');
    } finally {
      setAiSearching(false);
    }
  };

  const handleGenerateRenamePlan = async () => {
    setError(null);
    setPlanning(true);
    try {
      let curMap = indexMap;
      if (indexedCount < Math.min(files.length, 3)) {
        curMap = await handleBuildIndex(false);
      }

      const batch = files.slice(0, 40).map((f, i) => {
        const info = curMap[f.path];
        return {
          id: i,
          oldName: f.name,
          ext: f.ext,
          ocrSnippet: (info?.ocrText || '').slice(0, 180),
          summary: (info?.aiSummary || '').slice(0, 100),
        };
      });

      const res = await window.kantu.runAiTextChat({
        provider: activeProvider,
        jsonMode: true,
        systemPrompt: `你是文件智能整理助手。根据每个文件的原名、OCR 文本和画面摘要，按规则生成清晰规范的新文件名（不含扩展名，不含非法路径字符），并给出简短分类文件夹名（如：发票报销、证件资料、合同文档、设计源文件、工作截图、日常照片）。只返回 JSON：{"items":[{"id":0,"newName":"...","subfolder":"..."}]}。`,
        userPrompt: `命名规则：${namingRule}\n是否需要分类子文件夹：${autoSubfolder ? '是' : '否（subfolder 可留空）'}\n\n待整理文件列表：\n${JSON.stringify(batch)}`,
      });

      const jsonMatch = res.text.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : res.text);
      const suggestions: Array<{ id: number; newName: string; subfolder?: string }> = parsed?.items || [];
      const sMap = new Map<number, { newName: string; subfolder: string }>();
      suggestions.forEach((s) =>
        sMap.set(Number(s.id), { newName: String(s.newName || ''), subfolder: autoSubfolder ? String(s.subfolder || '') : '' })
      );

      setPlanRows(
        files.slice(0, 40).map((f, idx) => {
          const sug = sMap.get(idx);
          const pureOld = f.name.replace(/\.[^/.]+$/, '');
          return {
            filePath: f.path,
            oldName: f.name,
            newName: sug?.newName || pureOld,
            subfolder: sug?.subfolder || '',
            checked: Boolean(sug?.newName && sug.newName !== pureOld),
          };
        })
      );
      onToast('AI 命名方案已生成，请核对后点击「确认执行」');
    } catch (err: any) {
      setError(err?.message || '生成 AI 重命名方案失败（请检查 API Key）');
    } finally {
      setPlanning(false);
    }
  };

  const migrateIndexKeys = async (records: Array<{ oldPath: string; newPath: string }>, reverse = false) => {
    if (!records.length || !directory) return;
    const nextMap = { ...indexMap };
    let changed = false;
    for (const rec of records) {
      const from = reverse ? rec.newPath : rec.oldPath;
      const to = reverse ? rec.oldPath : rec.newPath;
      if (nextMap[from]) {
        const entry = nextMap[from];
        delete nextMap[from];
        nextMap[to] = {
          ...entry,
          filePath: to,
          fileName: to.split(/[\\/]/).pop() || entry.fileName,
        };
        changed = true;
      }
    }
    if (changed) {
      setIndexMap(nextMap);
      await window.kantu.saveFolderIndex(directory, nextMap).catch(() => {});
    }
  };

  const handleApplyOrganize = async () => {
    const ops = planRows
      .filter((r) => r.checked)
      .map((r) => ({ oldPath: r.filePath, newName: r.newName, subfolder: autoSubfolder ? r.subfolder : '' }));
    if (!ops.length) {
      onToast('请至少勾选 1 个文件');
      return;
    }
    const res = await window.kantu.executeBatchOrganize(ops);
    const records = res.undoRecords || [];
    setUndoRecords(records);
    await migrateIndexKeys(records, false);
    onToast(`整理完成：成功处理 ${res.applied} 个文件${res.errors.length ? `，失败 ${res.errors.length} 个` : ''}`);
    onDirectoryChanged();
    setPlanRows([]);
  };

  const handleUndoOrganize = async () => {
    if (!undoRecords.length) return;
    const prevRecords = undoRecords;
    const res = await window.kantu.undoBatchOrganize(prevRecords);
    setUndoRecords([]);
    await migrateIndexKeys(prevRecords, true);
    onToast(`已撤销并还原 ${res.restored} 个文件！`);
    onDirectoryChanged();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 980, height: '85vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FolderKanban size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
            <span>文件夹整理与搜图</span>
            <span className="pill-tag">已索引 {indexedCount} / {files.length}</span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div className="apple-segmented">
              <button
                className={`apple-seg-item ${tab === 'search' ? 'active' : ''}`}
                onClick={() => setTab('search')}
              >
                <Search size={13} strokeWidth={1.75} /> 语义搜图
              </button>
              <button
                className={`apple-seg-item ${tab === 'organize' ? 'active' : ''}`}
                onClick={() => setTab('organize')}
              >
                <Wand2 size={13} strokeWidth={1.75} /> 批量重命名
              </button>
            </div>
            <button className="tb-btn" onClick={onClose}>
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Index Bar */}
        <div
          style={{
            padding: '8px 18px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--bg-surface-2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            fontSize: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ color: 'var(--text-secondary)' }}>目录：{directory || '尚未打开文件夹'}</span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={useVisionInIndex}
                onChange={(e) => setUseVisionInIndex(e.target.checked)}
              />
              <span>索引时同时调用视觉 AI 描述画面（适合风景/无文字照片）</span>
            </label>
          </div>
          <button
            className="btn btn-secondary"
            style={{ height: 28, fontSize: 12 }}
            disabled={indexing || files.length === 0}
            onClick={() => handleBuildIndex(false)}
          >
            {indexing ? <Loader2 size={13} style={{ animation: 'spin 0.9s linear infinite' }} /> : <RefreshCw size={13} />}
            <span>{indexing ? indexProgress || '索引中...' : '更新本地图文索引'}</span>
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12, overflow: 'hidden' }}>
          {error && (
            <div style={{ color: '#f87171', fontSize: 12, background: 'rgba(239,68,68,0.12)', padding: 9, borderRadius: 8 }}>
              {error}
            </div>
          )}

          {tab === 'search' ? (
            <>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setAiMatchedPaths(null);
                    setAiSearchReason(null);
                  }}
                  onKeyDown={(e) => {
                    if (!e.nativeEvent.isComposing && e.key === 'Enter') handleAiSemanticSearch();
                  }}
                  placeholder="输入关键词实时秒搜（如：发票、身份证、合同、85元），或输入自然语言点击右侧「AI 语义搜图」..."
                />
                <button
                  className="btn btn-primary"
                  style={{ flexShrink: 0 }}
                  disabled={aiSearching || !query.trim() || files.length === 0}
                  onClick={handleAiSemanticSearch}
                >
                  {aiSearching ? <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> : <Sparkles size={14} strokeWidth={1.75} />}
                  <span>语义检索</span>
                </button>
              </div>

              {aiSearchReason && (
                <div style={{ fontSize: 12, color: '#4ade80', background: 'rgba(34,197,94,0.12)', padding: '6px 10px', borderRadius: 8 }}>
                  {aiSearchReason}（找到 {displayedSearchFiles.length} 个匹配项）
                </div>
              )}

              <div
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                  gap: 10,
                  alignContent: 'start',
                }}
              >
                {displayedSearchFiles.map((f) => {
                  const info = indexMap[f.path];
                  return (
                    <button
                      key={f.path}
                      onClick={() => {
                        onJumpToFile(f.path);
                        onClose();
                      }}
                      style={{
                        textAlign: 'left',
                        background: 'var(--bg-surface-2)',
                        border: '1px solid var(--border-strong)',
                        borderRadius: 10,
                        padding: 10,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <span style={{ fontWeight: 700, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {f.name}
                        </span>
                        <span className="pill-tag">{f.ext.replace('.', '').toUpperCase()}</span>
                      </div>
                      <div
                        style={{
                          fontSize: 11.5,
                          color: 'var(--text-secondary)',
                          lineHeight: 1.45,
                          maxHeight: 54,
                          overflow: 'hidden',
                        }}
                      >
                        {info?.aiSummary || info?.ocrText || '（尚未建立内容索引，点击右上角更新索引）'}
                      </div>
                    </button>
                  );
                })}
                {displayedSearchFiles.length === 0 && (
                  <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
                    没有匹配的文件
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 260 }}
                  value={namingRule}
                  onChange={(e) => setNamingRule(e.target.value)}
                  placeholder="自定义命名规范..."
                />
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={autoSubfolder}
                    onChange={(e) => setAutoSubfolder(e.target.checked)}
                  />
                  <span>同时按内容自动分类到子文件夹</span>
                </label>
                <button
                  className="btn btn-primary"
                  disabled={planning || indexing || files.length === 0}
                  onClick={handleGenerateRenamePlan}
                >
                  {planning ? <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> : <Sparkles size={14} strokeWidth={1.75} />}
                  <span>生成命名方案</span>
                </button>
              </div>

              {undoRecords.length > 0 && (
                <div
                  style={{
                    background: 'rgba(34,197,94,0.12)',
                    border: '1px solid rgba(34,197,94,0.35)',
                    borderRadius: 8,
                    padding: '8px 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span style={{ color: '#4ade80', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <CheckCircle2 size={15} /> 上次批量整理已生效（{undoRecords.length} 个文件）
                  </span>
                  <button className="btn btn-secondary" style={{ height: 28, fontSize: 12 }} onClick={handleUndoOrganize}>
                    <Undo2 size={13} /> 一键撤销还原
                  </button>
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
                }}
              >
                {planRows.length === 0 ? (
                  <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>
                    点击右上角「AI 生成重命名方案」，AI 会先阅读每张图的文字/内容，给出可视化对比预览表，经你核对勾选后才会修改磁盘文件。
                  </div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr>
                        <th style={{ width: 32, padding: 6 }}>选</th>
                        <th style={{ textAlign: 'left', padding: 6, color: 'var(--text-secondary)' }}>原文件名</th>
                        <th style={{ textAlign: 'left', padding: 6, color: 'var(--accent-text)' }}>建议新文件名（可手动修改）</th>
                        {autoSubfolder && <th style={{ textAlign: 'left', padding: 6, color: 'var(--text-secondary)', width: 140 }}>归类子目录</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {planRows.map((row, idx) => (
                        <tr key={row.filePath} style={{ borderTop: '1px solid var(--border)' }}>
                          <td style={{ textAlign: 'center', padding: 6 }}>
                            <input
                              type="checkbox"
                              checked={row.checked}
                              onChange={(e) =>
                                setPlanRows((prev) => prev.map((p, i) => (i === idx ? { ...p, checked: e.target.checked } : p)))
                              }
                            />
                          </td>
                          <td style={{ padding: 6, maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {row.oldName}
                          </td>
                          <td style={{ padding: 6 }}>
                            <input
                              className="input"
                              style={{ height: 28, fontSize: 12 }}
                              value={row.newName}
                              onChange={(e) =>
                                setPlanRows((prev) => prev.map((p, i) => (i === idx ? { ...p, newName: e.target.value } : p)))
                              }
                            />
                          </td>
                          {autoSubfolder && (
                            <td style={{ padding: 6 }}>
                              <input
                                className="input"
                                style={{ height: 28, fontSize: 12 }}
                                value={row.subfolder}
                                onChange={(e) =>
                                  setPlanRows((prev) => prev.map((p, i) => (i === idx ? { ...p, subfolder: e.target.value } : p)))
                                }
                              />
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {planRows.length > 0 && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                  <button className="btn btn-secondary" onClick={() => setPlanRows([])}>
                    取消方案
                  </button>
                  <button className="btn btn-success" onClick={handleApplyOrganize}>
                    确认执行（已选 {planRows.filter((r) => r.checked).length} 个文件）
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
