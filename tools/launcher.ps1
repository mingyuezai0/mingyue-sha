# 明月杀一键启动器。构建客户端并在本地预览。
$ErrorActionPreference = 'Continue'
try {
    # 与 .bat 壳里的 chcp 65001 对齐，保证中文输出不乱码
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    $OutputEncoding = [System.Text.Encoding]::UTF8
} catch { }

# ---------- 一、路径与常量 ----------
$Tools = Split-Path -Parent $MyInvocation.MyCommand.Path      # ...\无名杀\tools
$Root = Split-Path -Parent $Tools                              # ...\无名杀
$Repo = Join-Path $Root 'noname'
$Dist = Join-Path $Repo 'dist'
$UrlServe = 'http://127.0.0.1:8089/'
$Registry = 'https://registry.npmmirror.com'
$NoPause = -not [string]::IsNullOrEmpty($env:NONAME_NO_PAUSE)

# ---------- 二、国内镜像（仅本进程与子进程生效） ----------
$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
$env:npm_config_registry = $Registry

# ---------- 三、输出辅助 ----------
function Write-TitleBar {
    param([string]$Text)
    Write-Host ''
    Write-Host ' ==========================================================' -ForegroundColor DarkCyan
    Write-Host ("   明月杀 一键启动器 :: {0}" -f $Text) -ForegroundColor Cyan
    Write-Host ("   仓库：{0}" -f $Repo) -ForegroundColor DarkGray
    Write-Host ("   时间：{0}" -f (Get-Date -Format 'yyyy/MM/dd HH:mm:ss')) -ForegroundColor DarkGray
    Write-Host ' ==========================================================' -ForegroundColor DarkCyan
    Write-Host ''
}

function Write-Step { param([string]$Text) Write-Host $Text }
function Write-Ok { param([string]$Text) Write-Host $Text -ForegroundColor Green }
function Write-Warn { param([string]$Text) Write-Host $Text -ForegroundColor Yellow }
function Write-Err { param([string]$Text) Write-Host $Text -ForegroundColor Red }

# 失败收尾：中文原因 + 常见处理办法 + pause（自动化可设 NONAME_NO_PAUSE=1 跳过）
function Show-Failure {
    param([string]$Reason)
    Write-Host ''
    Write-Err ("[失败] " + $Reason)
    Write-Host ''
    Write-Host ' 常见处理办法：'
    Write-Host '   1) 确认已装 Node.js（22.12 以上）与 pnpm：npm i -g pnpm'
    Write-Host ("   2) 网络不畅时先设镜像：pnpm config set registry {0}" -f $Registry)
    Write-Host '   3) 依赖疑似残缺：删除 noname\node_modules 后重跑本脚本自动重装'
    Write-Host ''
    return 1
}

function Wait-Exit {
    if ($NoPause) {
        Write-Host '（已设置 NONAME_NO_PAUSE=1，跳过 pause）' -ForegroundColor DarkGray
        return
    }
    # 输入被重定向（管道 / 自动化）时没人能按回车，直接返回，避免脚本挂死
    if ([Console]::IsInputRedirected) {
        Write-Host '（检测到输入被重定向，跳过 pause）' -ForegroundColor DarkGray
        return
    }
    try {
        Write-Host ''
        Read-Host '按回车键关闭本窗口' | Out-Null
    } catch {
        Start-Sleep -Seconds 3
    }
}

# ---------- 四、环境自检 / 依赖安装 / 构建 ----------
function Test-Environment {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if (-not $nodeCmd) {
        Write-Err '[错误] 未找到 Node.js：PATH 中没有 node.exe'
        Write-Host '       请安装 Node.js LTS（项目要求 22.12 及以上）：https://nodejs.org/'
        Write-Host '       安装后务必新开一个命令行窗口，再重新运行本脚本。'
        return $false
    }
    $pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue
    if (-not $pnpmCmd) {
        Write-Err '[错误] 未找到 pnpm：PATH 中没有 pnpm.cmd'
        Write-Host '       安装命令：npm i -g pnpm'
        Write-Host '       安装后重新运行本脚本即可。'
        return $false
    }
    if (-not (Test-Path -LiteralPath (Join-Path $Repo 'package.json'))) {
        Write-Err ('[错误] 未找到仓库入口：{0}\package.json' -f $Repo)
        Write-Host '       请确认 noname 仓库位于本脚本同级的 noname 目录下。'
        return $false
    }
    $nodeVer = ''
    try { $nodeVer = (& node -v) 2>$null } catch { $nodeVer = '版本读取失败' }
    $pnpmVer = ''
    try { $pnpmVer = (& pnpm -v) 2>$null } catch { $pnpmVer = '版本读取失败' }
    Write-Step ("[环境] node {0}    pnpm {1}" -f $nodeVer, $pnpmVer)
    Write-Step ("[环境] 仓库 {0}" -f $Repo)
    return $true
}

