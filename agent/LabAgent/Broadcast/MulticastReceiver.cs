using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using LabAgent.Logging;

namespace LabAgent.Broadcast;

/// <summary>
/// UDP multicast receiver for the teacher's lecture (docs/04 §11, task 4.2). Socket order: <c>new UdpClient()</c> →
/// ReuseAddress → Bind(Any, port) → JoinMulticastGroup(group, localIp of the TCP connection).
/// Completed frames are decoded to a <see cref="Bitmap"/> on the receive thread and handed to <c>onFrame</c>
/// (which takes ownership and must marshal to the UI thread).
/// </summary>
public sealed class MulticastReceiver : IDisposable
{
    private readonly object _assemblerGate = new();
    private readonly FrameAssembler _assembler = new();
    private readonly Action<Image> _onFrame;
    private UdpClient? _udp;
    private CancellationTokenSource? _cts;
    private Task? _loop;

    public MulticastReceiver(Action<Image> onFrame)
    {
        _onFrame = onFrame ?? throw new ArgumentNullException(nameof(onFrame));
    }

    public IPAddress? Group { get; private set; }

    public int Port { get; private set; }

    /// <summary>Local interface address used for the join (null = default interface).</summary>
    public IPAddress? LocalIp { get; private set; }

    /// <summary>True when a running session can be kept for this request (same group, port AND local interface).</summary>
    public static bool IsSameMembership(IPAddress? group, int port, IPAddress? localIp,
        IPAddress? newGroup, int newPort, IPAddress? newLocalIp)
        => group != null && group.Equals(newGroup) && port == newPort && Equals(localIp, newLocalIp);

    public bool IsRunning => _udp != null;

    /// <summary>v1.7 diagnostics: incomplete frames dropped by the assembler (resets with the assembler).</summary>
    public int DroppedFrames
    {
        get
        {
            lock (_assemblerGate)
            {
                return _assembler.DroppedFrames;
            }
        }
    }

    /// <summary>
    /// Joins <paramref name="group"/>:<paramref name="port"/>. Same group/port/local IP as the running session → only resets
    /// the assembler (no re-join: that would throw "already a member"); different (incl. the TCP connection now uses
    /// another local IP, e.g. after a DHCP change) → leaves the old group first and joins again.
    /// </summary>
    public void Start(IPAddress group, int port, IPAddress? localIp) => Start(group, port, localIp, Array.Empty<IPEndPoint>());

    /// <summary>
    /// v1.8.1: <paramref name="senders"/> = the Admin's endpoints (docs/01 §7.2). While running, RX_HELLO is sent to each
    /// every 2 s from the receive socket so the Admin's unicast copy of the lecture passes the Windows Firewall.
    /// </summary>
    public void Start(IPAddress group, int port, IPAddress? localIp, IReadOnlyList<IPEndPoint> senders)
    {
        localIp = localIp?.IsIPv4MappedToIPv6 == true ? localIp.MapToIPv4() : localIp;
        if (_udp != null && IsSameMembership(Group, Port, LocalIp, group, port, localIp))
        {
            ResetAssembler();
            SetSenders(senders);
            Log.Info($"BROADCAST_START again for {group}:{port}: assembler reset, membership kept");
            return;
        }

        Stop();
        ResetAssembler();

        var udp = new UdpClient(AddressFamily.InterNetwork);
        try
        {
            udp.Client.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
            udp.Client.ReceiveBufferSize = 1024 * 1024; // bursts of ~100 chunks per frame
            udp.Client.Bind(new IPEndPoint(IPAddress.Any, port));
        }
        catch (SocketException ex)
        {
            udp.Dispose();
            Log.Error($"Cannot bind UDP port {port}", ex);
            return;
        }

        try
        {
            if (localIp != null && localIp.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(localIp))
            {
                udp.JoinMulticastGroup(group, localIp);
            }
            else
            {
                udp.JoinMulticastGroup(group);
            }
        }
        catch (SocketException ex)
        {
            Log.Warn($"Cannot join multicast {group}:{port} (local {localIp}) - continuing for unicast: {ex.Message}");
        }

        _udp = udp;
        Group = group;
        Port = port;
        LocalIp = localIp;
        _cts = new CancellationTokenSource();
        CancellationToken token = _cts.Token;
        _loop = Task.Run(() => ReceiveLoopAsync(udp, token));
        SetSenders(senders);
        _helloTimer = new System.Threading.Timer(_ => SendHello(), null, TimeSpan.Zero, HelloInterval);
        Log.Info($"Joined multicast {group}:{port} on {localIp?.ToString() ?? "default interface"}");
    }

