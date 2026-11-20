using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace LabAgent.UI;

/// <summary>Display helpers for machine name / IP on the lock screen and About box.</summary>
internal static class MachineInfo
{
    public static string MachineName => Environment.MachineName;

    /// <summary>
    /// Best-effort LAN IPv4 for display. Once connected, callers should prefer the TCP LocalEndPoint
    /// (task 1.4), which is the address the server actually sees.
    /// </summary>
    public static string? GetLocalIPv4()
    {
        try
        {
            string? fallback = null;
            foreach (NetworkInterface nic in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (nic.OperationalStatus != OperationalStatus.Up
                    || nic.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel)
                {
                    continue;
                }

                IPInterfaceProperties props = nic.GetIPProperties();
                foreach (UnicastIPAddressInformation address in props.UnicastAddresses)
                {
                    if (address.Address.AddressFamily != AddressFamily.InterNetwork)
                    {
                        continue;
                    }

                    if (props.GatewayAddresses.Count > 0)
                    {
                        return address.Address.ToString();
                    }

                    fallback ??= address.Address.ToString();
                }
            }

            return fallback;
        }
        catch (NetworkInformationException)
        {
            return null;
        }
    }
}