function Invoke-DepsEnsure {
    $nm = Join-Path $Repo 'node_modules'
    if (Test-Path -LiteralPath $nm) {
        Write-Step '[环境] 依赖目录已存在，跳过安装：noname\node_modules'
        if (-not (Test-Path -LiteralPath (Join-Path $nm '.pnpm'))) {
            Write-Warn '[提示] 但未发现 node_modules\.pnpm，可能是残缺安装；'
            Write-Warn '       若后续命令报模块缺失，请删除 noname\node_modules 后重跑本脚本。'
        }
        return $true
    }
    Write-Step '[环境] 未检测到依赖目录 noname\node_modules，开始首次安装（约需数分钟）。'
    Write-Step ("[环境] registry = {0}" -f $Registry)
    Write-Step ("[环境] ELECTRON_MIRROR = {0}" -f $env:ELECTRON_MIRROR)
    Push-Location $Repo
    try {
        & cmd /c ("pnpm install --registry=" + $Registry)
        $rc = $LASTEXITCODE
    } finally { Pop-Location }
    if ($rc -ne 0) {
        Write-Host ''
        Write-Err ("[错误] 依赖安装失败（退出码 {0}）。" -f $rc)
        Write-Host '       可手动重试，命令如下：'
        Write-Host ('           cd /d "{0}"' -f $Repo)
        Write-Host ('           set ELECTRON_MIRROR={0}' -f $env:ELECTRON_MIRROR)
        Write-Host ('           pnpm install --registry={0}' -f $Registry)
        return $false
    }
    if (-not (Test-Path -LiteralPath $nm)) {
        Write-Err '[错误] 安装命令已结束，但 node_modules 仍未生成；'
        Write-Host '       请检查磁盘剩余空间、网络代理与杀毒软件拦截情况。'
        return $false
    }
    Write-Ok '[环境] 依赖安装完成。'
    return $true
}

function Invoke-BuildStep {
    Sync-PoolSnapshot -From $Dist -To (Join-Path $Repo 'apps\core') -Quiet
    Write-Step '[构建] 执行 pnpm build（全量构建，通常 1-5 分钟，请勿关闭窗口）……'
    Push-Location $Repo
    try {
        & cmd /c 'pnpm build' | Out-Host
        $rc = $LASTEXITCODE
    } finally { Pop-Location }
    if ($rc -ne 0) {
        Write-Host ''
        Write-Err ("[错误] 构建失败（退出码 {0}）。" -f $rc)
        Write-Host '       请向上滚动查看 TypeScript / vite 的红色报错行，修好后重跑本脚本。'
        return $false
    }
    if (-not (Test-Path -LiteralPath (Join-Path $Dist 'index.html'))) {
        Write-Err ('[错误] 构建命令返回成功，但没有找到 {0}\index.html' -f $Dist)
        Write-Host '       请检查 pnpm build 日志是否真的完成了“合并打包结果”这一步。'
        return $false
    }
    Write-Ok '[构建] 完成。'
    Sync-PoolSnapshot -From (Join-Path $Repo 'apps\core') -To $Dist -Quiet
    return $true
}

# ---------- 四·五、辅助：武将池快照在 apps\core 与 dist 之间同步 ----------
# 说明：@noname/fs 的文件接口以 --dirname 为根。
#   dev（8081）：root = apps\core  → 快照写在 apps\core\userdata\character_pool.json
#   serve（8089）：root = dist     → 快照写在 dist\userdata\character_pool.json
# 因此在「构建后」和「预览前后」各同步一次，两种打开方式就能共享同一份武将池。
function Sync-PoolSnapshot {
    param([string]$From, [string]$To, [switch]$Quiet)
    $src = Join-Path $From 'userdata\character_pool.json'
    if (-not (Test-Path -LiteralPath $src)) { return }
    $dstDir = Join-Path $To 'userdata'
    $dst = Join-Path $dstDir 'character_pool.json'
    try {
        if ((Test-Path -LiteralPath $dst) -and ((Get-Item -LiteralPath $dst).LastWriteTime -gt (Get-Item -LiteralPath $src).LastWriteTime)) { return }
        if (-not (Test-Path -LiteralPath $dstDir)) { New-Item -ItemType Directory -Path $dstDir -Force | Out-Null }
        Copy-Item -LiteralPath $src -Destination $dst -Force
        if (-not $Quiet) { Write-Step ('[武将池] 已同步：{0} → {1}' -f $src, $dst) }
    } catch {
        if (-not $Quiet) { Write-Warn ('[武将池] 同步失败（不影响启动）：' + $_.Exception.Message) }
    }
}

