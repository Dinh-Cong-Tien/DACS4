using System.Text.RegularExpressions;
using LabAgent.Net;

namespace LabAgent.Monitoring;

/// <summary>One PnP entity as read from <c>Win32_PnPEntity</c> (PNPDeviceID, Name, PNPClass, Service).</summary>
public sealed record UsbComponent(string InstanceId, string? Name, string? PnpClass, string? Service);

/// <summary>A classified component: <see cref="UsbClassifier.Classify"/> result + parsed VID / PID.</summary>
public sealed record ClassifiedUsbComponent(UsbComponent Component, string DeviceClass, string? Vid, string? Pid);

/// <summary>
/// v1.12 USB device classification / grouping (docs/01 0x00A0, docs/04 §17). Pure – no WMI, unit-tested.
/// </summary>
public static class UsbClassifier
{
    public const string Hid = "HID";
    public const string Storage = "STORAGE";
    public const string Phone = "PHONE";
    public const string Network = "NETWORK";
    public const string Audio = "AUDIO";
    public const string Camera = "CAMERA";
    public const string Bluetooth = "BLUETOOTH";
    public const string Other = "OTHER";

    /// <summary>Most dangerous first (docs/01: NETWORK &gt; STORAGE &gt; PHONE &gt; BLUETOOTH &gt; CAMERA &gt; AUDIO &gt; OTHER &gt; HID).</summary>
    public static readonly IReadOnlyList<string> DangerOrder = new[] { Network, Storage, Phone, Bluetooth, Camera, Audio, Other, Hid };

    /// <summary>Classes that raise <c>EXAM_VIOLATION USB_DEVICE</c> during a Kiosk exam.</summary>
    public static bool IsExamViolation(string deviceClass) => deviceClass is Storage or Phone or Network;

    /// <summary>Higher = more dangerous; unknown class ranks as OTHER.</summary>
    public static int Danger(string deviceClass)
    {
        int i = -1;
        for (int k = 0; k < DangerOrder.Count; k++)
        {
            if (DangerOrder[k] == deviceClass)
            {
                i = k;
                break;
            }
        }

        if (i < 0)
        {
            i = 6; // OTHER
        }

        return DangerOrder.Count - i;
    }

