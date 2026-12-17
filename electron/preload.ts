import { contextBridge, ipcRenderer, webUtils } from 'electron';

export const electronApi = {
  // Window
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  setAlwaysOnTop: (flag: boolean) => ipcRenderer.invoke('window:set-always-on-top', flag),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  setFullscreen: (flag: boolean) => ipcRenderer.invoke('window:set-fullscreen', flag),
  print: () => ipcRenderer.invoke('window:print'),

  // File & Dialogs
  openFileDialog: () => ipcRenderer.invoke('dialog:open-file'),
  openFolderDialog: () => ipcRenderer.invoke('dialog:open-folder'),
  saveFileDialog: (defaultPath: string, filters?: any[]) =>
    ipcRenderer.invoke('dialog:save-file', defaultPath, filters),
  listDirectory: (targetPath: string, sortBy?: string, sortOrder?: string) =>
    ipcRenderer.invoke('fs:list-directory', targetPath, sortBy, sortOrder),
  trashFile: (filePath: string) => ipcRenderer.invoke('fs:trash', filePath),
  renameFile: (oldPath: string, newName: string) => ipcRenderer.invoke('fs:rename', oldPath, newName),
  revealInExplorer: (filePath: string) => ipcRenderer.invoke('fs:reveal', filePath),
  openExternal: (target: string) => ipcRenderer.invoke('fs:open-external', target),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),

  // Image
  loadImage: (filePath: string, pageIndex?: number) => ipcRenderer.invoke('image:load', filePath, pageIndex),
  getThumbnail: (filePath: string, size?: number) => ipcRenderer.invoke('image:thumbnail', filePath, size),
  convertImage: (options: any) => ipcRenderer.invoke('image:convert', options),
  compressToTargetSize: (options: any) => ipcRenderer.invoke('image:compress-target', options),
  renderPsdLayers: (filePath: string, hiddenLayerIds: number[]) =>
    ipcRenderer.invoke('image:psd-render-layers', filePath, hiddenLayerIds),
  exportPsdLayer: (filePath: string, layerId: number, outputPath: string) =>
    ipcRenderer.invoke('image:psd-export-layer', filePath, layerId, outputPath),
  getAnimatedFrames: (filePath: string) => ipcRenderer.invoke('image:anim-frames', filePath),
  exportAnimatedFrames: (filePath: string, outputDir: string) =>
    ipcRenderer.invoke('image:anim-export-frames', filePath, outputDir),
  mergeImagesToPdf: (options: any) => ipcRenderer.invoke('pdf:merge-images', options),
  saveDataUrl: (dataUrl: string, outputPath: string) =>
    ipcRenderer.invoke('image:save-dataurl', dataUrl, outputPath),
  copyImageToClipboard: (dataUrl: string) => ipcRenderer.invoke('clipboard:write-image', dataUrl),
  copyTextToClipboard: (text: string) => ipcRenderer.invoke('clipboard:write-text', text),
  setWallpaper: (filePath: string) => ipcRenderer.invoke('system:set-wallpaper', filePath),

  // OCR
  runLocalOcr: (params: { filePath?: string; dataUrl?: string; language?: string; preprocessMode?: string }) =>
    ipcRenderer.invoke('ocr:run-local', params),
  runPaddleOcr: (params: { filePath?: string; dataUrl?: string }) =>
    ipcRenderer.invoke('ocr:run-paddle', params),
  getOcrLanguages: () => ipcRenderer.invoke('ocr:languages'),

  // AI
  runAiTextChat: (req: any) => ipcRenderer.invoke('ai:text-chat', req),
  runAiVision: (req: any) => ipcRenderer.invoke('ai:vision', req),
  runAiImageEdit: (req: any) => ipcRenderer.invoke('ai:image-edit', req),

  // Folder AI & Export
  loadFolderIndex: (directory: string) => ipcRenderer.invoke('folder-ai:load-index', directory),
  saveFolderIndex: (directory: string, map: any) => ipcRenderer.invoke('folder-ai:save-index', directory, map),
  executeBatchOrganize: (ops: any[]) => ipcRenderer.invoke('folder-ai:organize', ops),
  undoBatchOrganize: (records: any[]) => ipcRenderer.invoke('folder-ai:undo-organize', records),
  writeTextFile: (outputPath: string, content: string, withBom = false) =>
    ipcRenderer.invoke('fs:write-text-file', outputPath, content, withBom),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (partial: any) => ipcRenderer.invoke('settings:save', partial),

  // Explorer Thumbnails & Context Menu
  getThumbnailStatus: () => ipcRenderer.invoke('shell:thumbnail-status'),
  registerThumbnails: () => ipcRenderer.invoke('shell:register-thumbnails'),
  unregisterThumbnails: () => ipcRenderer.invoke('shell:unregister-thumbnails'),
  getContextMenuStatus: () => ipcRenderer.invoke('shell:context-menu-status'),
  registerContextMenu: () => ipcRenderer.invoke('shell:register-context-menu'),
  unregisterContextMenu: () => ipcRenderer.invoke('shell:unregister-context-menu'),
  getInitialPath: () => ipcRenderer.invoke('app:get-initial-path'),

  // Events
  onOpenPath: (cb: (payload: { filePath: string; action?: string | null } | string) => void) => {
    const listener = (_e: any, payload: any) => cb(payload);
    ipcRenderer.on('app:open-path', listener);
    return () => ipcRenderer.removeListener('app:open-path', listener);
  },
  onMaximizedChanged: (cb: (val: boolean) => void) => {
    const listener = (_e: any, val: boolean) => cb(val);
    ipcRenderer.on('window:maximized-changed', listener);
    return () => ipcRenderer.removeListener('window:maximized-changed', listener);
  },
  onFullscreenChanged: (cb: (val: boolean) => void) => {
    const listener = (_e: any, val: boolean) => cb(val);
    ipcRenderer.on('window:fullscreen-changed', listener);
    return () => ipcRenderer.removeListener('window:fullscreen-changed', listener);
  },
};

contextBridge.exposeInMainWorld('kantu', electronApi);
