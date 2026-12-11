using System.Net;
using System.Net.Sockets;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using LabAgent.Config;
using LabAgent.Logging;

namespace LabAgent.Net;

/// <summary>
/// Persistent TCP connection to the Central Server (docs/04 §1, task 1.4):
/// connect (5 s timeout) → HANDSHAKE_REQ → HANDSHAKE_RESP (≤ 15 s) → PING every 3 s, METRICS every 2 s,
/// reader loop raising <see cref="PacketReceived"/>. Any problem → wait 3 s (30 s after a rejection) and retry forever.
/// All writes go through ONE <see cref="SemaphoreSlim"/> and each frame (header + payload) is a single write
/// (docs/01 §6 Single Writer Law). Events are raised on ThreadPool threads.
/// </summary>
public sealed class AgentClient : IDisposable
{
    public static readonly TimeSpan ConnectTimeout = TimeSpan.FromSeconds(5);
    public static readonly TimeSpan HandshakeTimeout = TimeSpan.FromSeconds(15);
    public static readonly TimeSpan ReconnectDelay = TimeSpan.FromSeconds(3);
    public static readonly TimeSpan RejectedDelay = TimeSpan.FromSeconds(30);

    /// <summary>Max random jitter added to every retry delay (docs/04 §1).</summary>
    public const int MaxJitterMs = 1000;

    /// <summary>
    /// Retry delay with uniform jitter in [0, <see cref="MaxJitterMs"/>) ms. When the Server restarts, all ~50 agents
    /// lose the connection at the same instant; a fixed 3 s retry would make them reconnect in one burst
    /// (thundering herd) and contend for every room lock at once. Jitter spreads the handshakes over 1 s.
    /// </summary>
    public static TimeSpan WithJitter(TimeSpan baseDelay, Random rng)
        => baseDelay + TimeSpan.FromMilliseconds(rng.Next(MaxJitterMs));
    public static readonly TimeSpan PingInterval = TimeSpan.FromSeconds(3);
    public static readonly TimeSpan MetricsInterval = TimeSpan.FromSeconds(2);
    public static readonly TimeSpan DeadConnectionTimeout = TimeSpan.FromSeconds(9);
    private static readonly TimeSpan WriteTimeout = TimeSpan.FromSeconds(10);

    private readonly AgentSettings _settings;
    private readonly ServerEndpointResolver _resolver;
    private readonly Task<HardwareSpecsDto?> _specs;
    private readonly Func<MetricsReport?>? _metricsProvider;
    private readonly string _agentVersion;
    private readonly SemaphoreSlim _writeLock = new(1, 1);
    private readonly CancellationTokenSource _lifetime = new();

    private NetworkStream? _stream;
    private CancellationTokenSource? _connectionCts;
    private long _lastServerPacketMs = NeverMs; // monotonic Environment.TickCount64, immune to wall-clock steps
    private volatile bool _ready;
    private int _connectionId;
    private Task? _loop;
    private StrongBox<ServerEndpoint> _endpoint = new(default); // replaced, never mutated: atomic reads from any thread
    private volatile bool _gotHandshakeResponse;
    private int _consecutiveFailures; // reconnect-loop thread only

    /// <param name="resolver">Endpoint policy (fixed host or UDP discovery, docs/04 §1a); default built from settings.</param>
    public AgentClient(AgentSettings settings, Task<HardwareSpecsDto?> specs, Func<MetricsReport?>? metricsProvider, string agentVersion,
        ServerEndpointResolver? resolver = null)
    {
        _settings = settings ?? throw new ArgumentNullException(nameof(settings));
        _resolver = resolver ?? ServerEndpointResolver.FromSettings(settings);
        _resolver.Discovering += () => StatusChanged?.Invoke("Đang tìm máy chủ trong mạng LAN...");
        _specs = specs ?? Task.FromResult<HardwareSpecsDto?>(null);
        _metricsProvider = metricsProvider;
        _agentVersion = agentVersion;
    }

    /// <summary>Handshake accepted. Arguments: connection id (increments per accepted connection), response.</summary>
    /// <summary>v1.7: pending fail-safe report attached to every handshake until one is accepted (docs/07 §1c).</summary>
    public Core.FailSafeJournal? FailSafeJournal { get; init; }

