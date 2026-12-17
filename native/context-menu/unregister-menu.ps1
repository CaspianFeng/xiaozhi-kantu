$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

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
  if (Test-Path $menuRoot) {
    Remove-Item -Path $menuRoot -Recurse -Force
  }
}

Write-Output "已卸载 Windows 资源管理器右键快捷菜单。"
