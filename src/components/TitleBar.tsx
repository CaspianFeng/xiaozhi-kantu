import React from 'react';
import {
  FolderOpen,
  Grid,
  Image as ImageIcon,
  Minimize2,
  Minus,
  Moon,
  Pin,
  Settings,
  Square,
  Sun,
  X,
} from 'lucide-react';
import { AppSettings, LoadedImageResult } from '../types';
import { formatBytes } from '../utils/formatUtils';
import appLogo from '../assets/logo.png';

interface TitleBarProps {
  currentImage: LoadedImageResult | null;
  activeIndex: number;
  totalFiles: number;
  zoomScale: number;
  naturalSize: { width: number; height: number };
  settings: AppSettings;
  isMaximized: boolean;
  isFullscreen: boolean;
  onOpenFile: () => void;
  onOpenFolder: () => void;
  onToggleAlwaysOnTop: () => void;
  onToggleTheme: () => void;
  onCycleCanvasBg: () => void;
  onOpenSettings: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  currentImage,
  activeIndex,
  totalFiles,
  zoomScale,
  naturalSize,
  settings,
  isMaximized,
  isFullscreen,
  onOpenFile,
  onOpenFolder,
  onToggleAlwaysOnTop,
  onToggleTheme,
  onCycleCanvasBg,
  onOpenSettings,
}) => {
  if (isFullscreen) return null;

  const w = naturalSize.width || currentImage?.metadata.width || 0;
  const h = naturalSize.height || currentImage?.metadata.height || 0;

  const metaParts: string[] = [];
  if (totalFiles > 0) metaParts.push(`${activeIndex + 1} / ${totalFiles}`);
  if (currentImage?.metadata.format) metaParts.push(currentImage.metadata.format);
  if (w > 0 && h > 0) metaParts.push(`${w} × ${h}`);
  if (currentImage?.metadata.fileSize) metaParts.push(formatBytes(currentImage.metadata.fileSize));
  metaParts.push(`${Math.round(zoomScale * 100)}%`);

  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <div className="app-brand">
          <img
            src={appLogo}
            alt="小智看图"
            draggable={false}
            style={{ width: 22, height: 22, objectFit: 'contain', display: 'block' }}
          />
          <span>小智看图</span>
        </div>
        <button className="tb-btn" onClick={onOpenFile} title="打开文件 (Ctrl+O)">
          <ImageIcon size={14} strokeWidth={1.75} />
          <span>打开</span>
        </button>
        <button className="tb-btn" onClick={onOpenFolder} title="打开文件夹">
          <FolderOpen size={14} strokeWidth={1.75} />
          <span>文件夹</span>
        </button>
      </div>

      <div className="titlebar-center">
        {currentImage ? (
          <>
            <div className="titlebar-doc-name" title={currentImage.filePath}>
              {currentImage.metadata.fileName}
            </div>
            <div className="titlebar-doc-meta">{metaParts.join(' · ')}</div>
          </>
        ) : (
          <div className="titlebar-doc-meta" style={{ fontSize: 12 }}>
            小智看图
          </div>
        )}
      </div>

      <div className="titlebar-right">
        <button
          className="tb-btn"
          onClick={onCycleCanvasBg}
          title={`画布背景：${
            settings.canvasBg === 'dark' ? '深色' : settings.canvasBg === 'light' ? '浅色' : '透明棋盘格'
          }`}
        >
          <Grid size={14} strokeWidth={1.75} />
        </button>
        <button
          className="tb-btn"
          onClick={onToggleTheme}
          title={settings.theme === 'dark' ? '切换浅色外观' : '切换深色外观'}
        >
          {settings.theme === 'dark' ? <Sun size={14} strokeWidth={1.75} /> : <Moon size={14} strokeWidth={1.75} />}
        </button>
        <button
          className={`tb-btn ${settings.alwaysOnTop ? 'active' : ''}`}
          onClick={onToggleAlwaysOnTop}
          title={settings.alwaysOnTop ? '取消置顶' : '窗口置顶'}
        >
          <Pin size={14} strokeWidth={1.75} />
        </button>
        <button className="tb-btn" onClick={onOpenSettings} title="偏好设置">
          <Settings size={14} strokeWidth={1.75} />
        </button>

        <div style={{ width: 6 }} />
        <button className="win-ctrl" onClick={() => window.kantu.minimize()} title="最小化">
          <Minus size={14} strokeWidth={1.75} />
        </button>
        <button className="win-ctrl" onClick={() => window.kantu.maximize()} title={isMaximized ? '还原' : '最大化'}>
          {isMaximized ? <Minimize2 size={13} strokeWidth={1.75} /> : <Square size={12} strokeWidth={1.75} />}
        </button>
        <button className="win-ctrl close" onClick={() => window.kantu.close()} title="关闭">
          <X size={15} strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
};
