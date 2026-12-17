$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$clsid = "{A7E4C910-5B32-4F8A-9C1D-8E2F4A6B1024}"
$thumbHandlerGuid = "{e357fccd-a995-4576-b01f-234630154e96}"

$clsidKey = "HKCU:\Software\Classes\CLSID\$clsid"
if (Test-Path $clsidKey) {
  Remove-Item -Path $clsidKey -Recurse -Force
}

$extensions = @(
  ".psd", ".psb", ".ai", ".eps", ".pdf", ".svg", ".svgz",
  ".webp", ".avif", ".heic", ".heif", ".jfif", ".jpe", ".jxl",
  ".tif", ".tiff", ".tga", ".ico", ".cur", ".bmp",
  ".cr2", ".cr3", ".nef", ".arw", ".dng", ".orf", ".rw2", ".raf", ".pef"
)
foreach ($ext in $extensions) {
  foreach ($base in @("HKCU:\Software\Classes\$ext", "HKCU:\Software\Classes\SystemFileAssociations\$ext")) {
    $extShellEx = "$base\ShellEx\$thumbHandlerGuid"
    if (Test-Path $extShellEx) {
      $val = (Get-ItemProperty -Path $extShellEx -ErrorAction SilentlyContinue)."(default)"
      if ($val -eq $clsid) {
        Remove-Item -Path $extShellEx -Recurse -Force
      }
    }
  }
}

# Remove any HKCU ProgId ShellEx bindings pointing to our CLSID
Get-ChildItem "HKCU:\Software\Classes" -ErrorAction SilentlyContinue | ForEach-Object {
  $p = Join-Path $_.PSPath "ShellEx\$thumbHandlerGuid"
  if (Test-Path $p) {
    $val = (Get-ItemProperty -Path $p -ErrorAction SilentlyContinue)."(default)"
    if ($val -eq $clsid) {
      Remove-Item -Path $p -Recurse -Force
    }
  }
}

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class ShellNotifyUnreg {
  [DllImport("shell32.dll")]
  public static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@
[ShellNotifyUnreg]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)

Write-Output "已卸载小智看图的资源管理器缩略图扩展。"
