$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$clsid = "{A7E4C910-5B32-4F8A-9C1D-8E2F4A6B1024}"
$thumbHandlerGuid = "{e357fccd-a995-4576-b01f-234630154e96}"

$clsidKey = "HKCU:\Software\Classes\CLSID\$clsid"
if (Test-Path $clsidKey) {
  Remove-Item -Path $clsidKey -Recurse -Force
}

$extensions = @(".psd", ".psb", ".ai", ".pdf", ".svg", ".webp", ".heic", ".heif", ".tif", ".tiff", ".avif", ".tga")
foreach ($ext in $extensions) {
  $extShellEx = "HKCU:\Software\Classes\$ext\ShellEx\$thumbHandlerGuid"
  if (Test-Path $extShellEx) {
    $val = (Get-ItemProperty -Path $extShellEx -ErrorAction SilentlyContinue)."(default)"
    if ($val -eq $clsid) {
      Remove-Item -Path $extShellEx -Recurse -Force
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
