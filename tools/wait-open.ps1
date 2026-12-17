# ==========================================================================
#  无名杀 启动器辅助脚本：等待本地服务就绪，然后打开默认浏览器
#  --------------------------------------------------------------------------
#  用法（由 启动无名杀.bat 在后台调用，一般无需手工执行）：
#    powershell -NoProfile -ExecutionPolicy Bypass -File tools\wait-open.ps1 `
#        -Url "http://127.0.0.1:8081/" -TimeoutSec 300
#  可选：
#    -NoOpen          只探测不打开浏览器
#  退出码：
#    0 = 服务已就绪（并已尝试打开浏览器）
#    1 = 超时仍未就绪（主窗口会打印提示，不阻塞服务本身）
#  --------------------------------------------------------------------------
#  为什么用 HttpWebRequest 而不是 Invoke-WebRequest：
#    PS 5.1 的 Invoke-WebRequest 会带上系统/IE 代理设置，本机 127.0.0.1 一旦
#    被代理接管就永远探测失败；这里显式把 Proxy 置空，绕开代理直连本地端口。
# ==========================================================================
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Url,
    [int]$TimeoutSec = 300,
    [switch]$NoOpen
)

$ErrorActionPreference = 'SilentlyContinue'
# 与父窗口的 chcp 65001 对齐，避免中文输出在控制台变成乱码
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

# 单次 HTTP 探测：返回状态码，0 表示连不上（服务还没起来）
function Test-HttpOnce {
    param([string]$Target)

    try {
        $req = [System.Net.HttpWebRequest]::Create($Target)
        $req.Proxy = $null
        $req.Timeout = 3000
        $req.ReadWriteTimeout = 3000
        $req.Method = 'GET'
        $req.UserAgent = 'noname-launcher'
        $req.AllowAutoRedirect = $true
        $resp = $req.GetResponse()
        $code = [int]$resp.StatusCode
        $resp.Close()
        return $code
    } catch [System.Net.WebException] {
        # 能拿到 Response 说明端口已经通了（例如 302 跳转 /index.html）
        $r = $_.Exception.Response
        if ($r) { return [int]$r.StatusCode }
        return 0
    } catch {
        return 0
    }
}

$deadline = (Get-Date).AddSeconds($TimeoutSec)
Write-Host ("[探测] 等待服务就绪：{0}（最多 {1} 秒）" -f $Url, $TimeoutSec)

$ready = $false
while ((Get-Date) -lt $deadline) {
    if ((Test-HttpOnce -Target $Url) -gt 0) {
        $ready = $true
        break
    }
    Start-Sleep -Milliseconds 800
}

if ($ready) {
    Write-Host "[就绪] 服务已可访问：$Url"
    if (-not $NoOpen) {
        # 用默认浏览器打开；失败也不影响服务本身
        try { Start-Process $Url | Out-Null } catch { Write-Host "[提示] 自动打开浏览器失败，请手动访问上面的地址。" }
    }
    exit 0
}

Write-Host ("[超时] {0} 秒内没有等到 {1} 响应，请查看主窗口日志是否有报错。" -f $TimeoutSec, $Url)
exit 1
