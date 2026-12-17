import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Droplets,
  Edit3,
  FileCheck2,
  FileOutput,
  FileText,
  FlipHorizontal,
  FlipVertical,
  FolderKanban,
  FolderSearch,
  Image as ImageIcon,
  Info,
  Languages,
  LayoutGrid,
  Maximize,
  Minimize,
  MoreHorizontal,
  PanelBottom,
  Pause,
  Pipette,
  Play,
  Printer,
  RotateCcw,
  RotateCw,
  ScanText,
  Scissors,
  ShieldAlert,
  Sparkles,
  Trash2,
  Type,
  Wallpaper,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface BottomToolbarProps {
  hasImage: boolean;
  canNav: boolean;
  zoomScale: number;
  isSlideshow: boolean;
  showFilmstrip: boolean;
  showInfo: boolean;
  isFullscreen: boolean;
  colorPickerActive: boolean;
  onPrev: () => void;
  onNext: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onActualSize: () => void;
  onSetScale: (scale: number) => void;
  onRotateLeft: () => void;
  onRotateRight: () => void;
  onFlipH: () => void;
  onFlipV: () => void;
  onToggleSlideshow: () => void;
  onOpenEditor: () => void;
  onOpenWatermark: () => void;
  onOpenConvert: () => void;
  onOpenOcr: () => void;
  onOpenAi: (initialTab?: 'edit' | 'privacy' | 'translate' | 'structured' | 'vision' | 'config') => void;
  onOpenAiFolder: () => void;
  onToggleColorPicker: () => void;
  onOpenDocEnhance: () => void;
  onOpenMatting: () => void;
  onOpenCompare: () => void;
  onOpenCollage: () => void;
  onOpenPdfTools: () => void;
  onQuickRegisterThumbnails: () => void;
  onToggleFilmstrip: () => void;
  onToggleInfo: () => void;
  onCopyImage: () => void;
  onRevealInExplorer: () => void;
  onRename: () => void;
  onPrint: () => void;
  onSetWallpaper: () => void;
  onDelete: () => void;
  onToggleFullscreen: () => void;
}

