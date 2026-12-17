param(
  [string]$ExePath = "",
  [string]$IconPath = ""
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$appRoot = Split-Path -Parent (Split-Path -Parent $scriptDir)
$launcherExe = if ($ExePath -and (Test-Path $ExePath)) { $ExePath } else { Join-Path $appRoot "小智看图.exe" }
$iconPath = if ($IconPath -and (Test-Path $IconPath)) { $IconPath } else { Join-Path $appRoot "assets\app-icon.ico" }

if (-not (Test-Path $launcherExe)) {
  throw "未找到启动器: $launcherExe"
}

$targets = @(
  "HKCU:\Software\Classes\SystemFileAssociations\image\shell\KantuProMenu",
  "HKCU:\Software\Classes\SystemFileAssociations\.psd\shell\KantuProMenu",
  "HKCU:\Software\Classes\SystemFileAssociations\.psb\shell\KantuProMenu",
  "HKCU:\Software\Classes\SystemFileAssociations\.ai\shell\KantuProMenu",
  "HKCU:\Software\Classes\SystemFileAssociations\.pdf\shell\KantuProMenu",
  "HKCU:\Software\Classes\SystemFileAssociations\.svg\shell\KantuProMenu",
  "HKCU:\Software\Classes\SystemFileAssociations\.webp\shell\KantuProMenu",
  "HKCU:\Software\Classes\SystemFileAssociations\.heic\shell\KantuProMenu",
  "HKCU:\Software\Classes\SystemFileAssociations\.tif\shell\KantuProMenu",
  "HKCU:\Software\Classes\SystemFileAssociations\.tiff\shell\KantuProMenu"
)

foreach ($menuRoot in $targets) {
  New-Item -Path $menuRoot -Force | Out-Null
  Set-ItemProperty -Path $menuRoot -Name "MUIVerb" -Value "小智看图"
  Set-ItemProperty -Path $menuRoot -Name "Icon" -Value "`"$iconPath`",0"
  Set-ItemProperty -Path $menuRoot -Name "SubCommands" -Value ""

  $subItems = @(
    @{ Key = "01_open";      Label = "使用 小智看图 打开";          Cmd = "`"$launcherExe`" `"%1`"" },
    @{ Key = "02_convert";   Label = "格式转换 / 压体积";           Cmd = "`"$launcherExe`" `"%1`" --action convert" },
    @{ Key = "03_watermark"; Label = "添加防盗水印";                Cmd = "`"$launcherExe`" `"%1`" --action watermark" },
    @{ Key = "04_ocr";       Label = "提取图中文字 (OCR)";          Cmd = "`"$launcherExe`" `"%1`" --action ocr" }
  )

  foreach ($item in $subItems) {
    $subKey = "$menuRoot\shell\$($item.Key)"
    New-Item -Path "$subKey\command" -Force | Out-Null
    Set-ItemProperty -Path $subKey -Name "MUIVerb" -Value $item.Label
    Set-ItemProperty -Path "$subKey\command" -Name "(default)" -Value $item.Cmd
  }
}

Write-Output "已成功注册 Windows 资源管理器右键快捷菜单「小智看图」！"
