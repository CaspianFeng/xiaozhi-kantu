import React, { useEffect, useState } from 'react';
import { CheckCircle2, FolderCog, Keyboard, Loader2, Settings, ShieldCheck, Sliders, X } from 'lucide-react';
import { AppSettings, ThumbnailExtensionStatus } from '../types';

interface SettingsModalProps {
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdateSettings,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<'general' | 'explorer' | 'shortcuts'>('explorer');
  const [thumbStatus, setThumbStatus] = useState<ThumbnailExtensionStatus | null>(null);
  const [contextMenuRegistered, setContextMenuRegistered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [menuBusy, setMenuBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const refreshStatus = async () => {
    try {
      const [s, cm] = await Promise.all([window.kantu.getThumbnailStatus(), window.kantu.getContextMenuStatus()]);
      setThumbStatus(s);
      setContextMenuRegistered(cm);
    } catch {
      // ignore status query failure
    }
  };

  useEffect(() => {
    refreshStatus();
  }, []);

  const handleRegisterContextMenu = async () => {
    setMenuBusy(true);
    try {
      const res = await window.kantu.registerContextMenu();
      setContextMenuRegistered(res.registered);
      onToast(res.message);
    } catch (err: any) {
      onToast(`右键菜单注册失败：${err?.message || err}`);
    } finally {
      setMenuBusy(false);
    }
  };

  const handleUnregisterContextMenu = async () => {
    setMenuBusy(true);
    try {
      const res = await window.kantu.unregisterContextMenu();
      setContextMenuRegistered(res.registered);
      onToast(res.message);
    } catch (err: any) {
      onToast(`右键菜单卸载失败：${err?.message || err}`);
    } finally {
      setMenuBusy(false);
    }
  };

  const handleRegister = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await window.kantu.registerThumbnails();
      setThumbStatus(res.status);
      setStatusMsg(res.message);
      onToast('资源管理器缩略图扩展已注册！');
    } catch (err: any) {
      setStatusMsg(`注册失败：${err?.message || err}`);
    } finally {
      setBusy(false);
    }
  };