export const BottomToolbar: React.FC<BottomToolbarProps> = ({
  hasImage,
  canNav,
  zoomScale,
  isSlideshow,
  showFilmstrip,
  showInfo,
  isFullscreen,
  colorPickerActive,
  onPrev,
  onNext,
  onZoomIn,
  onZoomOut,
  onFit,
  onActualSize,
  onSetScale,
  onRotateLeft,
  onRotateRight,
  onFlipH,
  onFlipV,
  onToggleSlideshow,
  onOpenEditor,
  onOpenWatermark,
  onOpenConvert,
  onOpenOcr,
  onOpenAi,
  onOpenAiFolder,
  onToggleColorPicker,
  onOpenDocEnhance,
  onOpenMatting,
  onOpenCompare,
  onOpenCollage,
  onOpenPdfTools,
  onQuickRegisterThumbnails,
  onToggleFilmstrip,
  onToggleInfo,
  onCopyImage,
  onRevealInExplorer,
  onRename,
  onPrint,
  onSetWallpaper,
  onDelete,
  onToggleFullscreen,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [openMenu, setOpenMenu] = useState<'zoom' | 'toolbox' | 'more' | null>(null);

  // Close popover cleanly on outside click or Escape key
  useEffect(() => {
    if (!openMenu) return;
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [openMenu]);

  const toggleMenu = (m: 'zoom' | 'toolbox' | 'more') => {
    setOpenMenu((prev) => (prev === m ? null : m));
  };

  return (
    <div
      ref={wrapRef}
      className="bottom-toolbar-wrap"
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="bottom-toolbar">
        {/* Prev / Next */}
        <button className="tool-btn" disabled={!canNav} onClick={onPrev} title="上一张 (←)">
          <ChevronLeft size={16} strokeWidth={1.75} />
        </button>
        <button className="tool-btn" disabled={!canNav} onClick={onNext} title="下一张 (→)">
          <ChevronRight size={16} strokeWidth={1.75} />
        </button>

        <div className="tool-sep" />

        {/* Zoom Controls */}
        <button className="tool-btn" disabled={!hasImage} onClick={onZoomOut} title="缩小 (-)">
          <ZoomOut size={15} strokeWidth={1.75} />
        </button>
        <div style={{ position: 'relative' }}>
          <button
            className={`tool-btn ${openMenu === 'zoom' ? 'active' : ''}`}
            disabled={!hasImage}
            onClick={() => toggleMenu('zoom')}
            style={{ minWidth: 46, fontVariantNumeric: 'tabular-nums' }}
            title="缩放比例"
          >
            {Math.round(zoomScale * 100)}%
          </button>
          {openMenu === 'zoom' && (
            <div className="apple-menu" style={{ left: '50%', transform: 'translateX(-50%)', minWidth: 124 }}>
              {[
                { label: '适应窗口 (0)', action: onFit },
                { label: '实际大小 1:1 (1)', action: onActualSize },
                { label: '50%', action: () => onSetScale(0.5) },
                { label: '100%', action: () => onSetScale(1) },
                { label: '200%', action: () => onSetScale(2) },
                { label: '400%', action: () => onSetScale(4) },
              ].map((item) => (
                <button
                  key={item.label}
                  className="apple-menu-item"
                  onClick={() => {
                    item.action();
                    setOpenMenu(null);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <button className="tool-btn" disabled={!hasImage} onClick={onZoomIn} title="放大 (+)">
          <ZoomIn size={15} strokeWidth={1.75} />
        </button>

        <div className="tool-sep" />

        {/* Rotate & Slideshow */}
        <button className="tool-btn" disabled={!hasImage} onClick={onRotateLeft} title="向左旋转 (L)">
          <RotateCcw size={15} strokeWidth={1.75} />
        </button>
        <button className="tool-btn" disabled={!hasImage} onClick={onRotateRight} title="向右旋转 (R)">
          <RotateCw size={15} strokeWidth={1.75} />
        </button>
        <button
          className={`tool-btn ${isSlideshow ? 'active' : ''}`}
          disabled={!canNav}
          onClick={onToggleSlideshow}
          title={isSlideshow ? '暂停幻灯片 (Space)' : '幻灯片播放 (Space)'}
        >
          {isSlideshow ? <Pause size={15} strokeWidth={1.75} /> : <Play size={15} strokeWidth={1.75} />}
        </button>

        <div className="tool-sep" />

        {/* Primary Editing & Workflow Actions (包括外部直达的「翻译」) */}
        <button className="tool-btn" disabled={!hasImage} onClick={onOpenEditor} title="标注编辑 (Ctrl+E)">
          <Edit3 size={14} strokeWidth={1.75} />
          <span>标注</span>
        </button>
        <button className="tool-btn" disabled={!hasImage} onClick={onOpenWatermark} title="添加水印 (W)">
          <Droplets size={14} strokeWidth={1.75} />
          <span>水印</span>
        </button>
        <button className="tool-btn" disabled={!hasImage} onClick={onOpenConvert} title="格式转换与压缩">
          <FileOutput size={14} strokeWidth={1.75} />
          <span>转换</span>
        </button>
        <button className="tool-btn" disabled={!hasImage} onClick={onOpenOcr} title="提取文字 (Ctrl+T)">
          <ScanText size={14} strokeWidth={1.75} />
          <span>文字</span>
        </button>
        <button
          className="tool-btn"
          disabled={!hasImage}
          onClick={() => onOpenAi('translate')}
          title="一键原位图片翻译 (T)"
        >
          <Languages size={14} strokeWidth={1.75} />
          <span>翻译</span>
        </button>
        <button className="tool-btn" disabled={!hasImage} onClick={() => onOpenAi('edit')} title="AI 助手">
          <Sparkles size={14} strokeWidth={1.75} />
          <span>AI</span>
        </button>

        {/* Toolbox Popover */}
        <div style={{ position: 'relative' }}>
          <button
            className={`tool-btn ${openMenu === 'toolbox' || colorPickerActive ? 'active' : ''}`}
            onClick={() => toggleMenu('toolbox')}
            title="更多工具"
          >
            <Wrench size={14} strokeWidth={1.75} />
            <span>工具</span>
          </button>
          {openMenu === 'toolbox' && (
            <div className="apple-menu" style={{ left: '50%', transform: 'translateX(-50%)', minWidth: 204 }}>
              <button
                className="apple-menu-item"
                disabled={!hasImage}
                onClick={() => {
                  setOpenMenu(null);
                  onToggleColorPicker();
                }}
              >
                <Pipette size={14} strokeWidth={1.75} />
                <span>吸管取色器 (P)</span>
              </button>
              <button
                className="apple-menu-item"
                disabled={!hasImage}
                onClick={() => {
                  setOpenMenu(null);
                  onOpenDocEnhance();
                }}
              >
                <FileCheck2 size={14} strokeWidth={1.75} />
                <span>文档漂白与调色</span>
              </button>
              <button
                className="apple-menu-item"
                disabled={!hasImage}
                onClick={() => {
                  setOpenMenu(null);
                  onOpenMatting();
                }}
              >
                <Scissors size={14} strokeWidth={1.75} />
                <span>抠图 · 换底 · 印章签名</span>
              </button>
              <button
                className="apple-menu-item"
                disabled={!hasImage}
                onClick={() => {
                  setOpenMenu(null);
                  onOpenCompare();
                }}
              >
                <Columns2 size={14} strokeWidth={1.75} />
                <span>双图对比</span>
              </button>
              <button
                className="apple-menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenCollage();
                }}
              >
                <LayoutGrid size={14} strokeWidth={1.75} />
                <span>拼长图与网格</span>
              </button>
              <button
                className="apple-menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenPdfTools();
                }}
              >
                <FileText size={14} strokeWidth={1.75} />
                <span>PDF 合并与导出</span>
              </button>
              <div className="apple-menu-sep" />
              <button
                className="apple-menu-item"
                disabled={!hasImage}
                onClick={() => {
                  setOpenMenu(null);
                  onOpenAi('privacy');
                }}
              >
                <ShieldAlert size={14} strokeWidth={1.75} />
                <span>隐私自动打码</span>
              </button>
              <button
                className="apple-menu-item"
                disabled={!hasImage}
                onClick={() => {
                  setOpenMenu(null);
                  onOpenAi('structured');
                }}
              >
                <FileOutput size={14} strokeWidth={1.75} />
                <span>发票 / 表格转 Excel</span>
              </button>
              <button
                className="apple-menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  onOpenAiFolder();
                }}
              >
                <FolderKanban size={14} strokeWidth={1.75} />
                <span>语义搜图与批量整理</span>
              </button>
              <div className="apple-menu-sep" />
              <button
                className="apple-menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  onQuickRegisterThumbnails();
                }}
              >
                <ImageIcon size={14} strokeWidth={1.75} />
                <span>一键关联文件缩略图 (29格式)</span>
              </button>
            </div>
          )}
        </div>

        <div className="tool-sep" />

        {/* View & File Utilities */}
        <button
          className={`tool-btn ${showFilmstrip ? 'active' : ''}`}
          onClick={onToggleFilmstrip}
          title="缩略图栏"
        >
          <PanelBottom size={15} strokeWidth={1.75} />
        </button>
        <button
          className={`tool-btn ${showInfo ? 'active' : ''}`}
          disabled={!hasImage}
          onClick={onToggleInfo}
          title="检查器 (I)"
        >
          <Info size={15} strokeWidth={1.75} />
        </button>
        <button className="tool-btn" disabled={!hasImage} onClick={onCopyImage} title="拷贝图片 (Ctrl+C)">
          <Copy size={14} strokeWidth={1.75} />
        </button>
        <button className="tool-btn danger" disabled={!hasImage} onClick={onDelete} title="移到回收站 (Delete)">
          <Trash2 size={14} strokeWidth={1.75} />
        </button>
        <button className="tool-btn" onClick={onToggleFullscreen} title="全屏 (F11)">
          {isFullscreen ? <Minimize size={15} strokeWidth={1.75} /> : <Maximize size={15} strokeWidth={1.75} />}
        </button>

        {/* More Menu */}
        <div style={{ position: 'relative' }}>
          <button
            className={`tool-btn ${openMenu === 'more' ? 'active' : ''}`}
            disabled={!hasImage}
            onClick={() => toggleMenu('more')}
            title="更多"
          >
            <MoreHorizontal size={15} strokeWidth={1.75} />
          </button>
          {openMenu === 'more' && (
            <div className="apple-menu" style={{ right: 0, minWidth: 174 }}>
              <button
                className="apple-menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  onFlipH();
                }}
              >
                <FlipHorizontal size={14} strokeWidth={1.75} />
                <span>水平翻转 (H)</span>
              </button>
              <button
                className="apple-menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  onFlipV();
                }}
              >
                <FlipVertical size={14} strokeWidth={1.75} />
                <span>垂直翻转 (V)</span>
              </button>
              <div className="apple-menu-sep" />
              <button
                className="apple-menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  onRevealInExplorer();
                }}
              >
                <FolderSearch size={14} strokeWidth={1.75} />
                <span>在资源管理器中显示</span>
              </button>
              <button
                className="apple-menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  onRename();
                }}
              >
                <Type size={14} strokeWidth={1.75} />
                <span>重命名 (F2)</span>
              </button>
              <button
                className="apple-menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  onSetWallpaper();
                }}
              >
                <Wallpaper size={14} strokeWidth={1.75} />
                <span>设为桌面墙纸</span>
              </button>
              <button
                className="apple-menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  onPrint();
                }}
              >
                <Printer size={14} strokeWidth={1.75} />
                <span>打印</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
