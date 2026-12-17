# ==========================================================================
#  无名杀 启动器辅助脚本：统计 dist 产物（文件数 / 总大小 / 构建时间）
#  --------------------------------------------------------------------------
#  用法：
#    powershell -NoProfile -ExecutionPolicy Bypass -File tools\dist-info.ps1 `
#        -Path "D:\deepseek project\无名杀\noname\dist"
#  退出码：0 = 目录存在；1 = 目录不存在（bat 会提示需要先构建）
# ==========================================================================
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Path
)

$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

if (-not (Test-Path -LiteralPath $Path)) {
    Write-Host "[产物] 目录不存在：$Path"
    exit 1
}

$files = Get-ChildItem -LiteralPath $Path -Recurse -File -Force
$count = @($files).Count
$bytes = 0
foreach ($f in $files) { $bytes += $f.Length }
$mb = $bytes / 1MB

$indexFile = Join-Path $Path 'index.html'
$indexState = if (Test-Path -LiteralPath $indexFile) { '存在' } else { '缺失（可能构建不完整）' }

Write-Host ("[产物] 目录：{0}" -f $Path)
Write-Host ("[产物] 文件：{0} 个，合计 {1:N1} MB" -f $count, $mb)
Write-Host ("[产物] index.html：{0}" -f $indexState)

exit 0