    public event Action<int, HandshakeResponse>? Connected;

    /// <summary>An accepted connection was closed (argument: its id).</summary>
    public event Action<int>? Disconnected;

    /// <summary>Every frame received after the handshake (PONG included). Raised on the reader thread, in order.</summary>
    public event Action<TcpPacket>? PacketReceived;

    /// <summary>Human-readable status for the tray ("Đã kết nối", "Mất kết nối...").</summary>
    public event Action<string>? StatusChanged;

    /// <summary>"Long ago" sentinel for <see cref="LastServerPacketMs"/> (no overflow when subtracted from now).</summary>
    public const long NeverMs = long.MinValue / 4;

    /// <summary>
    /// Monotonic time (<see cref="Environment.TickCount64"/>, ms) of the last valid frame from the server; initialised
    /// when the handshake is accepted. Shared with the Fail-safe watchdog (docs/07 §1). Monotonic on purpose: a
    /// wall-clock step (NTP / manual change) must neither delay nor trigger the 15 s fail-safe.
    /// </summary>
    public long LastServerPacketMs => Interlocked.Read(ref _lastServerPacketMs);

    /// <summary>True between an accepted handshake and the end of that connection.</summary>
    public bool IsReady => _ready;

    /// <summary>Id of the current (or last) accepted connection.</summary>
    public int ConnectionId => Volatile.Read(ref _connectionId);

    /// <summary>Endpoint of the current / last connect attempt (empty host before the first one).</summary>
    public ServerEndpoint CurrentEndpoint => Volatile.Read(ref _endpoint).Value;

    /// <summary>
    /// Whether the <paramref name="consecutiveFailures"/>-th failed attempt in a row is logged with its exception:
    /// the first 3, then every 20th (≈ once a minute). The server can stay down for hours and the loop retries every
    /// ~3.5 s forever — logging each attempt would flood the log file.
    /// </summary>
    public static bool ShouldLogFailure(int consecutiveFailures)
        => consecutiveFailures <= 3 || consecutiveFailures % 20 == 0;

    /// <summary>Local IP of the TCP connection (used for the multicast join, docs/04 §11).</summary>
    public IPAddress? LocalAddress { get; private set; }

    public void Start()
    {
        _loop ??= Task.Run(() => RunAsync(_lifetime.Token));
    }

