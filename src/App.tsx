import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppSettings, FileEntry, LoadedImageResult, PsdLayerInfo, TransformState } from './types';
import { TitleBar } from './components/TitleBar';
import { ImageCanvas, ImageCanvasHandle } from './components/ImageCanvas';
import { BottomToolbar } from './components/BottomToolbar';
import { Filmstrip } from './components/Filmstrip';
import { InfoSidebar } from './components/InfoSidebar';
import { WeChatEditor } from './components/WeChatEditor';
import { ConvertModal } from './components/ConvertModal';
import { OcrModal } from './components/OcrModal';
import { AiStudioModal, AiStudioTab } from './components/AiStudioModal';
import { AiFolderModal } from './components/AiFolderModal';
import { WatermarkModal } from './components/WatermarkModal';
import { PdfToolsModal } from './components/PdfToolsModal';
import { CollageModal } from './components/CollageModal';
import { CompareModal } from './components/CompareModal';
import { EnhanceMattingModal } from './components/EnhanceMattingModal';
import { SettingsModal } from './components/SettingsModal';

const FALLBACK_SETTINGS: AppSettings = {
  theme: 'dark',
  canvasBg: 'dark',
  wheelMode: 'zoom',
  zoomStep: 1.15,
  showFilmstrip: true,
  slideshowInterval: 3000,
  confirmDelete: true,
  sortBy: 'name',
  sortOrder: 'asc',
  alwaysOnTop: false,
  ocrLanguage: 'zh-Hans-CN',
  activeAiProviderId: 'openai',
  aiProviders: [],
};