  const handleUnregister = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await window.kantu.unregisterThumbnails();
      setThumbStatus(res.status);
      setStatusMsg(res.message);
      onToast('已卸载资源管理器缩略图扩展');
    } catch (err: any) {
      setStatusMsg(`卸载失败：${err?.message || err}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Settings size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
            <span>偏好设置</span>
            <span className="pill-tag">v1.1.0</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="apple-segmented">
              <button
                className={`apple-seg-item ${tab === 'explorer' ? 'active' : ''}`}
                onClick={() => setTab('explorer')}
              >
                <FolderCog size={13} strokeWidth={1.75} /> 系统集成
              </button>
              <button
                className={`apple-seg-item ${tab === 'general' ? 'active' : ''}`}
                onClick={() => setTab('general')}
              >
                <Sliders size={13} strokeWidth={1.75} /> 浏览
              </button>
              <button
                className={`apple-seg-item ${tab === 'shortcuts' ? 'active' : ''}`}
                onClick={() => setTab('shortcuts')}
              >
                <Keyboard size={13} strokeWidth={1.75} /> 快捷键
              </button>
            </div>
            <button className="tb-btn" onClick={onClose}>
              <X size={15} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {tab === 'explorer' && (
            <>
              <div
                style={{
                  background: 'var(--bg-surface-2)',
                  borderRadius: 12,
                  padding: 16,
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <ShieldCheck size={18} style={{ color: thumbStatus?.registered ? '#22c55e' : '#f59e0b' }} />
                    <span>Windows 资源管理器原生缩略图扩展 (IThumbnailProvider)</span>
                  </div>
                  <span
                    className="pill-tag"
                    style={{
                      background: thumbStatus?.registered ? 'rgba(34,197,94,0.18)' : 'rgba(245,158,11,0.18)',
                      color: thumbStatus?.registered ? '#4ade80' : '#fbbf24',
                    }}
                  >
                    {thumbStatus?.registered ? '已启用' : '未注册'}
                  </span>
                </div>

                <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  一键关联后，Windows 文件资源管理器将直接为以下 <strong>29 种格式</strong>生成高清缩略图（采用当前用户级 HKCU COM 注册，
                  <strong>绝不改动 Photoshop / Illustrator / Acrobat 等默认打开方式</strong>）：
                </p>

                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.7, background: 'var(--bg-surface)', padding: '8px 10px', borderRadius: 8, border: '0.5px solid var(--border)' }}>
                  <div><strong>设计 / 矢量 / 文档：</strong>PSD · PSB · AI · EPS · PDF · SVG · SVGZ</div>
                  <div><strong>现代网页 / 手机：</strong>WebP · AVIF · HEIC · HEIF · JFIF · JPE · JXL</div>
                  <div><strong>位图 / 印刷 / 图标：</strong>TIF · TIFF · TGA · ICO · CUR · BMP</div>
                  <div><strong>主流相机 RAW：</strong>CR2 · CR3 · NEF · ARW · DNG · ORF · RW2 · RAF · PEF</div>
                </div>

                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  <div>DLL 组件状态：{thumbStatus?.dllBuilt ? `已编译就绪 (${thumbStatus.dllPath})` : '首次启用时将自动编译'}</div>
                  <div>COM CLSID：{thumbStatus?.clsid}</div>
                  {thumbStatus && thumbStatus.registeredExtensions.length > 0 && (
                    <div style={{ marginTop: 4 }}>
                      已关联 ({thumbStatus.registeredExtensions.length} 种)：{thumbStatus.registeredExtensions.join('  ')}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
                  <button className="btn btn-primary" disabled={busy} onClick={handleRegister}>
                    {busy ? <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> : <CheckCircle2 size={14} />}
                    <span>{thumbStatus?.registered ? '一键重新关联 29 种格式缩略图并刷新缓存' : '一键关联全部 29 种格式文件缩略图'}</span>
                  </button>
                  {thumbStatus?.registered && (
                    <button className="btn btn-danger" disabled={busy} onClick={handleUnregister}>
                      卸载缩略图扩展
                    </button>
                  )}
                </div>

                {statusMsg && (
                  <div
                    style={{
                      marginTop: 6,
                      padding: 10,
                      borderRadius: 8,
                      background: 'rgba(59,130,246,0.12)',
                      fontSize: 12,
                      color: 'var(--text-primary)',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {statusMsg}
                  </div>
                )}
              </div>

              {/* Windows Explorer Right-Click Context Menu */}
              <div
                style={{
                  background: 'var(--bg-surface-2)',
                  borderRadius: 12,
                  padding: 16,
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <FolderCog size={18} style={{ color: contextMenuRegistered ? '#22c55e' : 'var(--accent-text)' }} />
                    <span>Windows 资源管理器右键快捷菜单</span>
                  </div>
                  <span
                    className="pill-tag"
                    style={{
                      background: contextMenuRegistered ? 'rgba(34,197,94,0.18)' : 'rgba(245,158,11,0.18)',
                      color: contextMenuRegistered ? '#4ade80' : '#fbbf24',
                    }}
                  >
                    {contextMenuRegistered ? '已启用' : '未启用'}
                  </span>
                </div>
                <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  启用后，在桌面或资源管理器右键任意图片 / PSD / AI / PDF 时，将出现「小智看图」级联菜单，可一键直达
                  <strong> 格式转换压体积、添加防盗水印、提取文字 OCR</strong>（无需管理员权限，随时可卸载）。
                </p>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button className="btn btn-primary" disabled={menuBusy} onClick={handleRegisterContextMenu}>
                    {menuBusy ? <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite' }} /> : <CheckCircle2 size={14} />}
                    <span>{contextMenuRegistered ? '重新注册右键菜单' : '一键启用右键快捷菜单'}</span>
                  </button>
                  {contextMenuRegistered && (
                    <button className="btn btn-danger" disabled={menuBusy} onClick={handleUnregisterContextMenu}>
                      卸载右键菜单
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'general' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label className="field-label">鼠标滚轮默认行为</label>
                <select
                  className="select"
                  value={settings.wheelMode}
                  onChange={(e) => onUpdateSettings({ wheelMode: e.target.value as any })}
                >
                  <option value="zoom">以鼠标指针为中心缩放图片（2345 推荐默认）</option>
                  <option value="switch">切换上一张 / 下一张图片（按住 Ctrl 滚动缩放）</option>
                </select>
              </div>

              <div>
                <label className="field-label">默认画布背景</label>
                <select
                  className="select"
                  value={settings.canvasBg}
                  onChange={(e) => onUpdateSettings({ canvasBg: e.target.value as any })}
                >
                  <option value="dark">深邃暗黑（护眼）</option>
                  <option value="light">明亮纯白</option>
                  <option value="checker">透明棋盘格（适合查看 PNG / SVG / PSD 透明背景）</option>
                </select>
              </div>

              <div>
                <label className="field-label">幻灯片播放间隔：{(settings.slideshowInterval / 1000).toFixed(1)} 秒</label>
                <input
                  type="range"
                  min={1000}
                  max={10000}
                  step={500}
                  value={settings.slideshowInterval}
                  onChange={(e) => onUpdateSettings({ slideshowInterval: Number(e.target.value) })}
                  style={{ width: '100%' }}
                />
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={settings.confirmDelete}
                  onChange={(e) => onUpdateSettings({ confirmDelete: e.target.checked })}
                />
                <span>删除图片移至回收站前弹出确认提示</span>
              </label>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {[
                ['← / →', '切换上一张 / 下一张图片'],
                ['PageUp / PageDown', '多页 PDF/TIFF 翻页（单页时切图）'],
                ['鼠标滚轮 / + / -', '以指针为中心平滑放大 / 缩小'],
                ['双击图片 / 数字 1', '1:1 原始大小 ↔ 适应窗口'],
                ['R / L', '向右 / 向左旋转 90°'],
                ['H / V', '水平翻转 / 垂直翻转'],
                ['Space', '开始 / 暂停幻灯片播放'],
                ['Ctrl + E', '进入矢量标注编辑'],
                ['W', '添加文字 / Logo 水印'],
                ['T', '一键原位图片翻译'],
                ['P', '开启 / 退出像素放大镜取色器'],
                ['Ctrl + T', '提取文字 (OCR / PDF 原生直取)'],
                ['Ctrl + C', '复制当前图片到剪贴板'],
                ['Ctrl + O', '打开本地图片 / 设计文件'],
                ['I', '展开 / 收起图片属性与 PSD 图层'],
                ['F11 / Enter', '切换全屏浏览'],
                ['F2', '重命名当前图片'],
                ['Delete', '将当前文件移至回收站'],
                ['Esc', '退出全屏 / 关闭编辑或弹窗'],
              ].map(([key, desc]) => (
                <div
                  key={key}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '7px 10px',
                    background: 'var(--bg-surface-2)',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                >
                  <code style={{ color: 'var(--accent-text)', fontWeight: 700 }}>{key}</code>
                  <span style={{ color: 'var(--text-secondary)' }}>{desc}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
