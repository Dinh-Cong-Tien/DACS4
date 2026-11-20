namespace LabAgent.Remote;

/// <summary>
/// Pure decision logic (unit-tested) for the "Giáo viên đang xem và điều khiển màn hình" indicator (docs/04 §5.2):
/// tray tooltip, one balloon per remote session and the top-right badge. No Forms, no Win32 — the controller feeds
/// it events on the UI thread and applies <see cref="TrayActive"/> / <see cref="BadgeVisible"/>.
/// </summary>
public sealed class RemoteIndicatorState
{
    /// <summary>Normal remote session (docs/04 §5.2).</summary>
    public static string NormalText => $"{Core.AgentTerms.Current.ManagerCap} đang xem và điều khiển màn hình";

    /// <summary>Student Showcase (v1.6, <c>START_REMOTE {"showcase":true}</c>): this screen is shown to the whole class.</summary>
    public static string ShowcaseText => "Màn hình của bạn đang được trình chiếu cho cả phòng";

    private bool _balloonPending;

    /// <summary>The current remote session is a Student Showcase (only meaningful while <see cref="RemoteActive"/>).</summary>
    public bool Showcase { get; private set; }

    /// <summary>Text of the badge, the tray tooltip and the balloon.</summary>
    public string Text => Showcase ? ShowcaseText : NormalText;

    /// <summary>Between START_REMOTE (capture really running) and STOP_REMOTE / disconnect / fail-safe.</summary>
    public bool RemoteActive { get; private set; }

    public bool Connected { get; private set; }

    public bool Locked { get; private set; }

    public bool Kiosk { get; private set; }

    /// <summary>Tray tooltip says the teacher is watching (not hidden by Lock/Kiosk: it covers nothing).</summary>
    public bool TrayActive => RemoteActive && Connected;

    /// <summary>The badge must never cover (or compete with) the lock screens or the exam Kiosk.</summary>
    public bool BadgeVisible => ComputeBadgeVisible(RemoteActive, Locked, Kiosk, Connected);

    public static bool ComputeBadgeVisible(bool remoteActive, bool locked, bool kiosk, bool connected)
        => remoteActive && connected && !locked && !kiosk;

    /// <summary>
    /// START_REMOTE accepted (a packet just arrived, so the connection is up). <paramref name="showcase"/> comes from
    /// the optional payload (empty / malformed → false) and replaces the previous value. A repeat does not re-arm the
    /// balloon, except when it turns the session into a showcase (the student must learn the whole class sees them).
    /// </summary>
    public void StartRemote(bool showcase = false)
    {
        Connected = true;
        if (!RemoteActive)
        {
            RemoteActive = true;
            _balloonPending = true;
        }
        else if (showcase && !Showcase)
        {
            _balloonPending = true;
        }

        Showcase = showcase;
    }

    public void StopRemote()
    {
        RemoteActive = false;
        Showcase = false;
        _balloonPending = false;
    }

    /// <summary>Losing the connection ends the remote session (capture stops too, docs/04 §5).</summary>
    public void SetConnected(bool connected)
    {
        Connected = connected;
        if (!connected)
        {
            StopRemote();
        }
    }

    /// <summary>Fail-safe (docs/07 §1): no packet for ≥ 15 s, the session is over.</summary>
    public void FailSafe() => StopRemote();

    public void SetScreenState(bool locked, bool kiosk)
    {
        Locked = locked;
        Kiosk = kiosk;
    }

    /// <summary>
    /// True once per remote session, the first time the badge is visible (a session started while locked / in an exam
    /// shows its balloon only when the student is back to the normal desktop, never over the Lock / Kiosk).
    /// </summary>
    public bool TryConsumeBalloon()
    {
        if (_balloonPending && BadgeVisible)
        {
            _balloonPending = false;
            return true;
        }

        return false;
    }
}