    private static readonly string[] Prefixes = { @"USB\", @"USBSTOR\", @"HID\", @"SWD\WPDBUSENUM\", "BTH" };

    /// <summary>Hubs, host controllers and composite parents: plumbing, never reported.</summary>
    private static readonly HashSet<string> IgnoredServices = new(StringComparer.OrdinalIgnoreCase)
    {
        "usbhub", "usbhub3", "usbccgp", "usbxhci", "usbehci", "usbohci", "usbuhci", "iusb3hub", "iusb3xhc", "iusb3hcs",
        "ucx01000", "usbport", "UsbHub3",
    };

    private static readonly HashSet<string> StorageServices = new(StringComparer.OrdinalIgnoreCase)
    {
        "USBSTOR", "UASPStor", "disk", "sdstor", "rtsuer", "RtsUer", "RTSUER",
    };

    private static readonly HashSet<string> PhoneServices = new(StringComparer.OrdinalIgnoreCase)
    {
        "WUDFWpdMtp", "WpdMtp", "WUDFWpdFs", "WpdUpFltr", "MTPUSB", "usbaapl64", "usbaapl",
    };

    private static readonly HashSet<string> NetworkServices = new(StringComparer.OrdinalIgnoreCase)
    {
        "usb_rndis", "rndismp", "rndismp6", "rndismpx", "UsbNcm", "wUSBNet", "netr28ux", "AX88179", "rtux64w10", "RTUX64W10",
        "RtUsbAd", "cdc_ncm", "NetAdapterCx",
    };

    /// <summary>True for an instance ID the watcher looks at (USB, USB storage, HID, WPD software devices, Bluetooth).</summary>
    public static bool IsWatchedInstance(string? instanceId)
        => !string.IsNullOrEmpty(instanceId) && Prefixes.Any(p => instanceId.StartsWith(p, StringComparison.OrdinalIgnoreCase));

    /// <summary>
    /// Device class of one component, or null when it must be ignored (not a watched bus, hub, host controller,
    /// composite parent). Order matters: NETWORK and USB storage first (a USB stick also exposes a WPD volume).
    /// </summary>
    public static string? Classify(UsbComponent c)
    {
        if (!IsWatchedInstance(c.InstanceId) || IsPlumbing(c))
        {
            return null;
        }

        string cls = c.PnpClass?.Trim() ?? string.Empty;
        string svc = c.Service?.Trim() ?? string.Empty;
        string id = c.InstanceId;

        if (Is(cls, "Net") || NetworkServices.Contains(svc))
        {
            return Network;
        }

        if (id.StartsWith(@"USBSTOR\", StringComparison.OrdinalIgnoreCase)
            || id.Contains("USBSTOR#", StringComparison.OrdinalIgnoreCase)
            || Is(cls, "DiskDrive") || Is(cls, "Volume") || Is(cls, "CDROM") || StorageServices.Contains(svc))
        {
            return Storage;
        }

        if (Is(cls, "WPD") || PhoneServices.Contains(svc) || Is(cls, "AndroidUsbDeviceClass") || Is(cls, "AndroidDevice"))
        {
            return Phone;
        }

        if (Is(cls, "Bluetooth") || Is(svc, "BTHUSB") || id.StartsWith("BTH", StringComparison.OrdinalIgnoreCase))
        {
            return Bluetooth;
        }

        if (Is(cls, "Image") || Is(cls, "Camera") || Is(svc, "usbvideo"))
        {
            return Camera;
        }

        if (Is(cls, "Media") || Is(cls, "AudioEndpoint") || Is(svc, "usbaudio") || Is(svc, "usbaudio2"))
        {
            return Audio;
        }

        if (Is(cls, "Keyboard") || Is(cls, "Mouse") || Is(cls, "HIDClass") || Is(svc, "HidUsb") || Is(svc, "kbdhid")
            || Is(svc, "mouhid") || id.StartsWith(@"HID\", StringComparison.OrdinalIgnoreCase))
        {
            return Hid;
        }

        return Other;
    }

    private static bool IsPlumbing(UsbComponent c)
    {
        if (!string.IsNullOrEmpty(c.Service) && IgnoredServices.Contains(c.Service.Trim()))
        {
            return true;
        }

        if (c.InstanceId.Contains("ROOT_HUB", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (Is(c.PnpClass, "USB") || string.IsNullOrEmpty(c.PnpClass))
        {
            string name = c.Name ?? string.Empty;
            return name.Contains("Hub", StringComparison.OrdinalIgnoreCase)
                || name.Contains("Host Controller", StringComparison.OrdinalIgnoreCase)
                || name.Contains("Composite", StringComparison.OrdinalIgnoreCase);
        }

        return false;
    }

    private static bool Is(string? a, string b) => string.Equals(a?.Trim(), b, StringComparison.OrdinalIgnoreCase);

    private static readonly Regex VidUnderscore = new(@"VID_([0-9A-F]{4})", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex PidUnderscore = new(@"PID_([0-9A-F]{4})", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    // Bluetooth HID / BTHENUM style: VID&0002046D_PID&B023 (first 4 hex = vendor-ID source)
    private static readonly Regex VidAmp = new(@"VID&[0-9A-F]{4}([0-9A-F]{4})", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex PidAmp = new(@"PID&([0-9A-F]{4})", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    /// <summary>VID / PID as 4 upper-case hex digits; null when absent (USBSTOR\DISK…, SWD\WPDBUSENUM\…).</summary>
    public static (string? Vid, string? Pid) ParseVidPid(string? instanceId)
    {
        if (string.IsNullOrEmpty(instanceId))
        {
            return (null, null);
        }

        Match v = VidUnderscore.Match(instanceId);
        if (!v.Success)
        {
            v = VidAmp.Match(instanceId);
        }

        Match p = PidUnderscore.Match(instanceId);
        if (!p.Success)
        {
            p = PidAmp.Match(instanceId);
        }

        return (v.Success ? v.Groups[1].Value.ToUpperInvariant() : null, p.Success ? p.Groups[1].Value.ToUpperInvariant() : null);
    }

    /// <summary>Classifies and parses a component; null when ignored.</summary>
    public static ClassifiedUsbComponent? Describe(UsbComponent c)
    {
        string? cls = Classify(c);
        if (cls == null)
        {
            return null;
        }

        (string? vid, string? pid) = ParseVidPid(c.InstanceId);
        return new ClassifiedUsbComponent(c, cls, vid, pid);
    }

    /// <summary>
    /// Serial-like last segment of an instance ID (<c>USB\VID_0781&amp;PID_5567\4C53…</c> → <c>4C53…</c>;
    /// <c>USBSTOR\DISK&amp;…\4C53…&amp;0</c> → <c>4C53…</c>) used to attach VID-less children to their USB parent.
    /// </summary>
    public static string SerialOf(string instanceId)
    {
        int slash = instanceId.LastIndexOf('\\');
        string last = slash >= 0 ? instanceId[(slash + 1)..] : instanceId;
        int amp = last.LastIndexOf('&');
        if (amp > 0 && amp < last.Length - 1 && last[(amp + 1)..].All(char.IsDigit))
        {
            last = last[..amp];
        }

        return last.ToUpperInvariant();
    }

    /// <summary>
    /// Groups the components of one 2-second batch (same action) into devices → one event each, with the most
    /// dangerous class. Components with a VID&amp;PID group by it; a VID-less component (USBSTOR disk, WPD volume)
    /// joins the group whose serial matches, else the only VID group of the batch, else stays alone.
    /// The representative (name + instanceId) is the most dangerous component, preferring a non-<c>USB\</c> child
    /// ("SanDisk Cruzer Blade USB Device" rather than "USB Mass Storage Device").
    /// </summary>
    public static List<UsbEventPayload> Group(string action, IEnumerable<ClassifiedUsbComponent> components)
    {
        var groups = new List<List<ClassifiedUsbComponent>>();
        var byKey = new Dictionary<string, List<ClassifiedUsbComponent>>(StringComparer.OrdinalIgnoreCase);
        var orphans = new List<ClassifiedUsbComponent>();
        foreach (ClassifiedUsbComponent c in components)
        {
            if (c.Vid != null && c.Pid != null)
            {
                string key = c.Vid + "&" + c.Pid;
                if (!byKey.TryGetValue(key, out List<ClassifiedUsbComponent>? g))
                {
                    g = new List<ClassifiedUsbComponent>();
                    byKey[key] = g;
                    groups.Add(g);
                }

                g.Add(c);
            }
            else
            {
                orphans.Add(c);
            }
        }

        var vidGroups = groups.ToList();
        foreach (ClassifiedUsbComponent o in orphans)
        {
            string serial = SerialOf(o.Component.InstanceId);
            List<ClassifiedUsbComponent>? target = vidGroups.FirstOrDefault(g =>
                g.Any(m => serial.Length >= 4 && SerialOf(m.Component.InstanceId) == serial));
            if (target == null && vidGroups.Count == 1)
            {
                target = vidGroups[0];
            }

            if (target != null)
            {
                target.Add(o);
            }
            else
            {
                groups.Add(new List<ClassifiedUsbComponent> { o });
            }
        }

        var events = new List<UsbEventPayload>(groups.Count);
        foreach (List<ClassifiedUsbComponent> g in groups)
        {
            ClassifiedUsbComponent rep = g
                .OrderByDescending(m => Danger(m.DeviceClass))
                .ThenBy(m => m.Component.InstanceId.StartsWith(@"USB\", StringComparison.OrdinalIgnoreCase) ? 1 : 0)
                .ThenBy(m => string.IsNullOrWhiteSpace(m.Component.Name) ? 1 : 0)
                .First();
            string? vid = g.Select(m => m.Vid).FirstOrDefault(v => v != null);
            string? pid = g.Select(m => m.Pid).FirstOrDefault(v => v != null);
            events.Add(UsbEventPayload.Create(action, rep.DeviceClass, rep.Component.Name, vid, pid, rep.Component.InstanceId));
        }

        return events;
    }
}

/// <summary>
/// v1.12 snapshot diff + 2-second aggregation (docs/04 §17). Pure apart from the clock passed in; not thread-safe
/// (the watcher calls it from one timer thread at a time).
/// </summary>
public sealed class UsbTracker
{
    public const int GroupWindowMs = 2000;

    private Dictionary<string, ClassifiedUsbComponent>? _known;
    private readonly List<(string Action, ClassifiedUsbComponent Component)> _pending = new();
    private long _firstPendingMs;

    public bool HasSnapshot => _known != null;

    public int PendingCount => _pending.Count;

    /// <summary>
    /// Takes a scan. The first one is the start-up snapshot (nothing reported); later ones add their INSERT / REMOVE
    /// differences (by instance ID) to the pending batch. A component removed and re-added (or the reverse) inside
    /// the same batch cancels out (USB reset / re-enumeration is not reported).
    /// </summary>
    public void Observe(IEnumerable<UsbComponent> scan, long nowMs)
    {
        var current = new Dictionary<string, ClassifiedUsbComponent>(StringComparer.OrdinalIgnoreCase);
        foreach (UsbComponent c in scan)
        {
            ClassifiedUsbComponent? d = UsbClassifier.Describe(c);
            if (d != null)
            {
                current[c.InstanceId] = d;
            }
        }

        if (_known == null)
        {
            _known = current;
            return;
        }

        foreach ((string id, ClassifiedUsbComponent d) in current)
        {
            if (!_known.ContainsKey(id))
            {
                AddPending(UsbEventPayload.Insert, d, nowMs);
            }
        }

        foreach ((string id, ClassifiedUsbComponent d) in _known)
        {
            if (!current.ContainsKey(id))
            {
                AddPending(UsbEventPayload.Remove, d, nowMs);
            }
        }

        _known = current;
    }

    private void AddPending(string action, ClassifiedUsbComponent d, long nowMs)
    {
        int opposite = _pending.FindIndex(p => p.Action != action
            && string.Equals(p.Component.Component.InstanceId, d.Component.InstanceId, StringComparison.OrdinalIgnoreCase));
        if (opposite >= 0)
        {
            _pending.RemoveAt(opposite);
            return;
        }

        if (_pending.Any(p => p.Action == action
                && string.Equals(p.Component.Component.InstanceId, d.Component.InstanceId, StringComparison.OrdinalIgnoreCase)))
        {
            return;
        }

        if (_pending.Count == 0)
        {
            _firstPendingMs = nowMs;
        }

        _pending.Add((action, d));
    }

    /// <summary>
    /// Events of the pending batch once its first component is <see cref="GroupWindowMs"/> old (INSERTs first, then
    /// REMOVEs); empty otherwise.
    /// </summary>
    public List<UsbEventPayload> Flush(long nowMs)
    {
        if (_pending.Count == 0 || nowMs - _firstPendingMs < GroupWindowMs)
        {
            return new List<UsbEventPayload>();
        }

        var events = UsbClassifier.Group(UsbEventPayload.Insert, _pending.Where(p => p.Action == UsbEventPayload.Insert).Select(p => p.Component));
        events.AddRange(UsbClassifier.Group(UsbEventPayload.Remove, _pending.Where(p => p.Action == UsbEventPayload.Remove).Select(p => p.Component)));
        _pending.Clear();
        return events;
    }
}
