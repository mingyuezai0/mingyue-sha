# ==========================================================================
#  无名杀 启动器辅助脚本：定向清理残留进程（收尾兜底）
#  --------------------------------------------------------------------------
#  用法（由 启动无名杀.bat 在服务退出后调用，一般无需手工执行）：
#    powershell -NoProfile -ExecutionPolicy Bypass -File tools\stop-noname.ps1 `
#        -RepoPath "D:\deepseek project\无名杀\noname" -Ports "8081,8089"
#  可选：
#    -WhatIfOnly     只列出将要结束的进程，不真的结束（排查用）
#  退出码：始终为 0（清理失败不影响主流程，只打印提示）
#  --------------------------------------------------------------------------
#  为什么不用 taskkill /F /IM node.exe：
#    那会把本机所有 Node 进程（其它项目 dev server、编辑器语言服务、脚本工具）
#    一起杀掉，属于典型的"清理一时爽，重建火葬场"。
#  本脚本只命两类进程：
#    1) 监听 8081 / 8089 的进程（正是本启动器拉起的 vite 与文件服务）；
#       为降低误杀风险，只对 node / cmd / pwsh / powershell 这几类进程动手，
#       遇到别的程序监听这两个端口时只提示、不结束。
#    2) 命令行字符串里包含本仓库绝对路径的进程（pnpm / tsx / vite 包装层）。
#       自身与自身祖先进程永远不会被结束。
# ==========================================================================
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$RepoPath,
    [string[]]$Ports = @('8081', '8089'),
    [switch]$WhatIfOnly
)

$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

# 仓库路径归一化，并做正则转义（路径里有空格和中文，必须按字面匹配）
$repoFull = [System.IO.Path]::GetFullPath($RepoPath)
$repoFull = $repoFull.TrimEnd('\')
$repoPattern = [regex]::Escape($repoFull)

$portList = @()
foreach ($item in $Ports) {
    foreach ($piece in ($item -split ',')) {
        $t = $piece.Trim()
        if ($t -ne '') { $portList += [int]$t }
    }
}

# ---------- 保护自身与祖先进程：绝不会被结束 ----------
$protect = New-Object 'System.Collections.Generic.HashSet[int]'
$cursor = $PID
$guard = 0
while ($cursor -gt 0 -and $guard -lt 32) {
    [void]$protect.Add([int]$cursor)
    $parent = (Get-CimInstance Win32_Process -Filter "ProcessId=$cursor" -ErrorAction SilentlyContinue).ParentProcessId
    if (-not $parent) { break }
    $cursor = [int]$parent
    $guard++
}

# ---------- 端口 -> 监听 PID ----------
$listenerMap = @{}
$netstat = & "$env:SystemRoot\System32\netstat.exe" -ano 2>$null
foreach ($line in $netstat) {
    if ($line -match '^\s*TCP(?:v6)?\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$') {
        $listenerMap[[int]$Matches[1]] = [int]$Matches[2]
    }
}

# 允许被"按端口"结束的进程名白名单（都是本启动器链路上的东西）
$safeNames = @('node', 'cmd', 'pwsh', 'powershell', 'conhost', 'pnpm')

$targets = @()

# 1) 按端口命中
foreach ($port in $portList) {
    if (-not $listenerMap.ContainsKey($port)) { continue }
    $ownerPid = $listenerMap[$port]
    if ($protect.Contains([int]$ownerPid)) { continue }
    $proc = Get-Process -Id $ownerPid -ErrorAction SilentlyContinue
    if (-not $proc) { continue }
    if ($safeNames -notcontains $proc.ProcessName.ToLower()) {
        Write-Host ("[清理] 端口 {0} 被 {1} (PID={2}) 占用，不是 Node 相关进程，已跳过不动。" -f $port, $proc.ProcessName, $ownerPid)
        continue
    }
    $targets += [pscustomobject]@{ Id = $ownerPid; Name = $proc.ProcessName; Why = "端口 $port" }
}

# 2) 按命令行路径命中（pnpm / tsx / vite 的包装进程）
$allProcs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue
foreach ($p in $allProcs) {
    if (-not $p.CommandLine) { continue }
    if (-not ($p.CommandLine -imatch $repoPattern)) { continue }
    $procId = [int]$p.ProcessId
    if ($protect.Contains($procId)) { continue }
    if ($targets | Where-Object { $_.Id -eq $procId }) { continue }
    $name = $p.Name
    if ($name) { $name = $name -replace '\.exe$', '' }
    $targets += [pscustomobject]@{ Id = $procId; Name = $name; Why = '命令行指向本仓库' }
}

if (@($targets).Count -eq 0) {
    Write-Host "[清理] 没有发现残留进程，环境干净。"
    exit 0
}

foreach ($t in $targets) {
    if ($WhatIfOnly) {
        Write-Host ("[清理] 将结束：{0} (PID={1}) —— {2}" -f $t.Name, $t.Id, $t.Why)
        continue
    }
    Write-Host ("[清理] 结束：{0} (PID={1}) —— {2}" -f $t.Name, $t.Id, $t.Why)
    # /T 连同子进程一起结束（vite 下面还挂着 esbuild 等子进程）
    & "$env:SystemRoot\System32\taskkill.exe" /PID $t.Id /T /F 2>$null | Out-Null
    if (-not $?) {
        Stop-Process -Id $t.Id -Force -ErrorAction SilentlyContinue
    }
}

Write-Host "[清理] 完成。"
exit 0
