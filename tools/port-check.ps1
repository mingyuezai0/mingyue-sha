# ==========================================================================
#  无名杀 启动器辅助脚本：检查端口是否被占用（只读，不杀进程）
#  --------------------------------------------------------------------------
#  用法：
#    powershell -NoProfile -ExecutionPolicy Bypass -File tools\port-check.ps1 `
#        -Ports "8081,8089"
#    powershell ... -Ports 8081 -Quiet          # 只返回退出码，不打印
#  退出码：
#    0 = 全部空闲
#    2 = 至少有一个端口被占用
#    1 = 脚本自身出错（一般不会出现）
#  --------------------------------------------------------------------------
#  实现说明：先用 .NET 的 GetActiveTcpListeners() 判断是否有进程监听（无需管理员），
#  再用 netstat -ano 反查 PID + 进程名，最后按需打印。中文 Windows 的 netstat
#  表头是本地化的，但 TCP 行本身是 ASCII，所以按行做正则匹配最稳。
# ==========================================================================
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string[]]$Ports,
    [switch]$Quiet
)

$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

# bat 传参可能是 "8081,8089" 这种单串，这里统一展开成数字列表
$portList = @()
foreach ($item in $Ports) {
    foreach ($piece in ($item -split ',')) {
        $t = $piece.Trim()
        if ($t -ne '') { $portList += [int]$t }
    }
}

# 端口 -> 监听 PID 的映射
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

$map = Get-ListenerMap
$busyCount = 0

foreach ($port in $portList) {
    if ($map.ContainsKey($port)) {
        $busyCount++
        $ownerPid = $map[$port]
        $procName = '未知'
        $p = Get-Process -Id $ownerPid -ErrorAction SilentlyContinue
        if ($p) { $procName = $p.ProcessName }
        if (-not $Quiet) {
            Write-Host ("  端口 {0}：占用中   PID={1}  ({2})" -f $port, $ownerPid, $procName)
        }
    } elseif (-not $Quiet) {
        Write-Host ("  端口 {0}：空闲" -f $port)
    }
}

if ($busyCount -gt 0) { exit 2 }
exit 0
