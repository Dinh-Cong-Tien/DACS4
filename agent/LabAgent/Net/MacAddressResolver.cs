using System.Net;
using System.Net.NetworkInformation;

namespace LabAgent.Net;

/// <summary>
/// MAC of the NIC carrying the TCP connection's local IP (docs/01 §3 HANDSHAKE_REQ, docs/04 §1).
/// Loopback / empty → first physical Ethernet/Wi-Fi NIC that is Up (virtual / VPN adapters skipped).
/// </summary>
public static class MacAddressResolver
{
    private static readonly string[] VirtualHints =
    {
        "virtual", "vmware", "virtualbox", "hyper-v", "vpn", "tap-", "tunnel", "loopback", "wan miniport", "bluetooth",
        "pseudo", "npcap", "zerotier", "tailscale", "wireguard",
    };

    public static string Resolve(IPAddress? localAddress)
    {
        try
        {
            if (localAddress != null && !IPAddress.IsLoopback(localAddress))
            {
                if (localAddress.IsIPv4MappedToIPv6)
                {
                    localAddress = localAddress.MapToIPv4();
                }

                foreach (NetworkInterface nic in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (nic.GetIPProperties().UnicastAddresses.Any(u => u.Address.Equals(localAddress)))
                    {
                        string mac = Format(nic.GetPhysicalAddress());
                        if (mac.Length > 0)
                        {
                            return mac;
                        }
                    }
                }
            }

            NetworkInterface? physical = NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up)
                .Where(n => n.NetworkInterfaceType is NetworkInterfaceType.Ethernet or NetworkInterfaceType.Wireless80211
                    or NetworkInterfaceType.GigabitEthernet or NetworkInterfaceType.FastEthernetT)
                .Where(n => !IsVirtual(n))
                .FirstOrDefault(n => Format(n.GetPhysicalAddress()).Length > 0);
            if (physical != null)
            {
                return Format(physical.GetPhysicalAddress());
            }
        }
        catch (NetworkInformationException ex)
        {
            Logging.Log.Warn("Cannot enumerate network interfaces", ex);
        }

        return "00:00:00:00:00:00";
    }

    /// <summary>Upper-case, ':'-separated, 17 chars ("00:1A:2B:3C:4D:5E"); empty when the address is not 6 bytes.</summary>
    public static string Format(PhysicalAddress? address)
    {
        byte[] bytes = address?.GetAddressBytes() ?? Array.Empty<byte>();
        if (bytes.Length != 6 || bytes.All(b => b == 0))
        {
            return string.Empty;
        }

        return string.Join(':', bytes.Select(b => b.ToString("X2", System.Globalization.CultureInfo.InvariantCulture)));
    }

    private static bool IsVirtual(NetworkInterface nic)
    {
        string text = (nic.Description + " " + nic.Name).ToLowerInvariant();
        return VirtualHints.Any(text.Contains);
    }
}