# ---------- 五、辅助：端口提示 / 产物统计 / 就绪探测 / 定向清理 ----------
function Show-PortHint {
    param([int]$Port)
    $checker = Join-Path $Tools 'port-check.ps1'
    if (-not (Test-Path -LiteralPath $checker)) { return }
    & $checker -Ports ([string]$Port) -Quiet | Out-Host
    if ($LASTEXITCODE -eq 2) {
        Write-Warn ("[提示] 端口 {0} 已被占用，可能已有一份服务在运行。" -f $Port)
        Write-Warn '       - 若是旧窗口留下的明月杀服务：建议先关掉旧窗口，或运行 doctor 查看占用进程；'
        Write-Warn '       - 若是别的程序：vite 会自动改用 8082 等端口，静态服务则会直接启动失败。'
    }
}

function Show-DistInfo {
    $info = Join-Path $Tools 'dist-info.ps1'
    if (-not (Test-Path -LiteralPath $info)) { return }
    & $info -Path $Dist | Out-Host
}

# 就绪探测：独立进程，轮询 URL，成功后打开唯一一个标签页
function Start-UrlWaiter {
    param([string]$Url, [int]$TimeoutSec)
    $waiter = Join-Path $Tools 'wait-open.ps1'
    if (-not (Test-Path -LiteralPath $waiter)) {
        Write-Warn '[提示] 未找到 tools\wait-open.ps1，“就绪后自动打开浏览器”将不可用（不影响启动）。'
        return $null
    }
    try {
        # 注意：Start-Process 的 -ArgumentList 传数组时只做空格拼接、不会给路径加引号，
        # 而本目录路径含中文和空格（D:\deepseek project\无名杀\tools），必须自己加双引号，
        # 否则 powershell 会收到 -File D:\deepseek 这种被截断的路径而直接报错。
        $argLine = '-NoProfile -ExecutionPolicy Bypass -File "{0}" -Url "{1}" -TimeoutSec {2}' -f $waiter, $Url, $TimeoutSec
        return Start-Process -FilePath 'powershell.exe' -ArgumentList $argLine -WindowStyle Hidden -PassThru
    } catch {
        Write-Warn '[提示] 启动就绪探测失败，可等日志里的地址出现后手动打开浏览器。'
        return $null
    }
}

function Invoke-Cleanup {
    $stopper = Join-Path $Tools 'stop-noname.ps1'
    if (-not (Test-Path -LiteralPath $stopper)) { return }
    Write-Step '[清理] 检查是否有残留子进程……'
    & $stopper -RepoPath $Repo -Ports '8089' | Out-Host
}

# ---------- 六、各模式 ----------
function Invoke-ServeDist {
    Show-PortHint 8089
    Write-Step ('[运行] @noname/fs dev --dirname=../../dist --server  →  {0}  （静态托管 {1}）' -f $UrlServe, $Dist)
    Write-Step '[提示] 已加 --server 关掉服务自带的自动开页，只打开 1 个标签页'
    Write-Step '[停止] 在本窗口按 Ctrl+C，或直接关闭本窗口（会一并结束子进程）'
    Write-Host ''

    $rc = 0
    Push-Location $Repo
    try {
        # 预览前把 dev 侧最新武将池带进 dist，预览时改动的武将池在退出后再带回 apps\core
        Sync-PoolSnapshot -From (Join-Path $Repo 'apps\core') -To $Dist -Quiet
        $null = Start-UrlWaiter -Url $UrlServe -TimeoutSec 180
        & cmd /c 'pnpm -F @noname/fs dev --dirname=../../dist --server' | Out-Host
        $rc = $LASTEXITCODE
    } finally {
        Pop-Location
        Invoke-Cleanup
        Sync-PoolSnapshot -From $Dist -To (Join-Path $Repo 'apps\core') -Quiet
    }

    Write-Host ''
    if ($rc -ne 0) { Write-Warn ('[警告] 静态服务以非零状态退出（退出码 {0}），请查看上方日志。' -f $rc) }
    return $rc
}

function Invoke-BuildAndServe {
    Write-TitleBar '构建并本地预览'
    if (-not (Test-Environment)) { return (Show-Failure '环境自检未通过，请按上方提示补齐 Node.js / pnpm 后重试。') }
    if (-not (Invoke-DepsEnsure)) { return (Show-Failure '依赖安装失败，请检查网络或代理后重新运行本脚本（会自动重试安装）。') }

    if (-not (Invoke-BuildStep)) { return (Show-Failure '构建失败，请查看上方的构建日志。') }
    Show-DistInfo
    return (Invoke-ServeDist)
}

try {
    $code = Invoke-BuildAndServe
} catch {
    Write-Err $_.Exception.Message
    $code = 1
}
if ($code -ne 0) { Wait-Exit }
exit $code
