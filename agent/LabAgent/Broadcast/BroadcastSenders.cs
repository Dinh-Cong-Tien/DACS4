using System.Net;
using System.Net.Sockets;

namespace LabAgent.Broadcast;

/// <summary>
/// v1.8.1 (docs/01 §7.2) – lecture across networks without multicast (Tailscale / WireGuard / another subnet).
/// The Admin also sends every chunk by UNICAST to receivers outside its LAN. Windows Firewall drops unsolicited inbound
/// UDP to port 5005 (run_agent.bat opens no rule), so the receiver socket sends a tiny RX_HELLO datagram to each Admin
/// endpoint every 2 s: the outbound flow makes the firewall accept the Admin's datagrams as replies on that flow.
/// </summary>
public static class BroadcastSenders
{
    /// <summary>RX_HELLO = magic 0x4C48 ("LH") + version 1 + reserved 0 (4 bytes, Big-Endian).</summary>
    public static readonly byte[] Hello = { 0x4C, 0x48, 0x01, 0x00 };

    public const int MaxHosts = 16;

    /// <summary>Valid, distinct, non-loopback IPv4 endpoints from BROADCAST_START (bad entries are skipped).</summary>
    public static IReadOnlyList<IPEndPoint> Parse(string[]? hosts, int? port)
    {
        if (hosts == null || hosts.Length == 0 || port is not (> 0 and <= 65535))
        {
            return Array.Empty<IPEndPoint>();
        }

        var result = new List<IPEndPoint>();
        foreach (string? h in hosts.Take(MaxHosts))
        {
            if (string.IsNullOrWhiteSpace(h) || !IPAddress.TryParse(h.Trim(), out IPAddress? ip)
                || ip.AddressFamily != AddressFamily.InterNetwork || IPAddress.IsLoopback(ip)
                || ip.Equals(IPAddress.Any) || ip.Equals(IPAddress.Broadcast))
            {
                continue;
            }

            var ep = new IPEndPoint(ip, port.Value);
            if (!result.Contains(ep))
            {
                result.Add(ep);
            }
        }

        return result;
    }
}
