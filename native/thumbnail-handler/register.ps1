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
# DisableProcessIsolation=1 allows .NET COM thumbnail handler & Node helper to run cleanly outside AppContainer
Set-ItemProperty -Path $clsidKey -Name "DisableProcessIsolation" -Value 1 -Type DWord

New-Item -Path $inprocKey -Force | Out-Null
Set-ItemProperty -Path $inprocKey -Name "(default)" -Value "mscoree.dll"
Set-ItemProperty -Path $inprocKey -Name "ThreadingModel" -Value "Both"
Set-ItemProperty -Path $inprocKey -Name "Class" -Value "KantuPro.ShellExtension.KantuThumbnailProvider"
Set-ItemProperty -Path $inprocKey -Name "Assembly" -Value "KantuThumbnailHandler, Version=1.1.0.0, Culture=neutral, PublicKeyToken=null"
Set-ItemProperty -Path $inprocKey -Name "RuntimeVersion" -Value "v4.0.30319"
Set-ItemProperty -Path $inprocKey -Name "CodeBase" -Value $codeBase

# Helper: bind ONLY IThumbnailProvider ShellEx without changing the user's default Open-With program (e.g. Photoshop/AI/Acrobat)
function Bind-ThumbnailProvider([string]$classPath) {
  $shellExPath = "$classPath\ShellEx\$thumbHandlerGuid"
  New-Item -Path $shellExPath -Force | Out-Null
  Set-ItemProperty -Path $shellExPath -Name "(default)" -Value $clsid
}

$extensions = @(
  ".psd", ".psb", ".ai", ".eps", ".pdf", ".svg", ".svgz",
  ".webp", ".avif", ".heic", ".heif", ".jfif", ".jpe", ".jxl",
  ".tif", ".tiff", ".tga", ".ico", ".cur", ".bmp",
  ".cr2", ".cr3", ".nef", ".arw", ".dng", ".orf", ".rw2", ".raf", ".pef"
)
$genericHtmlProgIds = @("MSEdgeHTM", "ChromeHTML", "FirefoxHTML", "IE.AssocFile.HTM", "Applications\msedge.exe")

foreach ($ext in $extensions) {
  # 1. Extension root & SystemFileAssociations (fallback when no ProgId overrides)
  Bind-ThumbnailProvider "HKCU:\Software\Classes\$ext"
  Bind-ThumbnailProvider "HKCU:\Software\Classes\SystemFileAssociations\$ext"

  # 2. If Windows UserChoice points to a dedicated app ProgId (e.g. Photoshop.Image.25, Adobe.Illustrator.28, MSEdgePDF),
  #    override ONLY its thumbnail provider in HKCU so Explorer shows thumbnails while double-click STILL opens Photoshop/etc.!
  $uc = (Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\$ext\UserChoice" -ErrorAction SilentlyContinue).ProgId
  if ($uc -and ($genericHtmlProgIds -notcontains $uc) -and ($uc -notmatch 'HTML$')) {
    Bind-ThumbnailProvider "HKCU:\Software\Classes\$uc"
  }
}

# 3. Also bind installed Photoshop / Illustrator / Acrobat / Foxit / WPS PDF ProgIds proactively
$proactiveProgIds = @(
  Get-ChildItem "Registry::HKEY_CLASSES_ROOT" -ErrorAction SilentlyContinue |
    Where-Object { $_.PSChildName -match '^(Photoshop\.Image(\.\d+)?|Photoshop\.LargeDocumentFormat(\.\d+)?|Adobe\.Illustrator(\.\d+)?|AcroExch\.Document(\.DC)?|MSEdgePDF|Foxit.*PDF|WPS\.PDF(\.\d+)?)$' } |
    Select-Object -ExpandProperty PSChildName
)
foreach ($pidName in ($proactiveProgIds | Select-Object -Unique)) {
  Bind-ThumbnailProvider "HKCU:\Software\Classes\$pidName"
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
