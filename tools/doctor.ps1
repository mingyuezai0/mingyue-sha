# ==========================================================================
#  无名杀 启动器辅助脚本：环境体检 doctor
#  --------------------------------------------------------------------------
#  用法（由 启动无名杀.bat doctor 调用，也可手工执行）：
#    powershell -NoProfile -ExecutionPolicy Bypass -File tools\doctor.ps1 `
#        -RepoPath "D:\deepseek project\无名杀\noname" -Ports "8081,8089"
#  --------------------------------------------------------------------------
#  特点：完全只读。不安装依赖、不构建、不启动服务、不结束任何进程。
#        即使 noname\node_modules 还没装好（首次运行前），本脚本也能正常出结果。
#  退出码：0 = 打印完毕；1 = 脚本自身出错
# ==========================================================================
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$RepoPath,
    [string]$Ports = '8081,8089',
    [string]$Urls = ''
)

$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$repoFull = [System.IO.Path]::GetFullPath($RepoPath)
$distFull = Join-Path $repoFull 'dist'
$nodeModules = Join-Path $repoFull 'node_modules'

# ---------- 端口状态：端口 -> 监听 PID ----------
function Get-ListenerMap {
    $map = @{}
    $netstat = & "$env:SystemRoot\System32\netstat.exe" -ano 2>$null
    foreach ($line in $netstat) {
        if ($line -match '^\s*TCP(?:v6)?\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$') {
            $map[[int]$Matches[1]] = [int]$Matches[2]
        }
    }
    return $map
}

# ---------- 一、运行环境 ----------
Write-Host '---------- 1. 运行环境 ----------'

$nodeOk = $false
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCmd) {
    $nodeOk = $true
    $nodeVer = ''
    try { $nodeVer = (& node -v) 2>$null } catch { $nodeVer = '版本读取失败' }
    Write-Host ("  node.js  ：{0}    位置：{1}" -f $nodeVer, $nodeCmd.Source)
} else {
    Write-Host '  node.js  ：未在 PATH 中找到 —— 需要安装 Node.js LTS（22.12 以上）'
}

$pnpmOk = $false
$pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue
if ($pnpmCmd) {
    $pnpmOk = $true
    $pnpmVer = ''
    try { $pnpmVer = (& pnpm -v) 2>$null } catch { $pnpmVer = '版本读取失败' }
    Write-Host ("  pnpm     ：{0}    位置：{1}" -f $pnpmVer, $pnpmCmd.Source)
} else {
    Write-Host '  pnpm     ：未在 PATH 中找到 —— 安装：npm i -g pnpm'
}

$psVer = $PSVersionTable.PSVersion
Write-Host ("  PowerShell：{0}（本脚本依赖 5.1 及以上）" -f $psVer)

# ---------- 二、目录与依赖 ----------
Write-Host ''
Write-Host '---------- 2. 目录与产物 ----------'

if (Test-Path -LiteralPath $repoFull) {
    Write-Host ("  仓库目录        ：{0}  [存在]" -f $repoFull)
} else {
    Write-Host ("  仓库目录        ：{0}  [缺失]" -f $repoFull)
}

$pkgJson = Join-Path $repoFull 'package.json'
if (Test-Path -LiteralPath $pkgJson) {
    Write-Host '  package.json    ：存在'
} else {
    Write-Host '  package.json    ：缺失（仓库不完整？）'
}

if (Test-Path -LiteralPath $nodeModules) {
    # 只数一级目录，避免在大仓库里遍历几万个文件
    $topCount = @(Get-ChildItem -LiteralPath $nodeModules -Force -ErrorAction SilentlyContinue).Count
    $hasPnpmStore = Test-Path -LiteralPath (Join-Path $nodeModules '.pnpm')
    $state = if ($hasPnpmStore) { '存在（含 .pnpm 存储，看起来完整）' } else { '存在，但缺少 .pnpm 存储（可能安装不全）' }
    Write-Host ("  node_modules    ：{0}；顶层条目 {1} 个" -f $state, $topCount)
} else {
    Write-Host '  node_modules    ：不存在 —— 首次启动会自动 pnpm install（npmmirror 镜像）'
}

$distIndex = Join-Path $distFull 'index.html'
if (Test-Path -LiteralPath $distIndex) {
    $distFiles = @(Get-ChildItem -LiteralPath $distFull -Recurse -File -Force -ErrorAction SilentlyContinue)
    $distBytes = 0
    foreach ($f in $distFiles) { $distBytes += $f.Length }
    Write-Host ("  dist            ：存在，{0} 个文件，{1:N1} MB，index.html 正常" -f $distFiles.Count, ($distBytes / 1MB))
} elseif (Test-Path -LiteralPath $distFull) {
    Write-Host '  dist            ：目录存在但缺少 index.html —— 构建可能未完成，建议重新构建'
} else {
    Write-Host '  dist            ：不存在 —— 菜单 [2] 构建并预览 / [3] 仅重新构建'
}

# ---------- 三、端口占用 ----------
Write-Host ''
Write-Host '---------- 3. 端口占用 ----------'

$listenerMap = Get-ListenerMap
$portNames = @{
    8081 = 'vite 开发服务（pnpm dev）'
    8089 = '静态文件服务（pnpm serve）'
}

$busyPorts = @()
foreach ($piece in ($Ports -split ',')) {
    $t = $piece.Trim()
    if ($t -eq '') { continue }
    $port = [int]$t
    $label = $portNames[$port]
    if (-not $label) { $label = '自定义端口' }

    if ($listenerMap.ContainsKey($port)) {
        $busyPorts += $port
        $ownerPid = $listenerMap[$port]
        $procName = '未知'
        $p = Get-Process -Id $ownerPid -ErrorAction SilentlyContinue
        if ($p) { $procName = $p.ProcessName }
        Write-Host ("  {0}（{1}）：占用中   PID={2}  ({3})" -f $port, $label, $ownerPid, $procName)
    } else {
        Write-Host ("  {0}（{1}）：空闲" -f $port, $label)
    }
}

if ($Urls -ne '') {
    Write-Host ''
    Write-Host ("  URL 备忘        ：{0}" -f $Urls)
}

# ---------- 四、结论 ----------
Write-Host ''
Write-Host '---------- 4. 结论与建议 ----------'

$advice = @()
if (-not $nodeOk) { $advice += '先安装 Node.js LTS（https://nodejs.org/），装完新开窗口再运行本脚本。' }
if (-not $pnpmOk) { $advice += '安装 pnpm：npm i -g pnpm。' }
if (-not (Test-Path -LiteralPath $nodeModules)) { $advice += '依赖还没装：直接运行本脚本任一模式，会自动 pnpm install（需要几分钟）。' }
if ($nodeOk -and $pnpmOk -and -not (Test-Path -LiteralPath $distIndex)) { $advice += 'dist 还没构建：先用菜单 [1] 开发模式调试，或 [2] 构建并预览。' }
if ($busyPorts.Count -gt 0) { $advice += ("端口 {0} 已被占用：多半是上一次的服务窗口没关；关掉旧窗口或重跑后由脚本定向清理。" -f ($busyPorts -join '、')) }

if ($advice.Count -eq 0) {
    Write-Host '  一切就绪：可以双击 启动无名杀.bat 选择 [1] 开发模式开始改武将 / 模式。'
} else {
    foreach ($a in $advice) { Write-Host ("  - {0}" -f $a) }
}

Write-Host ''
Write-Host '（doctor 只读：未安装依赖、未构建、未启动服务、未结束任何进程）'
exit 0
