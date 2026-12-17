import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  net,
  protocol,
  shell,
} from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import {
  compressToTargetSize,
  convertImage,
  ConvertOptions,
  exportAnimatedFrames,
  exportPsdLayer,
  getAnimatedFrames,
  getImageCacheDir,
  getThumbnail,
  initImageCache,
  isSupportedFile,
  listDirectoryImages,
  loadImage,
  mergeImagesToPdf,
  renderPsdWithHiddenLayers,
  saveDataUrlToFile,
} from './services/imageService';
import { cleanupStaleOcrTempFiles, getAvailableWindowsOcrLanguages, runLocalWindowsOcr, runPaddleOcr } from './services/ocrService';
import { runAiImageEdit, runAiTextChat, runAiVision } from './services/aiService';
import {
  executeBatchOrganize,
  loadFolderIndex,
  saveFolderIndex,
  undoBatchOrganize,
  writeTextFileWithBom,
} from './services/folderAiService';
import { loadSettings, saveSettings } from './services/configService';
import {
  buildAndRegisterThumbnails,
  getContextMenuStatus,
  getThumbnailExtensionStatus,
  registerContextMenu,
  setWindowsWallpaper,
  unregisterContextMenu,
  unregisterThumbnails,
} from './services/shellService';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'kantu-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

app.setAppUserModelId('com.xiaozhi.kantu');

let mainWindow: BrowserWindow | null = null;
let pendingOpenPath: string | null = null;
let pendingAction: string | null = null;
const approvedDirs = new Set<string>();

function approvePathForMedia(targetPath: string | null | undefined): void {
  if (!targetPath) return;
  try {
    const resolved = path.resolve(targetPath);
    let dir = resolved;
    if (fs.existsSync(resolved)) {
      if (!fs.statSync(resolved).isDirectory()) {
        dir = path.dirname(resolved);
      }
    } else {
      dir = path.dirname(resolved);
    }
    approvedDirs.add(dir.toLowerCase());
  } catch {
    // ignore
  }
}

function isMediaPathAllowed(filePath: string): boolean {
  try {
    const resolved = path.resolve(filePath);
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) return false;

    const resolvedLower = resolved.toLowerCase();
    const cacheDir = getImageCacheDir();
    if (cacheDir) {
      const cachePrefix = path.resolve(cacheDir).toLowerCase() + path.sep;
      if (resolvedLower.startsWith(cachePrefix)) {
        return true;
      }
    }

    if (!isSupportedFile(resolved)) return false;
    const parentLower = path.dirname(resolved).toLowerCase();
    for (const dir of approvedDirs) {
      if (parentLower === dir || parentLower.startsWith(dir + path.sep)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function extractActionArg(argv: string[]): string | null {
  const idx = argv.indexOf('--action');
  return idx >= 0 && argv[idx + 1] ? argv[idx + 1] : null;
}

function extractFileArg(argv: string[]): string | null {
  // Check explicit --open-file flag first (used by native launcher EXE)
  const flagIdx = argv.indexOf('--open-file');
  if (flagIdx >= 0 && argv[flagIdx + 1]) {
    const resolved = path.resolve(argv[flagIdx + 1]);
    if (fs.existsSync(resolved)) {
      const stat = fs.statSync(resolved);
      if (stat.isDirectory() || isSupportedFile(resolved)) {
        return resolved;
      }
    }
  }

  const appRootResolved = path.resolve(__dirname, '..').toLowerCase();
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg || arg === '.') continue;
    if (arg === '--action' || arg === '--open-file') {
      i++; // skip flag value
      continue;
    }
    if (arg.startsWith('--')) continue;
    const resolved = path.resolve(arg);
    if (resolved.toLowerCase() === appRootResolved) continue;
    if (fs.existsSync(resolved)) {
      const stat = fs.statSync(resolved);
      if (stat.isDirectory() || isSupportedFile(resolved)) {
        return resolved;
      }
    }
  }
  return null;
}

const initialArg = extractFileArg(process.argv);
if (initialArg) {
  pendingOpenPath = initialArg;
  approvePathForMedia(initialArg);
}
const initialAction = extractActionArg(process.argv);
if (initialAction) pendingAction = initialAction;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const target = extractFileArg(commandLine);
    const action = extractActionArg(commandLine);
    if (target) approvePathForMedia(target);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      if (target) {
        mainWindow.webContents.send('app:open-path', { filePath: target, action });
      }
    }
  });
}