    public static readonly TimeSpan HelloInterval = TimeSpan.FromSeconds(2);

    private volatile IReadOnlyList<IPEndPoint> _senders = Array.Empty<IPEndPoint>();
    private System.Threading.Timer? _helloTimer;

    /// <summary>Admin endpoints currently greeted (tests / diagnostics).</summary>
    public IReadOnlyList<IPEndPoint> Senders => _senders;

    private void SetSenders(IReadOnlyList<IPEndPoint>? senders)
    {
        _senders = senders ?? Array.Empty<IPEndPoint>();
        if (_udp != null && _senders.Count > 0)
        {
            SendHello(); // open the firewall right away, not 2 s later
        }
    }

    /// <summary>Timer thread: RX_HELLO from the receive socket (same local port 5005) to every Admin endpoint.</summary>
    private void SendHello()
    {
        UdpClient? udp = _udp;
        IReadOnlyList<IPEndPoint> senders = _senders;
        if (udp == null || senders.Count == 0)
        {
            return;
        }

        foreach (IPEndPoint ep in senders)
        {
            try
            {
                udp.Client.SendTo(BroadcastSenders.Hello, ep);
            }
            catch (Exception ex) when (ex is SocketException or ObjectDisposedException)
            {
                Log.Debug($"RX_HELLO to {ep}: {ex.Message}"); // unreachable address of the Admin (other NIC) – harmless
            }
        }
    }

    public void ResetAssembler()
    {
        lock (_assemblerGate)
        {
            _assembler.Reset();
        }
    }

    public void Stop()
    {
        UdpClient? udp = _udp;
        if (udp == null)
        {
            return;
        }

        _udp = null;
        _helloTimer?.Dispose();
        _helloTimer = null;
        _senders = Array.Empty<IPEndPoint>();
        _cts?.Cancel();
        try
        {
            if (Group != null)
            {
                udp.DropMulticastGroup(Group);
            }
        }
        catch (Exception ex) when (ex is SocketException or ObjectDisposedException)
        {
            Log.Debug("DropMulticastGroup: " + ex.Message);
        }

        udp.Dispose();
        _cts?.Dispose();
        _cts = null;
        _loop = null;
        Log.Info($"Left multicast {Group}:{Port}");
        Group = null;
        Port = 0;
        LocalIp = null;
    }

    public void Dispose() => Stop();

    private async Task ReceiveLoopAsync(UdpClient udp, CancellationToken ct)
    {
        var clock = Stopwatch.StartNew();
        while (!ct.IsCancellationRequested)
        {
            UdpReceiveResult result;
            try
            {
                result = await udp.ReceiveAsync(ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                return;
            }
            catch (ObjectDisposedException)
            {
                return;
            }
            catch (SocketException ex)
            {
                if (ct.IsCancellationRequested)
                {
                    return;
                }

                Log.Debug("Multicast receive error: " + ex.Message);
                continue;
            }

            byte[]? jpeg;
            lock (_assemblerGate)
            {
                jpeg = _assembler.Accept(result.Buffer, clock.ElapsedMilliseconds);
            }

            if (jpeg == null || ct.IsCancellationRequested)
            {
                continue;
            }

            Image? image = Decode(jpeg);
            if (image != null)
            {
                _onFrame(image);
            }
        }
    }

    /// <summary>Decodes on this (background) thread; copying into a Bitmap releases the stream and forces the decode here.</summary>
    private static Image? Decode(byte[] jpeg)
    {
        try
        {
            using var ms = new MemoryStream(jpeg, writable: false);
            using Image decoded = Image.FromStream(ms, useEmbeddedColorManagement: false, validateImageData: true);
            return new Bitmap(decoded);
        }
        catch (Exception ex) when (ex is ArgumentException or System.Runtime.InteropServices.ExternalException or OutOfMemoryException)
        {
            Log.Debug("Corrupt multicast frame dropped: " + ex.Message);
            return null;
        }
    }
}