export default function App() {
  const canvasRef = useRef<ImageCanvasHandle>(null);

  const [settings, setSettings] = useState<AppSettings>(FALLBACK_SETTINGS);
  const [currentDir, setCurrentDir] = useState('');
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [currentImage, setCurrentImage] = useState<LoadedImageResult | null>(null);
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(1);

  // Live PSD layer toggle state
  const [hiddenPsdLayerIds, setHiddenPsdLayerIds] = useState<number[]>([]);
  const [psdOverrideUrl, setPsdOverrideUrl] = useState<string | null>(null);
  const [psdCompositing, setPsdCompositing] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [transform, setTransform] = useState<TransformState>({
    scale: 1,
    x: 0,
    y: 0,
    rotation: 0,
    flipH: false,
    flipV: false,
  });

  const [isMaximized, setIsMaximized] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSlideshow, setIsSlideshow] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [colorPickerActive, setColorPickerActive] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragCounterRef = useRef(0);
  const openPathRef = useRef<any>(null);
  const loadSeqRef = useRef(0);
  const psdRenderSeqRef = useRef(0);
  const activeFilePathRef = useRef('');
  const activeIndexRef = useRef(0);
  activeIndexRef.current = activeIndex;
  activeFilePathRef.current = currentImage?.filePath || '';

  // Modals & Overlays
  const [editorDataUrl, setEditorDataUrl] = useState<string | null>(null);
  const [watermarkDataUrl, setWatermarkDataUrl] = useState<string | null>(null);
  const [showConvert, setShowConvert] = useState(false);
  const [ocrDataUrl, setOcrDataUrl] = useState<string | null>(null);
  const [aiModalState, setAiModalState] = useState<{ dataUrl: string; tab: AiStudioTab } | null>(null);
  const [showAiFolder, setShowAiFolder] = useState(false);
  const [showPdfTools, setShowPdfTools] = useState(false);
  const [showCollage, setShowCollage] = useState(false);
  const [compareDataUrl, setCompareDataUrl] = useState<string | null>(null);
  const [enhanceState, setEnhanceState] = useState<{ dataUrl: string; tab: 'doc' | 'matting' } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ path: string; name: string } | null>(null);
  const [queuedAction, setQueuedAction] = useState<string | null>(null);

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const updateSettings = useCallback(async (partial: Partial<AppSettings>) => {
    const next = await window.kantu.saveSettings(partial);
    setSettings(next);
  }, []);

  // Load current file by index & page (with monotonic sequence guard against rapid-nav races)
  const loadFileAt = useCallback(async (list: FileEntry[], index: number, page = 0) => {
    const seq = ++loadSeqRef.current;
    if (!list.length || index < 0 || index >= list.length) {
      setCurrentImage(null);
      setLoading(false);
      return;
    }
    const target = list[index];
    setLoading(true);
    setError(null);
    setPageIndex(page);
    setPsdOverrideUrl(null);
    setHiddenPsdLayerIds([]);
    setColorPickerActive(false);
    try {
      const loaded = await window.kantu.loadImage(target.path, page);
      if (seq !== loadSeqRef.current) return;
      setCurrentImage(loaded);
      setPageCount(loaded.pageCount || 1);
      setNaturalSize({ width: loaded.metadata.width || 0, height: loaded.metadata.height || 0 });
      if (loaded.metadata.psdLayers?.length) {
        setHiddenPsdLayerIds(loaded.metadata.psdLayers.filter((l) => l.isHidden).map((l) => l.id));
        setShowInfo(true);
      }
      if (index + 1 < list.length) {
        window.kantu.getThumbnail(list[index + 1].path, 150).catch(() => {});
      }
      if (index - 1 >= 0) {
        window.kantu.getThumbnail(list[index - 1].path, 150).catch(() => {});
      }
    } catch (err: any) {
      if (seq !== loadSeqRef.current) return;
      setCurrentImage(null);
      setError(err?.message || '无法加载此图片文件');
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const openPath = useCallback(
    async (
      targetPath: string,
      customSortBy?: AppSettings['sortBy'],
      customSortOrder?: AppSettings['sortOrder'],
      action?: string | null
    ) => {
      try {
        const res = await window.kantu.listDirectory(
          targetPath,
          customSortBy || settings.sortBy,
          customSortOrder || settings.sortOrder
        );
        setCurrentDir(res.directory);
        setFiles(res.files);
        setActiveIndex(res.activeIndex);
        if (res.files.length > 0) {
          await loadFileAt(res.files, res.activeIndex, 0);
          if (action) setQueuedAction(action);
        } else {
          setCurrentImage(null);
          showToast('该文件夹内没有找到受支持的图片或设计源文件');
        }
      } catch (err: any) {
        showToast(err?.message || '打开路径失败');
      }
    },
    [settings.sortBy, settings.sortOrder, loadFileAt, showToast]
  );

  openPathRef.current = openPath;

  // Execute queued Windows right-click context menu action once image is ready
  useEffect(() => {
    if (!queuedAction || !currentImage || loading) return;
    const act = queuedAction;
    setQueuedAction(null);
    const timer = window.setTimeout(() => {
      if (act === 'convert') setShowConvert(true);
      else if (act === 'watermark') handleOpenWatermark();
      else if (act === 'ocr') handleOpenOcr();
    }, 320);
    return () => window.clearTimeout(timer);
  }, [queuedAction, currentImage, loading]);

  // Initialize settings, window listeners, CLI open path
  useEffect(() => {
    window.kantu.getSettings().then((s) => setSettings(s));
    window.kantu.isMaximized().then(setIsMaximized);
    const offMax = window.kantu.onMaximizedChanged(setIsMaximized);
    const offFs = window.kantu.onFullscreenChanged(setIsFullscreen);
    const offOpen = window.kantu.onOpenPath((payload) => {
      if (typeof payload === 'string') openPathRef.current?.(payload);
      else if (payload?.filePath) openPathRef.current?.(payload.filePath, undefined, undefined, payload.action);
    });

    window.kantu.getInitialPath().then((init) => {
      if (init?.filePath) openPathRef.current?.(init.filePath, undefined, undefined, init.action);
    });

    return () => {
      offMax();
      offFs();
      offOpen();
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  // Live PSD Layer Toggle, Solo & Single Layer Export
  const applyHiddenPsdLayers = async (targetPath: string, nextHidden: number[]) => {
    const seq = ++psdRenderSeqRef.current;
    setHiddenPsdLayerIds(nextHidden);
    setPsdCompositing(true);
    try {
      const res = await window.kantu.renderPsdLayers(targetPath, nextHidden);
      if (seq !== psdRenderSeqRef.current || activeFilePathRef.current !== targetPath) return;
      setPsdOverrideUrl(res.displayUrl);
    } catch (err: any) {
      if (seq === psdRenderSeqRef.current && activeFilePathRef.current === targetPath) {
        showToast(err?.message || 'PSD 图层重绘失败');
      }
    } finally {
      if (seq === psdRenderSeqRef.current) {
        setPsdCompositing(false);
      }
    }
  };

  const handleTogglePsdLayer = async (layerId: number) => {
    if (!currentImage) return;
    const nextHidden = hiddenPsdLayerIds.includes(layerId)
      ? hiddenPsdLayerIds.filter((id) => id !== layerId)
      : [...hiddenPsdLayerIds, layerId];
    await applyHiddenPsdLayers(currentImage.filePath, nextHidden);
  };

  const handleSoloPsdLayer = async (layerId: number) => {
    if (!currentImage?.metadata.psdLayers?.length) return;
    const layers = currentImage.metadata.psdLayers;
    const targetIdx = layers.findIndex((l) => l.id === layerId);
    if (targetIdx < 0) return;
    const target = layers[targetIdx];

    // Keep target, its ancestor groups (walking backward with strictly smaller depth), and if target is a group, its descendants
    const keepIds = new Set<number>([layerId]);
    let curDepth = target.depth;
    for (let i = targetIdx - 1; i >= 0 && curDepth > 0; i--) {
      if (layers[i].depth < curDepth) {
        keepIds.add(layers[i].id);
        curDepth = layers[i].depth;
      }
    }
    if (target.type === 'group') {
      for (let i = targetIdx + 1; i < layers.length; i++) {
        if (layers[i].depth > target.depth) keepIds.add(layers[i].id);
        else break;
      }
    }

    const soloHidden = layers.filter((l) => !keepIds.has(l.id)).map((l) => l.id);
    const alreadySolo =
      soloHidden.length === hiddenPsdLayerIds.length &&
      soloHidden.every((id) => hiddenPsdLayerIds.includes(id));

    if (alreadySolo) {
      await applyHiddenPsdLayers(currentImage.filePath, []);
      showToast('已取消独显，显示全部图层');
    } else {
      await applyHiddenPsdLayers(currentImage.filePath, soloHidden);
      showToast(`独显图层「${target.name}」`);
    }
  };

  const handleShowAllPsdLayers = async () => {
    if (!currentImage) return;
    await applyHiddenPsdLayers(currentImage.filePath, []);
    showToast('已显示全部 PSD 图层');
  };

  const handleResetPsdLayers = () => {
    if (!currentImage?.metadata.psdLayers) return;
    psdRenderSeqRef.current++;
    setHiddenPsdLayerIds(currentImage.metadata.psdLayers.filter((l) => l.isHidden).map((l) => l.id));
    setPsdOverrideUrl(null);
    setPsdCompositing(false);
    showToast('已恢复 PSD 原始图层状态');
  };

  const handleExportPsdLayer = async (layer: PsdLayerInfo) => {
    if (!currentImage) return;
    const safeName = layer.name.replace(/[\\/:*?"<>|]/g, '_') || `layer_${layer.id}`;
    const outPath = await window.kantu.saveFileDialog(`${safeName}.png`, [{ name: '透明 PNG 图片', extensions: ['png'] }]);
    if (!outPath) return;
    try {
      const res = await window.kantu.exportPsdLayer(currentImage.filePath, layer.id, outPath);
      showToast(`已导出图层「${layer.name}」(${res.width}×${res.height} PNG)`);
    } catch (err: any) {
      showToast(err?.message || '导出图层失败');
    }
  };

  // Navigation
  const handleSelectIndex = useCallback(
    (idx: number) => {
      if (!files.length) return;
      const wrapped = ((idx % files.length) + files.length) % files.length;
      setActiveIndex(wrapped);
      loadFileAt(files, wrapped, 0);
    },
    [files, loadFileAt]
  );

  const handlePrev = useCallback(() => handleSelectIndex(activeIndex - 1), [activeIndex, handleSelectIndex]);
  const handleNext = useCallback(() => handleSelectIndex(activeIndex + 1), [activeIndex, handleSelectIndex]);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      if (!currentImage) return;
      const clamped = Math.max(0, Math.min(pageCount - 1, nextPage));
      if (currentImage.kind === 'pdf') {
        setPageIndex(clamped);
      } else {
        loadFileAt(files, activeIndex, clamped);
      }
    },
    [currentImage, pageCount, files, activeIndex, loadFileAt]
  );

  // Slideshow loop (waits for each image decode to finish before scheduling next tick)
  useEffect(() => {
    if (!isSlideshow || files.length <= 1) return;
    let cancelled = false;
    let timer: number | null = null;
    const intervalMs = Math.max(800, settings.slideshowInterval || 3000);

    const scheduleNext = () => {
      timer = window.setTimeout(async () => {
        if (cancelled) return;
        const next = (activeIndexRef.current + 1) % files.length;
        setActiveIndex(next);
        await loadFileAt(files, next, 0);
        if (!cancelled) scheduleNext();
      }, intervalMs);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [isSlideshow, files, settings.slideshowInterval, loadFileAt]);

  // Actions
  const handleOpenFile = async () => {
    const p = await window.kantu.openFileDialog();
    if (p) openPath(p);
  };

  const handleOpenFolder = async () => {
    const p = await window.kantu.openFolderDialog();
    if (p) openPath(p);
  };

  const handleCopyImage = async () => {
    try {
      const dataUrl = await canvasRef.current?.captureDataUrl(true);
      if (dataUrl) {
        await window.kantu.copyImageToClipboard(dataUrl);
        showToast('已复制当前图片到剪贴板');
      }
    } catch (err: any) {
      showToast(err?.message || '复制失败');
    }
  };

  const handleOpenEditor = async () => {
    try {
      const dataUrl = await canvasRef.current?.captureDataUrl(true);
      if (dataUrl) setEditorDataUrl(dataUrl);
    } catch (err: any) {
      showToast(err?.message || '无法进入编辑模式');
    }
  };

  const handleOpenWatermark = async () => {
    try {
      const dataUrl = await canvasRef.current?.captureDataUrl(true);
      if (dataUrl) setWatermarkDataUrl(dataUrl);
    } catch (err: any) {
      showToast(err?.message || '无法进入加水印模式');
    }
  };

  const handleOpenOcr = async () => {
    try {
      const dataUrl = await canvasRef.current?.captureDataUrl(true);
      if (dataUrl) setOcrDataUrl(dataUrl);
    } catch (err: any) {
      showToast(err?.message || '无法截取图片进行 OCR');
    }
  };

  const handleOpenAi = async (tab: AiStudioTab = 'edit') => {
    try {
      const dataUrl = await canvasRef.current?.captureDataUrl(true);
      if (dataUrl) setAiModalState({ dataUrl, tab });
    } catch (err: any) {
      showToast(err?.message || '无法截取图片发送给 AI');
    }
  };

  const handleOpenCompare = async () => {
    try {
      const dataUrl = await canvasRef.current?.captureDataUrl(true);
      if (dataUrl) setCompareDataUrl(dataUrl);
    } catch (err: any) {
      showToast(err?.message || '无法进入双图对比');
    }
  };

  const handleOpenEnhance = async (tab: 'doc' | 'matting') => {
    try {
      const dataUrl = await canvasRef.current?.captureDataUrl(true);
      if (dataUrl) setEnhanceState({ dataUrl, tab });
    } catch (err: any) {
      showToast(err?.message || '无法打开图像处理工具');
    }
  };

  const handleDelete = async () => {
    if (!currentImage) return;
    if (settings.confirmDelete) {
      const ok = window.confirm(`确定将 "${currentImage.metadata.fileName}" 移至回收站吗？`);
      if (!ok) return;
    }
    try {
      await window.kantu.trashFile(currentImage.filePath);
      const nextFiles = files.filter((_, i) => i !== activeIndex);
      setFiles(nextFiles);
      if (nextFiles.length === 0) {
        setCurrentImage(null);
        setActiveIndex(0);
      } else {
        const nextIdx = Math.min(activeIndex, nextFiles.length - 1);
        setActiveIndex(nextIdx);
        loadFileAt(nextFiles, nextIdx, 0);
      }
      showToast('已移至回收站');
    } catch (err: any) {
      showToast(err?.message || '删除失败');
    }
  };

  const handleConfirmRename = async () => {
    if (!renameTarget || !renameTarget.name.trim()) return;
    try {
      const newPath = await window.kantu.renameFile(renameTarget.path, renameTarget.name.trim());
      setRenameTarget(null);
      showToast('重命名成功');
      await openPath(newPath);
    } catch (err: any) {
      showToast(err?.message || '重命名失败');
    }
  };

  const handleSetWallpaper = async () => {
    if (!currentImage) return;
    try {
      if (/\.(jpe?g|png|bmp)$/i.test(currentImage.filePath)) {
        await window.kantu.setWallpaper(currentImage.filePath);
        showToast('已设为桌面壁纸！');
      } else {
        showToast('请先通过「转换/尺寸」导出为 JPG/PNG 再设为壁纸');
      }
    } catch {
      showToast('设置壁纸失败');
    }
  };

  const handleChangeSort = async (sortBy: AppSettings['sortBy']) => {
    const sortOrder = settings.sortBy === sortBy && settings.sortOrder === 'asc' ? 'desc' : 'asc';
    await updateSettings({ sortBy, sortOrder });
    if (currentImage) openPath(currentImage.filePath, sortBy, sortOrder);
  };

  // Global 2345-style Keyboard Shortcuts
  const anyModalOpen = Boolean(
    editorDataUrl ||
      watermarkDataUrl ||
      showConvert ||
      ocrDataUrl ||
      aiModalState ||
      showAiFolder ||
      showPdfTools ||
      showCollage ||
      compareDataUrl ||
      enhanceState ||
      showSettings ||
      renameTarget
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const key = e.key;
      const lower = key.toLowerCase();

      // Global Escape closes any active modal cleanly (WeChatEditor handles its own Escape)
      if (key === 'Escape' && anyModalOpen) {
        if (editorDataUrl) return;
        e.preventDefault();
        if (renameTarget) setRenameTarget(null);
        else if (showSettings) setShowSettings(false);
        else if (showConvert) setShowConvert(false);
        else if (ocrDataUrl) setOcrDataUrl(null);
        else if (aiModalState) setAiModalState(null);
        else if (showAiFolder) setShowAiFolder(false);
        else if (watermarkDataUrl) setWatermarkDataUrl(null);
        else if (showPdfTools) setShowPdfTools(false);
        else if (showCollage) setShowCollage(false);
        else if (compareDataUrl) setCompareDataUrl(null);
        else if (enhanceState) setEnhanceState(null);
        return;
      }

      if (anyModalOpen) return;
      const targetTag = (e.target as HTMLElement)?.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(targetTag)) return;
      // Avoid hijacking Enter/Space when a toolbar button has keyboard focus
      if ((key === ' ' || key === 'Enter') && (targetTag === 'BUTTON' || document.activeElement?.tagName === 'BUTTON')) {
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        if (lower === 'o') {
          e.preventDefault();
          handleOpenFile();
        } else if (lower === 'c' && currentImage) {
          const selectedText = window.getSelection()?.toString()?.trim();
          if (selectedText) {
            e.preventDefault();
            window.kantu.copyTextToClipboard(selectedText);
            showToast(`已复制选中的 PDF 文字 (${selectedText.length} 字)`);
            return;
          }
          e.preventDefault();
          handleCopyImage();
        } else if (lower === 'e' && currentImage) {
          e.preventDefault();
          handleOpenEditor();
        } else if (lower === 't' && currentImage) {
          e.preventDefault();
          handleOpenOcr();
        }
        return;
      }

      if (key === 'PageUp') {
        e.preventDefault();
        if (pageCount > 1) handlePageChange(pageIndex - 1);
        else handlePrev();
      } else if (key === 'PageDown') {
        e.preventDefault();
        if (pageCount > 1) handlePageChange(pageIndex + 1);
        else handleNext();
      } else if (key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (key === '+' || key === '=' || key === 'ArrowUp') {
        e.preventDefault();
        canvasRef.current?.zoomBy(1.18);
      } else if (key === '-' || key === 'ArrowDown') {
        e.preventDefault();
        canvasRef.current?.zoomBy(1 / 1.18);
      } else if (key === '1') {
        e.preventDefault();
        canvasRef.current?.setActualSize();
      } else if (key === '0') {
        e.preventDefault();
        canvasRef.current?.fitToWindow();
      } else if (lower === 'r' && currentImage) {
        setTransform((p) => ({ ...p, rotation: (p.rotation + 90) % 360, x: 0, y: 0 }));
      } else if (lower === 'l' && currentImage) {
        setTransform((p) => ({ ...p, rotation: (p.rotation + 270) % 360, x: 0, y: 0 }));
      } else if (lower === 'h' && currentImage) {
        setTransform((p) => ({ ...p, flipH: !p.flipH }));
      } else if (lower === 'v' && currentImage) {
        setTransform((p) => ({ ...p, flipV: !p.flipV }));
      } else if (key === ' ' && files.length > 1) {
        e.preventDefault();
        setIsSlideshow((s) => !s);
      } else if (key === 'F11' || key === 'Enter') {
        e.preventDefault();
        window.kantu.toggleFullscreen();
      } else if (key === 'Escape') {
        if (colorPickerActive) setColorPickerActive(false);
        else if (isFullscreen) window.kantu.setFullscreen(false);
        else if (isSlideshow) setIsSlideshow(false);
      } else if (key === 'Delete' && currentImage) {
        handleDelete();
      } else if (key === 'F2' && currentImage) {
        setRenameTarget({ path: currentImage.filePath, name: currentImage.metadata.fileName });
      } else if (lower === 'i' && currentImage) {
        setShowInfo((v) => !v);
      } else if (lower === 'w' && currentImage) {
        handleOpenWatermark();
      } else if (lower === 't' && currentImage) {
        handleOpenAi('translate');
      } else if (lower === 'p' && currentImage) {
        setColorPickerActive((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    anyModalOpen,
    editorDataUrl,
    renameTarget,
    showSettings,
    showConvert,
    ocrDataUrl,
    aiModalState,
    showAiFolder,
    watermarkDataUrl,
    showPdfTools,
    showCollage,
    compareDataUrl,
    enhanceState,
    currentImage,
    files.length,
    pageCount,
    pageIndex,
    handlePageChange,
    handlePrev,
    handleNext,
    isFullscreen,
    isSlideshow,
    colorPickerActive,
    settings.confirmDelete,
  ]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const filePath = window.kantu.getPathForFile(file);
    if (filePath) openPath(filePath);
  };

  return (
    <div
      className="app-shell"
      onDragEnter={(e) => {
        e.preventDefault();
        if (e.dataTransfer?.types?.includes('Files')) {
          dragCounterRef.current += 1;
          setIsDraggingFile(true);
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0) setIsDraggingFile(false);
      }}
      onDrop={handleDrop}
    >
      <TitleBar
        currentImage={currentImage}
        activeIndex={activeIndex}
        totalFiles={files.length}
        zoomScale={transform.scale}
        naturalSize={naturalSize}
        settings={settings}
        isMaximized={isMaximized}
        isFullscreen={isFullscreen}
        onOpenFile={handleOpenFile}
        onOpenFolder={handleOpenFolder}
        onToggleAlwaysOnTop={async () => {
          const next = await window.kantu.setAlwaysOnTop(!settings.alwaysOnTop);
          setSettings((s) => ({ ...s, alwaysOnTop: next }));
          showToast(next ? '已开启窗口置顶' : '已取消窗口置顶');
        }}
        onToggleTheme={() => updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
        onCycleCanvasBg={() => {
          const order: AppSettings['canvasBg'][] = ['dark', 'checker', 'light'];
          const next = order[(order.indexOf(settings.canvasBg) + 1) % order.length];
          updateSettings({ canvasBg: next });
        }}
        onOpenSettings={() => setShowSettings(true)}
      />

      <div className="workspace">
        <div style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <ImageCanvas
            ref={canvasRef}
            image={currentImage}
            displayUrlOverride={psdOverrideUrl}
            loading={loading}
            error={error}
            settings={settings}
            transform={transform}
            setTransform={setTransform}
            pageIndex={pageIndex}
            pageCount={pageCount}
            colorPickerActive={colorPickerActive}
            onExitColorPicker={() => setColorPickerActive(false)}
            onPageChange={handlePageChange}
            onPageCountResolved={setPageCount}
            onNaturalSizeResolved={setNaturalSize}
            onPrev={handlePrev}
            onNext={handleNext}
            canNav={files.length > 1}
            onOpenFile={handleOpenFile}
            onOpenFolder={handleOpenFolder}
            onToast={showToast}
            showInfo={showInfo}
            onToggleInfo={() => setShowInfo((v) => !v)}
          />

          <BottomToolbar
            hasImage={Boolean(currentImage)}
            canNav={files.length > 1}
            zoomScale={transform.scale}
            isSlideshow={isSlideshow}
            showFilmstrip={settings.showFilmstrip}
            showInfo={showInfo}
            isFullscreen={isFullscreen}
            colorPickerActive={colorPickerActive}
            onPrev={handlePrev}
            onNext={handleNext}
            onZoomIn={() => canvasRef.current?.zoomBy(1.2)}
            onZoomOut={() => canvasRef.current?.zoomBy(1 / 1.2)}
            onFit={() => canvasRef.current?.fitToWindow()}
            onActualSize={() => canvasRef.current?.setActualSize()}
            onSetScale={(s) => canvasRef.current?.setScaleExact(s)}
            onRotateLeft={() => setTransform((p) => ({ ...p, rotation: (p.rotation + 270) % 360, x: 0, y: 0 }))}
            onRotateRight={() => setTransform((p) => ({ ...p, rotation: (p.rotation + 90) % 360, x: 0, y: 0 }))}
            onFlipH={() => setTransform((p) => ({ ...p, flipH: !p.flipH }))}
            onFlipV={() => setTransform((p) => ({ ...p, flipV: !p.flipV }))}
            onToggleSlideshow={() => setIsSlideshow((s) => !s)}
            onOpenEditor={handleOpenEditor}
            onOpenWatermark={handleOpenWatermark}
            onOpenConvert={() => setShowConvert(true)}
            onOpenOcr={handleOpenOcr}
            onOpenAi={handleOpenAi}
            onOpenAiFolder={() => setShowAiFolder(true)}
            onToggleColorPicker={() => setColorPickerActive((v) => !v)}
            onOpenDocEnhance={() => handleOpenEnhance('doc')}
            onOpenMatting={() => handleOpenEnhance('matting')}
            onOpenCompare={handleOpenCompare}
            onOpenCollage={() => setShowCollage(true)}
            onOpenPdfTools={() => setShowPdfTools(true)}
            onQuickRegisterThumbnails={async () => {
              try {
                showToast('正在一键关联 29 种格式资源管理器缩略图...');
                const res = await window.kantu.registerThumbnails();
                showToast(`已成功关联 ${res.status.registeredExtensions.length} 种格式缩略图（不影响默认打开软件）`);
              } catch (err: any) {
                showToast(`缩略图关联失败：${err?.message || err}`);
              }
            }}
            onToggleFilmstrip={() => updateSettings({ showFilmstrip: !settings.showFilmstrip })}
            onToggleInfo={() => setShowInfo((v) => !v)}
            onCopyImage={handleCopyImage}
            onRevealInExplorer={() => currentImage && window.kantu.revealInExplorer(currentImage.filePath)}
            onRename={() =>
              currentImage && setRenameTarget({ path: currentImage.filePath, name: currentImage.metadata.fileName })
            }
            onPrint={() => window.kantu.print()}
            onSetWallpaper={handleSetWallpaper}
            onDelete={handleDelete}
            onToggleFullscreen={() => window.kantu.toggleFullscreen()}
          />
        </div>

        {showInfo && currentImage && (
          <InfoSidebar
            image={currentImage}
            naturalSize={naturalSize}
            pageCount={pageCount}
            hiddenPsdLayerIds={hiddenPsdLayerIds}
            psdCompositing={psdCompositing}
            onTogglePsdLayer={handleTogglePsdLayer}
            onSoloPsdLayer={handleSoloPsdLayer}
            onShowAllPsdLayers={handleShowAllPsdLayers}
            onResetPsdLayers={handleResetPsdLayers}
            onExportPsdLayer={handleExportPsdLayer}
            onClose={() => setShowInfo(false)}
          />
        )}
      </div>

      {!isFullscreen && settings.showFilmstrip && (
        <Filmstrip
          files={files}
          activeIndex={activeIndex}
          sortBy={settings.sortBy}
          sortOrder={settings.sortOrder}
          onSelect={handleSelectIndex}
          onChangeSort={handleChangeSort}
        />
      )}

      {/* WeChat-Style Vector Editor */}
      {editorDataUrl && currentImage && (
        <WeChatEditor
          sourceDataUrl={editorDataUrl}
          filePath={currentImage.filePath}
          onClose={() => setEditorDataUrl(null)}
          onSaved={async (savedPath, overwritten) => {
            setEditorDataUrl(null);
            showToast(overwritten ? '已保存编辑结果！' : `已另存为 ${savedPath}`);
            await openPath(savedPath);
          }}
          onToast={showToast}
        />
      )}

      {/* One-Click Watermark Modal */}
      {watermarkDataUrl && currentImage && (
        <WatermarkModal
          sourceDataUrl={watermarkDataUrl}
          currentImage={currentImage}
          allFiles={files}
          onSaved={async (savedPath, overwritten) => {
            setWatermarkDataUrl(null);
            showToast(overwritten ? '已保存水印图片！' : `已保存水印图片至 ${savedPath}`);
            await openPath(savedPath);
          }}
          onClose={() => setWatermarkDataUrl(null)}
          onToast={showToast}
        />
      )}

      {/* Format Convert, Resize & Target KB Compression Modal */}
      {showConvert && currentImage && (
        <ConvertModal
          currentImage={currentImage}
          naturalSize={naturalSize}
          allFiles={files}
          captureCurrentDataUrl={() => canvasRef.current!.captureDataUrl(true)}
          onClose={() => setShowConvert(false)}
          onToast={showToast}
        />
      )}

      {/* OCR Modal (PDF Native + PaddleOCR PP-OCRv4 + Windows OCR + AI Vision) */}
      {ocrDataUrl && (
        <OcrModal
          sourceDataUrl={ocrDataUrl}
          currentImage={currentImage}
          pageIndex={pageIndex}
          settings={settings}
          onClose={() => setOcrDataUrl(null)}
          onToast={showToast}
        />
      )}

      {/* AI Studio Modal */}
      {aiModalState && currentImage && (
        <AiStudioModal
          sourceDataUrl={aiModalState.dataUrl}
          filePath={currentImage.filePath}
          initialTab={aiModalState.tab}
          settings={settings}
          onUpdateSettings={updateSettings}
          onSaved={async (savedPath) => {
            setAiModalState(null);
            showToast(`AI 作品已保存：${savedPath}`);
            await openPath(savedPath);
          }}
          onClose={() => setAiModalState(null)}
          onToast={showToast}
        />
      )}

      {/* AI Folder Semantic Search & Smart Batch Organize Modal */}
      {showAiFolder && (
        <AiFolderModal
          directory={currentDir}
          files={files}
          settings={settings}
          onJumpToFile={(fp) => openPath(fp)}
          onDirectoryChanged={() => {
            if (currentDir) openPath(currentDir);
          }}
          onClose={() => setShowAiFolder(false)}
          onToast={showToast}
        />
      )}

      {/* PDF Toolbox Modal */}
      {showPdfTools && (
        <PdfToolsModal
          currentImage={currentImage}
          pageCount={pageCount}
          allFiles={files}
          onClose={() => setShowPdfTools(false)}
          onToast={showToast}
        />
      )}

      {/* Collage Modal */}
      {showCollage && (
        <CollageModal
          allFiles={files}
          onSaved={async (savedPath) => {
            setShowCollage(false);
            showToast(`拼图已保存：${savedPath}`);
            await openPath(savedPath);
          }}
          onClose={() => setShowCollage(false)}
          onToast={showToast}
        />
      )}

      {/* A/B Compare Modal */}
      {compareDataUrl && currentImage && (
        <CompareModal
          leftImage={currentImage}
          leftDataUrl={compareDataUrl}
          allFiles={files}
          onClose={() => setCompareDataUrl(null)}
        />
      )}

      {/* Document Bleach & Local Matting Modal */}
      {enhanceState && currentImage && (
        <EnhanceMattingModal
          sourceDataUrl={enhanceState.dataUrl}
          currentImage={currentImage}
          initialTab={enhanceState.tab}
          onSaved={async (savedPath, overwritten) => {
            setEnhanceState(null);
            showToast(overwritten ? '已保存处理结果！' : `已保存至 ${savedPath}`);
            await openPath(savedPath);
          }}
          onClose={() => setEnhanceState(null)}
          onToast={showToast}
        />
      )}

      {/* Settings, Explorer Thumbnail & Context Menu Modal */}
      {showSettings && (
        <SettingsModal
          settings={settings}
          onUpdateSettings={updateSettings}
          onClose={() => setShowSettings(false)}
          onToast={showToast}
        />
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="modal-backdrop" onClick={() => setRenameTarget(null)}>
          <div className="modal-panel" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>重命名文件</span>
            </div>
            <div className="modal-body">
              <label className="field-label">新文件名</label>
              <input
                className="input"
                autoFocus
                value={renameTarget.name}
                onChange={(e) => setRenameTarget({ ...renameTarget, name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Enter') handleConfirmRename();
                  if (e.key === 'Escape') setRenameTarget(null);
                }}
              />
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setRenameTarget(null)}>
                取消
              </button>
              <button className="btn btn-primary" onClick={handleConfirmRename}>
                确认重命名
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drag & Drop Overlay */}
      {isDraggingFile && (
        <div className="drop-overlay">
          <div className="drop-overlay-inner">释放即可打开图片 / 设计源文件 / 文件夹</div>
        </div>
      )}

      {/* Toast */}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
