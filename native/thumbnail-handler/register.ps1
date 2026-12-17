$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$dllFile = Join-Path $scriptDir "KantuThumbnailHandler.dll"
$buildScript = Join-Path $scriptDir "build.ps1"

if (-not (Test-Path $dllFile)) {
  & $buildScript
}

$clsid = "{A7E4C910-5B32-4F8A-9C1D-8E2F4A6B1024}"
$thumbHandlerGuid = "{e357fccd-a995-4576-b01f-234630154e96}"
$codeBase = ([System.Uri]$dllFile).AbsoluteUri

# Register COM InprocServer32 under HKCU (works without requiring admin elevation!)
$clsidKey = "HKCU:\Software\Classes\CLSID\$clsid"
$inprocKey = "$clsidKey\InprocServer32"

New-Item -Path $clsidKey -Force | Out-Null
Set-ItemProperty -Path $clsidKey -Name "(default)" -Value "KantuPro.ShellExtension.KantuThumbnailProvider"
# DisableProcessIsolation=0 allows standard Explorer surrogate hosting safely
Set-ItemProperty -Path $clsidKey -Name "DisableProcessIsolation" -Value 0 -Type DWord

New-Item -Path $inprocKey -Force | Out-Null
Set-ItemProperty -Path $inprocKey -Name "(default)" -Value "mscoree.dll"
Set-ItemProperty -Path $inprocKey -Name "ThreadingModel" -Value "Both"
Set-ItemProperty -Path $inprocKey -Name "Class" -Value "KantuPro.ShellExtension.KantuThumbnailProvider"
Set-ItemProperty -Path $inprocKey -Name "Assembly" -Value "KantuThumbnailHandler, Version=1.0.0.0, Culture=neutral, PublicKeyToken=null"
Set-ItemProperty -Path $inprocKey -Name "RuntimeVersion" -Value "v4.0.30319"
Set-ItemProperty -Path $inprocKey -Name "CodeBase" -Value $codeBase

$extensions = @(".psd", ".psb", ".ai", ".pdf", ".svg", ".webp", ".heic", ".heif", ".tif", ".tiff", ".avif", ".tga")
foreach ($ext in $extensions) {
  $extShellEx = "HKCU:\Software\Classes\$ext\ShellEx\$thumbHandlerGuid"
  New-Item -Path $extShellEx -Force | Out-Null
  Set-ItemProperty -Path $extShellEx -Name "(default)" -Value $clsid
}

# Notify Windows Explorer to refresh shell associations & thumbnails immediately
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class ShellNotify {
  [DllImport("shell32.dll")]
  public static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@
[ShellNotify]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)

Write-Output "已成功注册资源管理器缩略图扩展！支持格式: $($extensions -join ', ')"
Write-Output "如部分旧文件未立即刷新，可在资源管理器中按 F5 刷新或重启 explorer.exe。"
