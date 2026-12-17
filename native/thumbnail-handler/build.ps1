$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$csFile = Join-Path $scriptDir "KantuThumbnailHandler.cs"
$dllFile = Join-Path $scriptDir "KantuThumbnailHandler.dll"
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"

if (-not (Test-Path $csc)) {
  throw "未找到 64 位 .NET Framework 编译器: $csc"
}

Write-Output "正在编译 Windows 资源管理器 64 位缩略图扩展 DLL..."
& $csc /target:library /platform:x64 /optimize+ /nologo /out:$dllFile /reference:System.Drawing.dll $csFile
if ($LASTEXITCODE -ne 0) {
  throw "C# 缩略图扩展编译失败 (ExitCode=$LASTEXITCODE)"
}

# Write runtime config so dllhost.exe knows exact node.exe & render-thumb.cjs paths
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$nodePath = if ($nodeCmd) { $nodeCmd.Source } else { "node.exe" }
$renderScript = Join-Path $scriptDir "render-thumb.cjs"
$cfgFile = Join-Path $scriptDir "handler-config.txt"
Set-Content -Path $cfgFile -Value @($nodePath, $renderScript) -Encoding UTF8

Write-Output "编译成功: $dllFile"
