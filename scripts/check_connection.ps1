# Kiem tra duong mang tu may nay toi Central Server (docs/09 Muc 6).
# Chi DOC thong tin mang, khong thay doi cau hinh, khong can quyen Administrator.
# Ma thoat: 0 = cong TCP Agent thong, 1 = khong thong.
param(
    [Parameter(Mandatory = $true)][string]$ServerHost,
    [int]$TcpPort = 8888,
    [int]$HttpPort = 8080
)
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

Write-Host '== 1. Card mang IPv4 dang bat =='
$categories = @{}
Get-NetConnectionProfile | ForEach-Object { $categories[[int]$_.InterfaceIndex] = [string]$_.NetworkCategory }
$hasPublic = $false
Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
    ForEach-Object {
        $cat = $categories[[int]$_.InterfaceIndex]
        if (-not $cat) { $cat = '-' }
        if ($cat -eq 'Public') { $hasPublic = $true }
        '   {0,-16} /{1,-3} {2,-40} profile={3}' -f $_.IPAddress, $_.PrefixLength, $_.InterfaceAlias, $cat
    }
if ($hasPublic) { '   [WARN] Co card dang o profile Public: nen doi sang Private (docs/09 Muc 1.8).' }

Write-Host '== 2. Mang ao (VPN) =='
$zt = Get-NetAdapter | Where-Object { $_.InterfaceDescription -like '*ZeroTier*' }
if ($zt) { $zt | ForEach-Object { '   ZeroTier: {0} - {1}' -f $_.Name, $_.Status } }
else { '   Khong thay card ZeroTier (bo qua neu 2 may cung LAN).' }
$ts = Get-NetAdapter | Where-Object { $_.InterfaceDescription -like '*Tailscale*' -or $_.Name -like '*Tailscale*' }
if ($ts) { '   Tailscale: {0} (khong co broadcast/multicast - dung --server)' -f $ts[0].Status }
$wg = Get-NetAdapter | Where-Object { $_.InterfaceDescription -like '*WireGuard*' }
if ($wg) { '   WireGuard: {0} ({1})' -f $wg[0].Name, $wg[0].Status }

Write-Host "== 3. Duong toi $ServerHost =="
$route = Find-NetRoute -RemoteIPAddress $ServerHost | Where-Object { $_.IPAddress } | Select-Object -First 1
if ($route) { '   Di qua card: {0} (IP nguon {1})' -f $route.InterfaceAlias, $route.IPAddress }
if (Test-Connection -ComputerName $ServerHost -Count 2 -Quiet) { '   [OK]   ping' }
else { '   [WARN] ping khong thong (co the do tuong lua chan ICMP - xem ket qua TCP ben duoi)' }

$agentOk = $false
foreach ($check in @(@($TcpPort, 'TCP Agent  (Agent -> Server)'), @($HttpPort, 'HTTP Admin (Admin App -> Server)'))) {
    $client = New-Object System.Net.Sockets.TcpClient
    $ok = $false
    try { $ok = $client.ConnectAsync($ServerHost, $check[0]).Wait(3000) -and $client.Connected } catch { $ok = $false }
    finally { $client.Dispose() }
    if ($ok) { '   [OK]   {0} cong {1}' -f $check[1], $check[0] } else { '   [FAIL] {0} cong {1}' -f $check[1], $check[0] }
    if ($check[0] -eq $TcpPort) { $agentOk = $ok }
}

Write-Host '== Ket luan =='
if ($agentOk) {
    "   Agent ket noi duoc. Chay: scripts\run_agent.bat --server $ServerHost   (hoac khong tham so neu cung LAN / ZeroTier)"
    exit 0
}
'   Agent CHUA ket noi duoc. Kiem tra: Server da chay (run_server.bat)? Da chay setup_server_firewall.bat?'
'   Mang ao da Auth va co IP? Mang dat Private? Xem docs/09 Muc 6.2.'
exit 1
