using System.Management;
using LabAgent.Logging;
using LabAgent.Net;

namespace LabAgent.Monitoring;

/// <summary>Reads the current PnP entities (production: WMI <c>Win32_PnPEntity</c>; tests: a fake list).</summary>
public interface IUsbDeviceSource
{
    IReadOnlyList<UsbComponent> Scan();
}

/// <summary>WMI scan of <c>Win32_PnPEntity</c>, filtered to the watched buses (<see cref="UsbClassifier.IsWatchedInstance"/>).</summary>
internal sealed class WmiUsbDeviceSource : IUsbDeviceSource
{
    public IReadOnlyList<UsbComponent> Scan()
    {
        var list = new List<UsbComponent>();
        using var searcher = new ManagementObjectSearcher("SELECT PNPDeviceID, Name, PNPClass, Service FROM Win32_PnPEntity");
        using ManagementObjectCollection results = searcher.Get();
        foreach (ManagementBaseObject mo in results)
        {
            using (mo)
            {
                string? id = mo["PNPDeviceID"] as string;
                if (!UsbClassifier.IsWatchedInstance(id))
                {
                    continue;
                }

                list.Add(new UsbComponent(id!, mo["Name"] as string, mo["PNPClass"] as string, mo["Service"] as string));
            }
        }

        return list;
    }
}

/// <summary>
/// v1.12 USB watcher (docs/04 §17): <c>Win32_DeviceChangeEvent</c> (WMI <see cref="ManagementEventWatcher"/>) →
/// re-scan <c>Win32_PnPEntity</c> (debounced 500 ms) and diff with the previous snapshot via <see cref="UsbTracker"/>;
/// without WMI events → poll every 5 s. The start-up snapshot is not reported. Everything runs on thread-pool timers,
/// never on the UI thread; <see cref="DeviceChanged"/> is raised on a pool thread.
/// </summary>
public sealed class UsbWatcher : IDisposable
{
    public const int PollIntervalMs = 5000;
    public const int DebounceMs = 500;
    public const int TickMs = 1000;

    private readonly IUsbDeviceSource _source;
    private readonly UsbTracker _tracker = new();
    private readonly object _gate = new();
    private System.Threading.Timer? _timer;
    private ManagementEventWatcher? _events;
    private bool _polling;
    private long _scanDueMs = -1;
    private long _lastPollMs;
    private bool _disposed;

    public UsbWatcher(IUsbDeviceSource? source = null) => _source = source ?? new WmiUsbDeviceSource();

    /// <summary>One classified, grouped INSERT / REMOVE (pool thread).</summary>
    public event Action<UsbEventPayload>? DeviceChanged;

    /// <summary>Takes the snapshot and starts watching on the thread pool. Never throws.</summary>
    public void Start()
    {
        lock (_gate)
        {
            if (_disposed || _timer != null)
            {
                return;
            }

            _timer = new System.Threading.Timer(_ => Tick(), null, 0, TickMs);
        }
    }

    private void StartEvents()
    {
        try
        {
            var watcher = new ManagementEventWatcher(new WqlEventQuery("SELECT * FROM Win32_DeviceChangeEvent"));
            watcher.EventArrived += (_, _) => Interlocked.Exchange(ref _scanDueMs, Environment.TickCount64 + DebounceMs);
            watcher.Start();
            _events = watcher;
            Log.Info("USB watcher: WMI Win32_DeviceChangeEvent");
        }
        catch (Exception ex) when (ex is ManagementException or UnauthorizedAccessException or System.Runtime.InteropServices.COMException or InvalidOperationException)
        {
            _polling = true;
            Log.Warn($"USB watcher: WMI events unavailable, polling every {PollIntervalMs / 1000} s", ex);
        }
    }

    private void Tick()
    {
        if (!Monitor.TryEnter(_gate))
        {
            return; // previous tick still scanning
        }

        List<UsbEventPayload> events;
        try
        {
            if (_disposed)
            {
                return;
            }

            long now = Environment.TickCount64;
            if (!_tracker.HasSnapshot)
            {
                if (!TryScan(now))
                {
                    return;
                }

                StartEvents();
                _lastPollMs = now;
                return;
            }

            long due = Interlocked.Read(ref _scanDueMs);
            bool scan = (due >= 0 && now >= due) || (_polling && now - _lastPollMs >= PollIntervalMs)
                || _tracker.PendingCount > 0 && now - _lastPollMs >= TickMs * 2; // follow-up scan while a batch is open
            if (scan)
            {
                Interlocked.CompareExchange(ref _scanDueMs, -1, due);
                TryScan(now);
                _lastPollMs = now;
            }

            events = _tracker.Flush(now);
        }
        catch (Exception ex)
        {
            Log.Warn("USB watcher tick failed", ex); // never let a pool-thread exception kill the agent
            return;
        }
        finally
        {
            Monitor.Exit(_gate);
        }

        foreach (UsbEventPayload e in events)
        {
            Log.Info($"USB {e.Action}: {e.DeviceClass} '{e.Name}' VID={e.Vid ?? "-"} PID={e.Pid ?? "-"} ({e.InstanceId})");
            try
            {
                DeviceChanged?.Invoke(e);
            }
            catch (Exception ex)
            {
                Log.Warn("USB event handler failed", ex);
            }
        }
    }

    private bool TryScan(long now)
    {
        try
        {
            _tracker.Observe(_source.Scan(), now);
            return true;
        }
        catch (Exception ex) when (ex is ManagementException or UnauthorizedAccessException or System.Runtime.InteropServices.COMException or InvalidOperationException)
        {
            Log.Warn("USB scan (Win32_PnPEntity) failed", ex);
            return false;
        }
    }

    public void Dispose()
    {
        lock (_gate)
        {
            if (_disposed)
            {
                return;
            }

            _disposed = true;
            _timer?.Dispose();
            _timer = null;
        }

        try
        {
            _events?.Stop();
            _events?.Dispose();
        }
        catch (Exception ex) when (ex is ManagementException or System.Runtime.InteropServices.COMException or InvalidOperationException)
        {
            Log.Debug("USB watcher stop: " + ex.Message);
        }

        _events = null;
    }
}
