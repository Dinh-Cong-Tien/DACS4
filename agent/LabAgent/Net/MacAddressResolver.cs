using System.Net;
using System.Net.NetworkInformation;

namespace LabAgent.Net;

/// <summary>
/// MAC sent in HANDSHAKE_REQ (docs/01 §3, docs/04 §1) – the identity of the machine and the Wake-on-LAN target.
/// See <see cref="Choose"/> for the selection rule.
/// </summary>
public static class MacAddressResolver
{
    private static readonly string[] VirtualHints =
    {
        "virtual", "vmware", "virtualbox", "hyper-v", "vpn", "tap-", "tunnel", "loopback", "wan miniport", "bluetooth",
        "pseudo", "npcap", "zerotier", "tailscale", "wireguard",
    };

    /// <summary>Snapshot of one NIC – lets <see cref="Choose"/> be a pure, unit-tested function.</summary>
    public sealed record NicInfo(string Name, string Description, NetworkInterfaceType Type, OperationalStatus Status,
        IReadOnlyList<IPAddress> Addresses, string Mac);

    public static string Resolve(IPAddress? localAddress)
    {
        try
        {
            var nics = new List<NicInfo>();
            foreach (NetworkInterface n in NetworkInterface.GetAllNetworkInterfaces())
            {
                try
                {
                    nics.Add(new NicInfo(n.Name, n.Description, n.NetworkInterfaceType, n.OperationalStatus,
                        n.GetIPProperties().UnicastAddresses.Select(u => u.Address).ToList(), Format(n.GetPhysicalAddress())));
                }
                catch (Exception ex) when (ex is NetworkInformationException or InvalidOperationException or NotSupportedException)
                {
                    // one odd adapter must not hide the others
                }
            }

            return Choose(nics, localAddress);
        }
        catch (NetworkInformationException ex)
        {
            Logging.Log.Warn("Cannot enumerate network interfaces", ex);
        }

        return "00:00:00:00:00:00";
    }

    /// <summary>
    /// 1. NIC carrying <paramref name="localAddress"/> (the TCP LocalEndPoint) if it is a REAL adapter with a MAC.
    /// 2. Otherwise (loopback, no MAC, or a virtual adapter: VMware / VirtualBox / Hyper-V / VPN…) the first Up physical
    ///    Ethernet / Wi-Fi NIC – Wake-on-LAN needs the MAC of the card on the wire, not of a virtual switch port.
    /// 3. Otherwise the matched NIC's MAC even if virtual; else 00:00:00:00:00:00. O(NICs × addresses).
    /// </summary>
    public static string Choose(IReadOnlyList<NicInfo> nics, IPAddress? localAddress)
    {
        if (localAddress is { IsIPv4MappedToIPv6: true })
        {
            localAddress = localAddress.MapToIPv4();
        }

        NicInfo? matched = null;
        if (localAddress != null && !IPAddress.IsLoopback(localAddress))
        {
            matched = nics.FirstOrDefault(n => n.Mac.Length > 0 && n.Addresses.Any(a => a.Equals(localAddress)));
            if (matched != null && !IsVirtual(matched.Description, matched.Name))
            {
                return matched.Mac;
            }
        }

        NicInfo? physical = nics.FirstOrDefault(n => n.Status == OperationalStatus.Up
            && n.Type is NetworkInterfaceType.Ethernet or NetworkInterfaceType.Wireless80211
                or NetworkInterfaceType.GigabitEthernet or NetworkInterfaceType.FastEthernetT
            && !IsVirtual(n.Description, n.Name) && n.Mac.Length > 0);
        return physical?.Mac ?? matched?.Mac ?? "00:00:00:00:00:00";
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

    /// <summary>Adapter name / description looks like a virtual, VPN or tunnel adapter (VMware, Hyper-V, Tailscale…).</summary>
    public static bool IsVirtual(string? description, string? name)
    {
        string text = ((description ?? string.Empty) + " " + (name ?? string.Empty)).ToLowerInvariant();
        return VirtualHints.Any(text.Contains);
    }
}
