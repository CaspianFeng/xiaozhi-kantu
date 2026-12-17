export interface FileEntry {
  name: string;
  path: string;
  ext: string;
  size: number;
  mtime: number;
}

export interface PsdLayerInfo {
  id: number;
  name: string;
  type: 'layer' | 'group';
  width: number;
  height: number;
  left: number;
  top: number;
  opacity: number;
  isHidden: boolean;
  depth: number;
}

export interface ImageMetadata {
  filePath: string;
  fileName: string;
  ext: string;
  format: string;
  fileSize: number;
  mtime: number;
  birthtime: number;
  width: number;
  height: number;
  channels?: number;
  space?: string;
  depth?: string;
  density?: number;
  hasAlpha?: boolean;
  isAnimated?: boolean;
  pages?: number;
  exif?: Record<string, string | number>;
  psdLayers?: PsdLayerInfo[];
}

export interface LoadedImageResult {
  kind: 'raster' | 'pdf' | 'svg';
  displayUrl: string;
  filePath: string;
  pageIndex: number;
  pageCount: number;
  metadata: ImageMetadata;
  isAiFile?: boolean;
  warning?: string;
}

export interface AiProviderConfig {
  id: string;
  name: string;
  type: 'openai-compatible' | 'gemini' | 'custom-http';
  baseUrl: string;
  apiKey: string;
  visionModel: string;
  imageEditModel: string;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  canvasBg: 'dark' | 'light' | 'checker';
  wheelMode: 'zoom' | 'switch';
  zoomStep: number;
  showFilmstrip: boolean;
  slideshowInterval: number;
  confirmDelete: boolean;
  sortBy: 'name' | 'mtime' | 'size' | 'ext';
  sortOrder: 'asc' | 'desc';
  alwaysOnTop: boolean;
  ocrLanguage: 'auto' | 'zh-Hans-CN' | 'en-US';
  activeAiProviderId: string;
  aiProviders: AiProviderConfig[];
}

export interface OcrLineBox {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrResult {
  text: string;
  language: string;
  lines: OcrLineBox[];
  durationMs: number;
  preprocessUsed?: string;
}

export type OcrPreprocessMode = 'auto' | 'original' | 'document' | 'invert';

export interface ThumbnailExtensionStatus {
  dllBuilt: boolean;
  dllPath: string;
  registered: boolean;
  registeredExtensions: string[];
  clsid: string;
}

export interface TransformState {
  scale: number;
  x: number;
  y: number;
  rotation: number; // 0, 90, 180, 270
  flipH: boolean;
  flipV: boolean;
}

declare global {
  interface Window {
    kantu: {
      minimize: () => Promise<void>;
      maximize: () => Promise<boolean>;
      close: () => Promise<void>;
      isMaximized: () => Promise<boolean>;
      setAlwaysOnTop: (flag: boolean) => Promise<boolean>;
      toggleFullscreen: () => Promise<boolean>;
      setFullscreen: (flag: boolean) => Promise<boolean>;
      print: () => Promise<void>;
      openFileDialog: () => Promise<string | null>;
      openFolderDialog: () => Promise<string | null>;
      saveFileDialog: (defaultPath: string, filters?: any[]) => Promise<string | null>;
      listDirectory: (
        targetPath: string,
        sortBy?: string,
        sortOrder?: string
      ) => Promise<{ directory: string; files: FileEntry[]; activeIndex: number }>;
      trashFile: (filePath: string) => Promise<boolean>;
      renameFile: (oldPath: string, newName: string) => Promise<string>;
      revealInExplorer: (filePath: string) => Promise<void>;
      openExternal: (target: string) => Promise<void>;
      getPathForFile: (file: File) => string;
      loadImage: (filePath: string, pageIndex?: number) => Promise<LoadedImageResult>;
      getThumbnail: (filePath: string, size?: number) => Promise<string | null>;
      convertImage: (options: any) => Promise<{ outputPath: string; width: number; height: number; size: number }>;
      compressToTargetSize: (options: any) => Promise<{
        outputPath: string;
        width: number;
        height: number;
        size: number;
        finalQuality: number;
        scaleApplied: number;
      }>;
      renderPsdLayers: (filePath: string, hiddenLayerIds: number[]) => Promise<{ displayUrl: string; width: number; height: number }>;
      exportPsdLayer: (
        filePath: string,
        layerId: number,
        outputPath: string
      ) => Promise<{ outputPath: string; width: number; height: number; size: number }>;
      getAnimatedFrames: (filePath: string) => Promise<{
        frames: Array<{ url: string; delay: number }>;
        totalFrames: number;
        width: number;
        height: number;
      }>;
      exportAnimatedFrames: (filePath: string, outputDir: string) => Promise<{ count: number; outputDir: string }>;
      mergeImagesToPdf: (options: any) => Promise<{ outputPath: string; pageCount: number; size: number }>;
      saveDataUrl: (dataUrl: string, outputPath: string) => Promise<{ size: number }>;
      copyImageToClipboard: (dataUrl: string) => Promise<boolean>;
      copyTextToClipboard: (text: string) => Promise<boolean>;
      setWallpaper: (filePath: string) => Promise<boolean>;
      runLocalOcr: (params: {
        filePath?: string;
        dataUrl?: string;
        language?: string;
        preprocessMode?: OcrPreprocessMode;
      }) => Promise<OcrResult>;
      runPaddleOcr: (params: { filePath?: string; dataUrl?: string }) => Promise<OcrResult>;
      getOcrLanguages: () => Promise<Array<{ tag: string; name: string }>>;
      runAiTextChat: (req: any) => Promise<{ text: string; model: string }>;
      runAiVision: (req: any) => Promise<{ text: string; model: string }>;
      runAiImageEdit: (req: any) => Promise<{ imageDataUrl: string; message?: string; model: string }>;
      loadFolderIndex: (directory: string) => Promise<Record<string, any>>;
      saveFolderIndex: (directory: string, map: any) => Promise<boolean>;
      executeBatchOrganize: (ops: any[]) => Promise<{ applied: number; skipped: number; undoRecords: any[]; errors: string[] }>;
      undoBatchOrganize: (records: any[]) => Promise<{ restored: number; errors: string[] }>;
      writeTextFile: (outputPath: string, content: string, withBom?: boolean) => Promise<{ size: number }>;
      getSettings: () => Promise<AppSettings>;
      saveSettings: (partial: Partial<AppSettings>) => Promise<AppSettings>;
      getThumbnailStatus: () => Promise<ThumbnailExtensionStatus>;
      registerThumbnails: () => Promise<{ message: string; status: ThumbnailExtensionStatus }>;
      unregisterThumbnails: () => Promise<{ message: string; status: ThumbnailExtensionStatus }>;
      getContextMenuStatus: () => Promise<boolean>;
      registerContextMenu: () => Promise<{ message: string; registered: boolean }>;
      unregisterContextMenu: () => Promise<{ message: string; registered: boolean }>;
      getInitialPath: () => Promise<{ filePath: string; action?: string | null } | null>;
      onOpenPath: (cb: (payload: { filePath: string; action?: string | null } | string) => void) => () => void;
      onMaximizedChanged: (cb: (val: boolean) => void) => () => void;
      onFullscreenChanged: (cb: (val: boolean) => void) => () => void;
    };
  }
}
