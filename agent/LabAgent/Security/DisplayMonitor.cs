using Microsoft.Win32;
using LabAgent.Logging;

namespace LabAgent.Security;

/// <summary>
/// Multi-display surveillance during an exam (docs/04 §10, task 5.3): <c>SystemEvents.DisplaySettingsChanged</c>
/// plus a 2 s poll. Raises <see cref="ScreenCountChanged"/> on the UI thread. Create/use on the UI thread only.
/// </summary>
public sealed class DisplayMonitor : IDisposable
{
    private readonly SynchronizationContext _ui;
    private readonly System.Windows.Forms.Timer _poll = new() { Interval = 2000 };
    private bool _subscribed;
    private int _lastCount;

    public DisplayMonitor(SynchronizationContext uiContext)
    {
        _ui = uiContext ?? throw new ArgumentNullException(nameof(uiContext));
        _poll.Tick += (_, _) => Check();
    }

    /// <summary>Raised (UI thread) whenever the number of displays changes while monitoring.</summary>
    public event Action<int>? ScreenCountChanged;

    public bool IsMonitoring { get; private set; }

    public int? ExamId { get; private set; }

    public int LastCount => _lastCount;

    public static int CurrentScreenCount()
    {
        try
        {
            return Screen.AllScreens.Length;
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            return 1;
        }
    }

    public void StartMonitoring(int examId)
    {
        ExamId = examId;
        _lastCount = CurrentScreenCount();
        if (!_subscribed)
        {
            SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;
            _subscribed = true;
        }

        _poll.Start();
        IsMonitoring = true;
        Log.Info($"Display monitoring started for exam {examId}: {_lastCount} screen(s)");
    }

    public void StopMonitoring()
    {
        _poll.Stop();
        if (_subscribed)
        {
            SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged; // static event: must unsubscribe
            _subscribed = false;
        }

        if (IsMonitoring)
        {
            Log.Info("Display monitoring stopped");
        }

        IsMonitoring = false;
        ExamId = null;
    }

    public void Dispose()
    {
        StopMonitoring();
        _poll.Dispose();
    }

    // SystemEvents may raise on its own thread: always marshal to the UI thread.
    private void OnDisplaySettingsChanged(object? sender, EventArgs e) => _ui.Post(_ => Check(), null);

    private void Check()
    {
        if (!IsMonitoring)
        {
            return;
        }

        int count = CurrentScreenCount();
        if (count == _lastCount)
        {
            return;
        }

        Log.Info($"Screen count changed: {_lastCount} → {count}");
        _lastCount = count;
        ScreenCountChanged?.Invoke(count);
    }
}
