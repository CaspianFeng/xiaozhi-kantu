import { app } from 'electron';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';

export interface ThumbnailExtensionStatus {
  dllBuilt: boolean;
  dllPath: string;
  registered: boolean;
  registeredExtensions: string[];
  clsid: string;
}

export const THUMBNAIL_CLSID = '{A7E4C910-5B32-4F8A-9C1D-8E2F4A6B1024}';
export const THUMBNAIL_EXTENSIONS = [
  '.psd', '.psb', '.ai', '.eps', '.pdf', '.svg', '.svgz',
  '.webp', '.avif', '.heic', '.heif', '.jfif', '.jpe', '.jxl',
  '.tif', '.tiff', '.tga', '.ico', '.cur', '.bmp',
  '.cr2', '.cr3', '.nef', '.arw', '.dng', '.orf', '.rw2', '.raf', '.pef',
];

/**
 * Resolves paths safely inside app.asar.unpacked when running as a packaged app
 */
export function getUnpackedAppRoot(appRoot: string): string {
  if (app.isPackaged && appRoot.includes('app.asar') && !appRoot.includes('app.asar.unpacked')) {
    return appRoot.replace('app.asar', 'app.asar.unpacked');
  }
  return appRoot;
}

function getNativeDir(appRoot: string): string {
  return path.join(getUnpackedAppRoot(appRoot), 'native', 'thumbnail-handler');
}

function runPsScript(scriptPath: string, args: string[] = []): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...args],
      { encoding: 'utf-8', maxBuffer: 5 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr?.trim() || stdout?.trim() || err.message));
        } else {
          resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
        }
      }
    );
  });
}

export async function getThumbnailExtensionStatus(appRoot: string): Promise<ThumbnailExtensionStatus> {
  const nativeDir = getNativeDir(appRoot);
  const dllPath = path.join(nativeDir, 'KantuThumbnailHandler.dll');
  const dllBuilt = fs.existsSync(dllPath);

  const checkCmd = `
    $clsid = '${THUMBNAIL_CLSID}'
    $exists = (Test-Path "HKCU:\\Software\\Classes\\CLSID\\$clsid") -or (Test-Path "HKLM:\\Software\\Classes\\CLSID\\$clsid")
    $exts = @(${THUMBNAIL_EXTENSIONS.map((e) => `'${e}'`).join(',')})
    $regExts = @()
    foreach ($e in $exts) {
      $p1 = "HKCU:\\Software\\Classes\\$e\\ShellEx\\{e357fccd-a995-4576-b01f-234630154e96}"
      if (Test-Path $p1) {
        $val = (Get-ItemProperty -Path $p1 -ErrorAction SilentlyContinue).'(default)'
        if ($val -eq $clsid) { $regExts += $e }
      }
    }
    [PSCustomObject]@{ registered = $exists; extensions = $regExts } | ConvertTo-Json -Compress
  `;

  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-Command', checkCmd], { encoding: 'utf-8' }, (err, out) => {
      if (err || !out.trim()) {
        resolve({ dllBuilt, dllPath, registered: false, registeredExtensions: [], clsid: THUMBNAIL_CLSID });
        return;
      }
      try {
        const parsed = JSON.parse(out.trim());
        const exts = Array.isArray(parsed.extensions)
          ? parsed.extensions
          : parsed.extensions
          ? [parsed.extensions]
          : [];
        resolve({
          dllBuilt,
          dllPath,
          registered: Boolean(parsed.registered) && exts.length > 0,
          registeredExtensions: exts,
          clsid: THUMBNAIL_CLSID,
        });
      } catch {
        resolve({ dllBuilt, dllPath, registered: false, registeredExtensions: [], clsid: THUMBNAIL_CLSID });
      }
    });
  });
}

export async function buildAndRegisterThumbnails(appRoot: string): Promise<{ message: string; status: ThumbnailExtensionStatus }> {
  const nativeDir = getNativeDir(appRoot);
  const buildScript = path.join(nativeDir, 'build.ps1');
  const regScript = path.join(nativeDir, 'register.ps1');
  const dllPath = path.join(nativeDir, 'KantuThumbnailHandler.dll');

  if (!fs.existsSync(dllPath)) {
    await runPsScript(buildScript);
  }
  const res = await runPsScript(regScript);
  const status = await getThumbnailExtensionStatus(appRoot);
  return {
    message: res.stdout || '已成功注册 Windows 资源管理器缩略图扩展并刷新图标缓存',
    status,
  };
}

export async function unregisterThumbnails(appRoot: string): Promise<{ message: string; status: ThumbnailExtensionStatus }> {
  const nativeDir = getNativeDir(appRoot);
  const unregScript = path.join(nativeDir, 'unregister.ps1');
  const res = await runPsScript(unregScript);
  const status = await getThumbnailExtensionStatus(appRoot);
  return {
    message: res.stdout || '已取消注册资源管理器缩略图扩展',
    status,
  };
}

export async function getContextMenuStatus(): Promise<boolean> {
  const cmd = `Test-Path 'HKCU:\\Software\\Classes\\SystemFileAssociations\\image\\shell\\KantuProMenu'`;
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-Command', cmd], { encoding: 'utf-8' }, (err, out) => {
      resolve(!err && out.trim().toLowerCase() === 'true');
    });
  });
}

export async function registerContextMenu(appRoot: string): Promise<{ message: string; registered: boolean }> {
  const unpackedRoot = getUnpackedAppRoot(appRoot);
  const script = path.join(unpackedRoot, 'native', 'context-menu', 'register-menu.ps1');
  const args: string[] = [];
  if (app.isPackaged) {
    args.push('-ExePath', process.execPath, '-IconPath', path.join(unpackedRoot, 'assets', 'app-icon.ico'));
  }
  const res = await runPsScript(script, args);
  const registered = await getContextMenuStatus();
  return { message: res.stdout || '已注册资源管理器右键菜单', registered };
}

export async function unregisterContextMenu(appRoot: string): Promise<{ message: string; registered: boolean }> {
  const unpackedRoot = getUnpackedAppRoot(appRoot);
  const script = path.join(unpackedRoot, 'native', 'context-menu', 'unregister-menu.ps1');
  const res = await runPsScript(script);
  const registered = await getContextMenuStatus();
  return { message: res.stdout || '已卸载资源管理器右键菜单', registered };
}

const WALLPAPER_EXTS = new Set(['.jpg', '.jpeg', '.png', '.bmp']);

/**
 * Sets Windows desktop wallpaper safely via environment variable (zero PowerShell string interpolation!)
 */
export async function setWindowsWallpaper(filePath: string): Promise<void> {
  const resolved = path.resolve(filePath);
  const ext = path.extname(resolved).toLowerCase();
  if (!WALLPAPER_EXTS.has(ext) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error('仅支持有效的 JPG / PNG / BMP 图片设为壁纸');
  }

  const ps = `
Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public class WallpaperSafe {
  [DllImport("user32.dll", CharSet=CharSet.Auto)]
  public static extern int SystemParametersInfo(int uAction, int uParam, string lpvParam, int fuWinIni);
}
"@
[WallpaperSafe]::SystemParametersInfo(20, 0, $env:KANTU_WALLPAPER_PATH, 3) | Out-Null
`;
  await new Promise<void>((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', ps],
      { env: { ...process.env, KANTU_WALLPAPER_PATH: resolved } },
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });
}