function getAppRoot(): string {
  return path.resolve(__dirname, '..');
}

function createWindow(): void {
  const settings = loadSettings();

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 920,
    minHeight: 620,
    frame: false,
    icon: path.join(getAppRoot(), 'assets', 'app-icon.png'),
    backgroundColor: settings.theme === 'light' ? '#f5f5f7' : '#161618',
    alwaysOnTop: settings.alwaysOnTop,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!process.argv.includes('--smoke-test')) {
      mainWindow?.show();
    }
  });

  if (process.argv.includes('--smoke-test')) {
    const smokeErrors: string[] = [];
    mainWindow.webContents.on('console-message', (_e, level, msg) => {
      if (level >= 3) smokeErrors.push(`console-error: ${msg}`);
    });
    mainWindow.webContents.on('did-finish-load', () => {
      setTimeout(() => {
        const out = path.join(os.tmpdir(), 'kantu-smoke-result.txt');
        fs.writeFileSync(out, smokeErrors.length ? `ERRORS:\n${smokeErrors.join('\n')}` : 'ELECTRON_SMOKE_OK', 'utf-8');
        app.quit();
      }, 1200);
    });
  }

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', false);
  });
  mainWindow.on('enter-full-screen', () => {
    mainWindow?.webContents.send('window:fullscreen-changed', true);
  });
  mainWindow.on('leave-full-screen', () => {
    mainWindow?.webContents.send('window:fullscreen-changed', false);
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  initImageCache(app.getPath('userData'));
  cleanupStaleOcrTempFiles();

  // Register local media streaming protocol (restricted to cache dir & approved image directories)
  protocol.handle('kantu-media', (request) => {
    try {
      const url = new URL(request.url);
      const filePath = url.searchParams.get('path');
      if (!filePath || !fs.existsSync(filePath)) {
        return new Response('Not Found', { status: 404 });
      }
      if (!isMediaPathAllowed(filePath)) {
        return new Response('Forbidden', { status: 403 });
      }
      return net.fetch(pathToFileURL(path.resolve(filePath)).toString());
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
  });

  registerIpcHandlers();
  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});

function registerIpcHandlers(): void {
  // Window Controls
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() ?? false);
  ipcMain.handle('window:set-always-on-top', (_e, flag: boolean) => {
    mainWindow?.setAlwaysOnTop(flag);
    saveSettings({ alwaysOnTop: flag });
    return flag;
  });
  ipcMain.handle('window:toggle-fullscreen', () => {
    if (!mainWindow) return false;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return next;
  });
  ipcMain.handle('window:set-fullscreen', (_e, flag: boolean) => {
    mainWindow?.setFullScreen(flag);
    return flag;
  });

  // Dialogs
  ipcMain.handle('dialog:open-file', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '打开图片或设计文件',
      properties: ['openFile'],
      filters: [
        {
          name: '所有支持的图片与设计源文件',
          extensions: [
            'jpg', 'jpeg', 'jpe', 'jfif', 'png', 'webp', 'gif', 'bmp', 'ico', 'avif', 'tga',
            'svg', 'heic', 'heif', 'psd', 'psb', 'tif', 'tiff', 'ai', 'pdf', 'eps',
          ],
        },
        { name: '常见位图 (JPG/PNG/WebP/GIF/HEIC)', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'ico', 'avif', 'heic', 'heif'] },
        { name: '设计与印刷源文件 (PSD/AI/TIFF/SVG/PDF)', extensions: ['psd', 'psb', 'ai', 'tif', 'tiff', 'svg', 'pdf', 'eps'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    approvePathForMedia(res.filePaths[0]);
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:open-folder', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择图片文件夹',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    approvePathForMedia(res.filePaths[0]);
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:save-file', async (_e, defaultPath: string, filters?: Electron.FileFilter[]) => {
    if (!mainWindow) return null;
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '保存图片',
      defaultPath,
      filters: filters || [
        { name: 'PNG 图片', extensions: ['png'] },
        { name: 'JPEG 图片', extensions: ['jpg', 'jpeg'] },
        { name: 'WebP 图片', extensions: ['webp'] },
        { name: 'BMP 图片', extensions: ['bmp'] },
      ],
    });
    if (res.canceled || !res.filePath) return null;
    approvePathForMedia(res.filePath);
    return res.filePath;
  });

  // File & Image Loading
  ipcMain.handle('fs:list-directory', async (_e, targetPath: string, sortBy?: any, sortOrder?: any) => {
    approvePathForMedia(targetPath);
    return listDirectoryImages(targetPath, sortBy, sortOrder);
  });

  ipcMain.handle('image:load', async (_e, filePath: string, pageIndex = 0) => {
    approvePathForMedia(filePath);
    return loadImage(filePath, pageIndex);
  });

  ipcMain.handle('image:thumbnail', async (_e, filePath: string, size = 180) => {
    return getThumbnail(filePath, size);
  });

  ipcMain.handle('image:convert', async (_e, options: ConvertOptions) => {
    return convertImage(options);
  });

  ipcMain.handle('image:compress-target', async (_e, options: any) => {
    return compressToTargetSize(options);
  });

  ipcMain.handle('image:psd-render-layers', async (_e, filePath: string, hiddenLayerIds: number[]) => {
    return renderPsdWithHiddenLayers(filePath, hiddenLayerIds);
  });

  ipcMain.handle('image:psd-export-layer', async (_e, filePath: string, layerId: number, outputPath: string) => {
    return exportPsdLayer(filePath, layerId, outputPath);
  });

  ipcMain.handle('image:anim-frames', async (_e, filePath: string) => {
    return getAnimatedFrames(filePath);
  });

  ipcMain.handle('image:anim-export-frames', async (_e, filePath: string, outputDir: string) => {
    return exportAnimatedFrames(filePath, outputDir);
  });

  ipcMain.handle('pdf:merge-images', async (_e, options: any) => {
    return mergeImagesToPdf(options);
  });

  ipcMain.handle('image:save-dataurl', async (_e, dataUrl: string, outputPath: string) => {
    return saveDataUrlToFile(dataUrl, outputPath);
  });

  ipcMain.handle('fs:trash', async (_e, filePath: string) => {
    await shell.trashItem(filePath);
    return true;
  });

  ipcMain.handle('fs:rename', async (_e, oldPath: string, newName: string) => {
    const trimmed = (newName || '').trim();
    if (
      !trimmed ||
      trimmed === '.' ||
      trimmed === '..' ||
      trimmed.includes('/') ||
      trimmed.includes('\\') ||
      trimmed.includes('..') ||
      path.basename(trimmed) !== trimmed
    ) {
      throw new Error('文件名包含非法字符或路径分隔符');
    }
    const dir = path.dirname(oldPath);
    const newPath = path.join(dir, trimmed);
    if (fs.existsSync(newPath) && newPath.toLowerCase() !== oldPath.toLowerCase()) {
      throw new Error('目标文件名已存在');
    }
    fs.renameSync(oldPath, newPath);
    return newPath;
  });

  ipcMain.handle('fs:reveal', (_e, filePath: string) => {
    shell.showItemInFolder(filePath);
  });

  ipcMain.handle('fs:open-external', async (_e, target: string) => {
    const resolved = path.resolve(target);
    if (!fs.existsSync(resolved)) {
      throw new Error('目标路径不存在');
    }
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) {
      return shell.openPath(resolved);
    }
    const safeDocExts = new Set(['.html', '.htm', '.csv', '.txt', '.md', '.mmd', '.json']);
    const ext = path.extname(resolved).toLowerCase();
    if (isSupportedFile(resolved) || safeDocExts.has(ext)) {
      return shell.openPath(resolved);
    }
    throw new Error(`出于安全原因，禁止直接打开可执行或不受支持的文件类型: ${ext || '(无扩展名)'}`);
  });

  ipcMain.handle('clipboard:write-image', (_e, dataUrl: string) => {
    const img = nativeImage.createFromDataURL(dataUrl);
    clipboard.writeImage(img);
    return true;
  });

  ipcMain.handle('clipboard:write-text', (_e, text: string) => {
    clipboard.writeText(text);
    return true;
  });

  ipcMain.handle('window:print', () => {
    mainWindow?.webContents.print({ silent: false, printBackground: true });
  });

  ipcMain.handle('system:set-wallpaper', async (_e, filePath: string) => {
    await setWindowsWallpaper(filePath);
    return true;
  });

  // OCR
  ipcMain.handle(
    'ocr:run-local',
    async (
      _e,
      params: { filePath?: string; dataUrl?: string; language?: string; preprocessMode?: 'auto' | 'original' | 'document' | 'invert' }
    ) => {
      return runLocalWindowsOcr(params);
    }
  );

  ipcMain.handle('ocr:run-paddle', async (_e, params: { filePath?: string; dataUrl?: string }) => {
    return runPaddleOcr(params);
  });

  ipcMain.handle('ocr:languages', async () => {
    return getAvailableWindowsOcrLanguages();
  });

  // AI API
  ipcMain.handle('ai:text-chat', async (_e, req) => {
    return runAiTextChat(req);
  });

  ipcMain.handle('ai:vision', async (_e, req) => {
    return runAiVision(req);
  });

  ipcMain.handle('ai:image-edit', async (_e, req) => {
    return runAiImageEdit(req);
  });

  // Folder AI Index, Batch Organize & Text Export
  ipcMain.handle('folder-ai:load-index', (_e, directory: string) => loadFolderIndex(directory));
  ipcMain.handle('folder-ai:save-index', (_e, directory: string, map: any) => saveFolderIndex(directory, map));
  ipcMain.handle('folder-ai:organize', (_e, ops: any[]) => executeBatchOrganize(ops));
  ipcMain.handle('folder-ai:undo-organize', (_e, records: any[]) => undoBatchOrganize(records));
  ipcMain.handle('fs:write-text-file', (_e, outputPath: string, content: string, withBom = false) =>
    writeTextFileWithBom(outputPath, content, withBom)
  );

  // Settings
  ipcMain.handle('settings:get', () => loadSettings());
  ipcMain.handle('settings:save', (_e, partial) => saveSettings(partial));

  // Explorer Thumbnail Extension & Context Menu
  ipcMain.handle('shell:thumbnail-status', async () => {
    return getThumbnailExtensionStatus(getAppRoot());
  });

  ipcMain.handle('shell:register-thumbnails', async () => {
    return buildAndRegisterThumbnails(getAppRoot());
  });

  ipcMain.handle('shell:unregister-thumbnails', async () => {
    return unregisterThumbnails(getAppRoot());
  });

  ipcMain.handle('shell:context-menu-status', async () => {
    return getContextMenuStatus();
  });

  ipcMain.handle('shell:register-context-menu', async () => {
    return registerContextMenu(getAppRoot());
  });

  ipcMain.handle('shell:unregister-context-menu', async () => {
    return unregisterContextMenu(getAppRoot());
  });

  ipcMain.handle('app:get-initial-path', () => {
    const res = pendingOpenPath ? { filePath: pendingOpenPath, action: pendingAction } : null;
    pendingOpenPath = null;
    pendingAction = null;
    return res;
  });
}