    /// <summary>
    /// Sends one frame under the write lock. Returns false when not connected or the write failed
    /// (a failed write tears the connection down so the reconnect loop takes over).
    /// </summary>
    public async Task<bool> SendAsync(ushort opcode, byte[]? payload = null)
    {
        NetworkStream? stream = _stream;
        CancellationTokenSource? cts = _connectionCts;
        if (!_ready || stream == null || cts == null)
        {
            return false;
        }

        byte[] frame = TcpPacket.Serialize(opcode, payload ?? Array.Empty<byte>());
        try
        {
            await _writeLock.WaitAsync(cts.Token).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is OperationCanceledException or ObjectDisposedException)
        {
            return false;
        }

        try
        {
            if (!ReferenceEquals(stream, _stream))
            {
                return false; // the connection changed while we waited
            }

            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cts.Token); // may throw ObjectDisposed
            timeout.CancelAfter(WriteTimeout);
            await stream.WriteAsync(frame, timeout.Token).ConfigureAwait(false);
            return true;
        }
        catch (Exception ex) when (ex is IOException or SocketException or ObjectDisposedException or OperationCanceledException)
        {
            Log.Warn($"Send {Opcodes.Name(opcode)} failed", ex);
            Abort(cts);
            return false;
        }
        finally
        {
            _writeLock.Release();
        }
    }

    /// <summary>Fire-and-forget variant for callers on the UI thread.</summary>
    public void Post(ushort opcode, byte[]? payload = null) => _ = SendAsync(opcode, payload);

    /// <summary>
    /// Non-queuing send for SCREEN_FRAME (docs/04 §5): if the write lock is busy (previous frame still being written,
    /// or a PING/METRICS write) the frame is dropped and false is returned. Blocks the calling (capture) thread only.
    /// </summary>
    public bool TrySendImmediate(ushort opcode, ReadOnlySpan<byte> payload)
    {
        NetworkStream? stream = _stream;
        CancellationTokenSource? cts = _connectionCts;
        if (!_ready || stream == null || cts == null)
        {
            return false;
        }

        if (!_writeLock.Wait(0))
        {
            return false;
        }

        try
        {
            if (!ReferenceEquals(stream, _stream))
            {
                return false;
            }

            stream.Write(TcpPacket.Serialize(opcode, payload)); // socket SendTimeout bounds this call
            return true;
        }
        catch (Exception ex) when (ex is IOException or SocketException or ObjectDisposedException)
        {
            Log.Warn($"Send {Opcodes.Name(opcode)} failed", ex);
            Abort(cts);
            return false;
        }
        finally
        {
            _writeLock.Release();
        }
    }

    public void Dispose()
    {
        _lifetime.Cancel();
        Abort(_connectionCts);
        try
        {
            _loop?.Wait(TimeSpan.FromSeconds(2));
        }
        catch (AggregateException)
        {
            // ignore
        }

        _lifetime.Dispose();
    }

    // =====================================================================

    private async Task RunAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            TimeSpan delay = ReconnectDelay;
            ServerEndpoint endpoint;
            try
            {
                // Auto mode without a cached host: waits here (ThreadPool) until discovery finds a server. The
                // fail-safe watchdog is independent of this loop (it only reads LastServerPacketMs), so a long
                // discovery can never delay the 15 s unlock.
                endpoint = await _resolver.ResolveAsync(ct).ConfigureAwait(false);
                Volatile.Write(ref _endpoint, new StrongBox<ServerEndpoint>(endpoint));
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                Log.Warn("Server discovery failed unexpectedly; retrying", ex);
                if (!await DelayAsync(WithJitter(ReconnectDelay, Random.Shared), ct).ConfigureAwait(false))
                {
                    return;
                }

                continue;
            }

            _gotHandshakeResponse = false;
            Exception? failure = null;
            try
            {
                delay = await RunOneConnectionAsync(endpoint, ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                failure = ex; // never exit the app because of the network (docs/04 §1)
            }

            if (_gotHandshakeResponse)
            {
                _consecutiveFailures = 0;
                _resolver.ReportReachable();
            }
            else
            {
                _consecutiveFailures++;
                _resolver.ReportConnectFailed(); // 3 in a row on a discovered host → rediscover (docs/04 §1a)
            }

            if (failure != null && (_gotHandshakeResponse || ShouldLogFailure(_consecutiveFailures)))
            {
                string count = _consecutiveFailures > 1 ? $" ({_consecutiveFailures} failures in a row)" : string.Empty;
                Log.Warn($"Connection to {endpoint} lost/failed{count}; retry in {delay.TotalSeconds:0}s", failure);
            }

            StatusChanged?.Invoke(delay == RejectedDelay ? "Máy chủ từ chối kết nối" : "Mất kết nối – đang thử lại...");
            if (!await DelayAsync(WithJitter(delay, Random.Shared), ct).ConfigureAwait(false))
            {
                return;
            }
        }
    }

    /// <summary>False when cancelled.</summary>
    private static async Task<bool> DelayAsync(TimeSpan delay, CancellationToken ct)
    {
        try
        {
            await Task.Delay(delay, ct).ConfigureAwait(false);
            return true;
        }
        catch (OperationCanceledException)
        {
            return false;
        }
    }

    /// <summary>One connection attempt; returns the delay before the next attempt.</summary>
    private async Task<TimeSpan> RunOneConnectionAsync(ServerEndpoint endpoint, CancellationToken ct)
    {
        using var tcp = new TcpClient(AddressFamily.InterNetwork) { NoDelay = true };
        tcp.Client.SendTimeout = (int)WriteTimeout.TotalMilliseconds;
        using (var connectCts = CancellationTokenSource.CreateLinkedTokenSource(ct))
        {
            connectCts.CancelAfter(ConnectTimeout);
            try
            {
                await tcp.ConnectAsync(endpoint.Host, endpoint.Port, connectCts.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                throw new TimeoutException($"Connect timed out after {ConnectTimeout.TotalSeconds:0}s");
            }
        }

        NetworkStream stream = tcp.GetStream();
        var local = tcp.Client.LocalEndPoint as IPEndPoint;
        LocalAddress = local?.Address.IsIPv4MappedToIPv6 == true ? local.Address.MapToIPv4() : local?.Address;

        using var connectionCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        CancellationToken connCt = connectionCts.Token;
        // Disposing the socket is the reliable way to unblock a pending read on cancellation.
        using CancellationTokenRegistration reg = connCt.Register(() => { try { tcp.Dispose(); } catch { /* ignore */ } });

        // ---- Handshake ----
        HandshakeRequest request = await BuildHandshakeAsync(LocalAddress).ConfigureAwait(false);
        byte[] hello = TcpPacket.Serialize(Opcodes.HandshakeReq, ProtocolJson.Serialize(request));
        await _writeLock.WaitAsync(connCt).ConfigureAwait(false);
        try
        {
            await stream.WriteAsync(hello, connCt).ConfigureAwait(false);
        }
        finally
        {
            _writeLock.Release();
        }

        HandshakeResponse? response;
        using (var hsCts = CancellationTokenSource.CreateLinkedTokenSource(connCt))
        {
            hsCts.CancelAfter(HandshakeTimeout);
            TcpPacket first;
            try
            {
                first = await TcpPacket.ReadAsync(stream, hsCts.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                throw new TimeoutException("No HANDSHAKE_RESP within 15s");
            }

            if (first.Opcode != Opcodes.HandshakeResp)
            {
                throw new ProtocolViolationException($"Expected HANDSHAKE_RESP, got {Opcodes.Name(first.Opcode)}");
            }

            _gotHandshakeResponse = true; // a LabMaster server answered on this endpoint

            try
            {
                response = ProtocolJson.Parse<HandshakeResponse>(first.Payload);
            }
            catch (JsonException ex)
            {
                throw new ProtocolViolationException("Malformed HANDSHAKE_RESP: " + ex.Message);
            }
        }

        if (response is not { Accepted: true })
        {
            Log.Warn($"Handshake rejected by server: {response?.Reason ?? "(no reason)"}; retry in 30s");
            return RejectedDelay;
        }

        // ---- Accepted ----
        if (request.FailSafe != null)
        {
            FailSafeJournal?.MarkDelivered(request.FailSafe);
            Log.Info($"Fail-safe report delivered to the server (count {request.FailSafe.Count}, {request.FailSafe.SilenceSeconds}s silence)");
        }

        int id = Interlocked.Increment(ref _connectionId);
        Interlocked.Exchange(ref _lastServerPacketMs, Environment.TickCount64);
        _connectionCts = connectionCts;
        _stream = stream;
        _ready = true;
        Log.Info($"Connected to {endpoint}{(endpoint.Discovered ? " (discovered)" : string.Empty)} as {request.ComputerName} [{request.MacAddress}] " +
                 $"local {LocalAddress}, computerId={response.ComputerId}, connection #{id}");
        StatusChanged?.Invoke($"Đã kết nối {endpoint}");
        SafeInvoke(() => Connected?.Invoke(id, response), "Connected");

        try
        {
            Task reader = ReadLoopAsync(stream, connCt);
            Task heartbeat = HeartbeatLoopAsync(connCt);
            Task finished = await Task.WhenAny(reader, heartbeat).ConfigureAwait(false);
            connectionCts.Cancel();
            try
            {
                await Task.WhenAll(reader, heartbeat).ConfigureAwait(false);
            }
            catch (Exception)
            {
                // observed here; the first failure is rethrown below
            }

            await finished.ConfigureAwait(false); // rethrow the cause
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            Log.Warn("Connection aborted (write failure or dead connection)");
        }
        finally
        {
            _ready = false;
            bool gotLock = _writeLock.Wait(TimeSpan.FromSeconds(1)); // let an in-flight write finish/abort first
            _stream = null;
            _connectionCts = null;
            if (gotLock)
            {
                _writeLock.Release();
            }

            SafeInvoke(() => Disconnected?.Invoke(id), "Disconnected");
        }

        return ReconnectDelay;
    }

    private async Task ReadLoopAsync(NetworkStream stream, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            // v1.19: progress inside a long frame also counts as alive (dead-connection 9 s + fail-safe 15 s)
            TcpPacket packet = await TcpPacket.ReadAsync(stream, _markAlive ??= MarkServerAlive, ct).ConfigureAwait(false);
            MarkServerAlive(); // any valid frame = alive
            if (packet.Opcode == Opcodes.Pong)
            {
                continue;
            }

            SafeInvoke(() => PacketReceived?.Invoke(packet), Opcodes.Name(packet.Opcode));
        }
    }

    private Action? _markAlive;

    private void MarkServerAlive() => Interlocked.Exchange(ref _lastServerPacketMs, Environment.TickCount64);

    private async Task HeartbeatLoopAsync(CancellationToken ct)
    {
        long nextPing = Environment.TickCount64; // first PING right away (monotonic clock)
        long nextMetrics = nextPing + (long)MetricsInterval.TotalMilliseconds;
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(250));
        do
        {
            long now = Environment.TickCount64;
            if (now - LastServerPacketMs > (long)DeadConnectionTimeout.TotalMilliseconds)
            {
                throw new IOException($"No packet from server for > {DeadConnectionTimeout.TotalSeconds:0}s: connection considered dead");
            }

            if (now >= nextPing)
            {
                nextPing = now + (long)PingInterval.TotalMilliseconds;
                await SendAsync(Opcodes.Ping).ConfigureAwait(false);
            }

            if (now >= nextMetrics)
            {
                nextMetrics = now + (long)MetricsInterval.TotalMilliseconds;
                MetricsReport? metrics = null;
                try
                {
                    metrics = _metricsProvider?.Invoke();
                }
                catch (Exception ex)
                {
                    Log.Warn("Metrics collection failed", ex);
                }

                if (metrics != null)
                {
                    await SendAsync(Opcodes.MetricsReport, ProtocolJson.Serialize(metrics)).ConfigureAwait(false);
                }
            }
        }
        while (await timer.WaitForNextTickAsync(ct).ConfigureAwait(false));
    }

    private async Task<HandshakeRequest> BuildHandshakeAsync(IPAddress? local)
    {
        HardwareSpecsDto? specs = null;
        try
        {
            // Specs are read once on a background thread at startup; don't hold the handshake for long.
            Task done = await Task.WhenAny(_specs, Task.Delay(TimeSpan.FromSeconds(3))).ConfigureAwait(false);
            if (done == _specs && _specs.IsCompletedSuccessfully)
            {
                specs = _specs.Result;
            }
        }
        catch (Exception ex)
        {
            Log.Warn("Hardware specs unavailable", ex);
        }

        return new HandshakeRequest(
            MacAddressResolver.Resolve(local),
            Environment.MachineName,
            _settings.SecretToken,
            _settings.RoomId > 0 ? _settings.RoomId : null,
            _agentVersion,
            specs,
            GetWindowsUser(),
            FailSafeJournal?.Peek());
    }

    /// <summary>v1.6 attendance: the Windows account running the Agent (docs/01 §3 <c>windowsUser</c>); never throws.</summary>
    private static string? GetWindowsUser()
    {
        try
        {
            return HandshakeRequest.CleanWindowsUser(Environment.UserName);
        }
        catch (Exception ex)
        {
            Log.Warn("Windows user name unavailable", ex);
            return null;
        }
    }

    private static void Abort(CancellationTokenSource? cts)
    {
        try
        {
            cts?.Cancel();
        }
        catch (ObjectDisposedException)
        {
            // connection already gone
        }
    }

    private static void SafeInvoke(Action action, string what)
    {
        try
        {
            action();
        }
        catch (Exception ex)
        {
            // A handler bug must not kill the connection loop.
            Log.Error($"Handler for {what} threw", ex);
        }
    }

    /// <summary>For logs: payload preview.</summary>
    internal static string Preview(byte[] payload)
        => payload.Length == 0 ? "(empty)" : Encoding.UTF8.GetString(payload, 0, Math.Min(payload.Length, 200));
}
