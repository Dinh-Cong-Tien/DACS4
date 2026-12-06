using System.Drawing;
using System.Runtime.InteropServices;
using System.Text.Json;
using LabAgent.Exam;
using LabAgent.Monitoring;
using LabAgent.Net;
using LabAgent.Remote;
using Xunit;

namespace LabAgent.Tests;

/// <summary>
/// v1.12 "Giám sát chuyên sâu & Điều khiển nâng cao" (docs/01 0x0003 v1.12, 0x0017–0x001B, 0x00A0; docs/04 §17).
/// Pure logic and fakes only – no Forms, hooks, processes, screen capture, real clipboard, WMI or SetupAPI.
/// </summary>
public class MonitoringV112Tests
{
    private static JsonElement Json(object payload) => JsonDocument.Parse(ProtocolJson.Serialize(payload)).RootElement;

    private static string Text(object payload) => System.Text.Encoding.UTF8.GetString(ProtocolJson.Serialize(payload));

    // =====================================================================
    // Opcodes
    // =====================================================================

    [Fact]
    public void Opcodes_MatchRegistry()
    {
        Assert.Equal(0x0017, Opcodes.RemoteInfo);
        Assert.Equal(0x0018, Opcodes.RemoteMonitor);
        Assert.Equal(0x0019, Opcodes.ClipboardSet);
        Assert.Equal(0x001A, Opcodes.ClipboardGet);
        Assert.Equal(0x001B, Opcodes.ClipboardData);
        Assert.Equal(0x00A0, Opcodes.UsbEvent);
        Assert.Equal("REMOTE_INFO", Opcodes.Name(Opcodes.RemoteInfo));
        Assert.Equal("REMOTE_MONITOR", Opcodes.Name(Opcodes.RemoteMonitor));
        Assert.Equal("CLIPBOARD_SET", Opcodes.Name(Opcodes.ClipboardSet));
        Assert.Equal("CLIPBOARD_GET", Opcodes.Name(Opcodes.ClipboardGet));
        Assert.Equal("CLIPBOARD_DATA", Opcodes.Name(Opcodes.ClipboardData));
        Assert.Equal("USB_EVENT", Opcodes.Name(Opcodes.UsbEvent));
        Assert.Equal("USB_DEVICE", ExamViolation.UsbDevice);
    }

    // =====================================================================
    // METRICS_REPORT activeApp / idleSeconds
    // =====================================================================

    [Fact]
    public void Metrics_WithActivity_HasActiveAppAndIdle()
    {
        var m = new MetricsReport(35.2, 58, 45.1, ActiveApp: new ActiveAppField(ActiveAppDto.Create("Code.exe", "main.cpp - Visual Studio Code")), IdleSeconds: 12);
        Assert.Equal("{\"cpu\":35.2,\"ram\":58,\"disk\":45.1,\"activeApp\":{\"process\":\"Code.exe\",\"title\":\"main.cpp - Visual Studio Code\"},\"idleSeconds\":12}", Text(m));
    }

    [Fact]
    public void Metrics_NoForegroundWindow_WritesLiteralNull()
    {
        var m = new MetricsReport(1, 2, 3, ActiveApp: new ActiveAppField(null), IdleSeconds: 0);
        JsonElement j = Json(m);
        Assert.Equal(JsonValueKind.Null, j.GetProperty("activeApp").ValueKind);
        Assert.Equal(0, j.GetProperty("idleSeconds").GetInt64());
    }

    [Fact]
    public void Metrics_WithoutProbe_OmitsBothFields()
    {
        string s = Text(new MetricsReport(1, 2, 3));
        Assert.DoesNotContain("activeApp", s);
        Assert.DoesNotContain("idleSeconds", s);
    }

    [Fact]
    public void Metrics_BroadcastAndActivity_Together()
    {
        var m = new MetricsReport(1, 2, 3, new Broadcast.BroadcastRxDto(9.5, 1.2, 80, "OK"), new ActiveAppField(null), 5);
        JsonElement j = Json(m);
        Assert.Equal("OK", j.GetProperty("broadcast").GetProperty("state").GetString());
        Assert.Equal(5, j.GetProperty("idleSeconds").GetInt64());
    }

    [Fact]
    public void ActiveApp_CutsProcessAndTitle_AndUnknownProcessIsNull()
    {
        ActiveAppDto a = ActiveAppDto.Create(new string('p', 100) + ".exe", new string('t', 300) + "\r\n");
        Assert.Equal(80, a.Process!.Length);
        Assert.Equal(200, a.Title.Length);

        ActiveAppDto b = ActiveAppDto.Create(null, "Tiêu đề tiếng Việt");
        Assert.Null(b.Process);
        JsonElement j = Json(b);
        Assert.Equal(JsonValueKind.Null, j.GetProperty("process").ValueKind);
        Assert.Equal("Tiêu đề tiếng Việt", j.GetProperty("title").GetString());

        Assert.Equal(string.Empty, ActiveAppDto.Create("x.exe", null).Title);
    }

    [Fact]
    public void ActiveAppField_RoundTrips()
    {
        var m = new MetricsReport(1, 2, 3, ActiveApp: new ActiveAppField(new ActiveAppDto("a.exe", "T")), IdleSeconds: 3);
        MetricsReport? back = ProtocolJson.Parse<MetricsReport>(ProtocolJson.Serialize(m));
        Assert.Equal("a.exe", back!.ActiveApp!.Value!.Process);
        Assert.Equal(3, back.IdleSeconds);
    }

    // ---- idle math ----

    [Theory]
    [InlineData(1000u, 1000L, 0L)]
    [InlineData(1000u, 1999L, 0L)]
    [InlineData(1000u, 13_000L, 12L)]
    [InlineData(5000u, 0x1_0000_0000L + 5000L, 0L)]          // TickCount64 past 2^32, input just now
    [InlineData(0xFFFF_FC18u, 0x1_0000_0000L + 2000L, 3L)]   // input 1 s before the 32-bit wrap, now 2 s after
    [InlineData(0u, 0x2_0000_0000L + 60_000L, 60L)]          // two wraps later
    public void IdleSeconds_UsesUnsigned32BitDifference(uint lastInput, long now64, long expected)
        => Assert.Equal(expected, ActivityProbe.IdleSeconds(lastInput, now64));

    private sealed class FakeActivity : IActivityPlatform
    {
        public IntPtr Hwnd = new(42);
        public uint Pid = 1234;
        public string? ProcessName = "Code.exe";
        public string Title = "main.cpp - Visual Studio Code";
        public uint? LastInput = 10_000;
        public int NameCalls;

        public long TickCount64 { get; set; } = 25_500;

        public IntPtr GetForegroundWindow() => Hwnd;

        public uint GetWindowProcessId(IntPtr hwnd) => Pid;

        public string GetWindowTitle(IntPtr hwnd) => Title;

        public string? GetProcessName(uint pid)
        {
            NameCalls++;
            return ProcessName;
        }

        public uint? GetLastInputTick() => LastInput;
    }

    [Fact]
    public void Probe_ReadsForegroundAppAndIdle()
    {
        var fake = new FakeActivity();
        var probe = new ActivityProbe(fake);
        (ActiveAppDto? app, long idle) = probe.Sample();
        Assert.Equal("Code.exe", app!.Process);
        Assert.Equal("main.cpp - Visual Studio Code", app.Title);
        Assert.Equal(15, idle);
    }

    [Fact]
    public void Probe_NoWindow_ActiveAppNull_IdleStillReported()
    {
        var fake = new FakeActivity { Hwnd = IntPtr.Zero };
        (ActiveAppDto? app, long idle) = new ActivityProbe(fake).Sample();
        Assert.Null(app);
        Assert.Equal(15, idle);
    }

    [Fact]
    public void Probe_AccessDenied_ProcessNull_LastInputFails_IdleZero()
    {
        var fake = new FakeActivity { ProcessName = null, LastInput = null };
        (ActiveAppDto? app, long idle) = new ActivityProbe(fake).Sample();
        Assert.NotNull(app);
        Assert.Null(app!.Process);
        Assert.Equal(0, idle);
    }

    [Fact]
    public void Probe_CachesProcessNameForSamePid()
    {
        var fake = new FakeActivity();
        var probe = new ActivityProbe(fake);
        probe.Sample();
        probe.Sample();
        Assert.Equal(1, fake.NameCalls);
        fake.Pid = 99;
        fake.ProcessName = "chrome.exe";
        Assert.Equal("chrome.exe", probe.Sample().ActiveApp!.Process);
        Assert.Equal(2, fake.NameCalls);
    }

    // =====================================================================
    // USB classification
    // =====================================================================

    [Theory]
    // storage
    [InlineData(@"USB\VID_0781&PID_5567\4C530001231109115260", "USB Mass Storage Device", "USB", "USBSTOR", "STORAGE")]
    [InlineData(@"USBSTOR\DISK&VEN_SANDISK&PROD_CRUZER_BLADE&REV_1.00\4C530001231109115260&0", "SanDisk Cruzer Blade USB Device", "DiskDrive", "disk", "STORAGE")]
    [InlineData(@"USB\VID_174C&PID_55AA\MSFT30123456789", "UAS Mass Storage Device", "SCSIAdapter", "UASPStor", "STORAGE")]
    [InlineData(@"SWD\WPDBUSENUM\_??_USBSTOR#DISK&VEN_SANDISK&PROD_CRUZER_BLADE&REV_1.00#4C530001231109115260&0#{53F56307-B6BF-11D0-94F2-00A0C91EFB8B}", "E:\\", "WPD", "WUDFWpdFs", "STORAGE")]
    [InlineData(@"USB\VID_05E3&PID_0751\000000000058", "USB Card Reader", "DiskDrive", null, "STORAGE")]
    // phone
    [InlineData(@"USB\VID_04E8&PID_6860&MI_00\6&2A1B3C4D&0&0000", "Galaxy S21", "WPD", "WUDFWpdMtp", "PHONE")]
    [InlineData(@"USB\VID_05AC&PID_12A8\00008030001A", "Apple Mobile Device USB Device", "USB", "usbaapl64", "PHONE")]
    [InlineData(@"USB\VID_18D1&PID_4EE7\ABC123", "Android Composite ADB Interface", "AndroidUsbDeviceClass", "WinUSB", "PHONE")]
    // network
    [InlineData(@"USB\VID_0BDA&PID_8153\000001000000", "Realtek USB GbE Family Controller", "Net", "rtux64w10", "NETWORK")]
    [InlineData(@"USB\VID_04E8&PID_6863&MI_00\6&11111&0&0000", "Remote NDIS based Internet Sharing Device", "Net", "usb_rndis", "NETWORK")]
    [InlineData(@"USB\VID_2357&PID_0109\00E04C0001", "TP-Link Wireless USB Adapter", "Net", "netr28ux", "NETWORK")]
    // bluetooth
    [InlineData(@"USB\VID_8087&PID_0026\5&1234&0&10", "Intel(R) Wireless Bluetooth(R)", "Bluetooth", "BTHUSB", "BLUETOOTH")]
    [InlineData(@"BTHENUM\{0000110B-0000-1000-8000-00805F9B34FB}_LOCALMFG&0002\7&ABC&0&001122334455_C00000000", "Tai nghe", "Bluetooth", null, "BLUETOOTH")]
    // camera
    [InlineData(@"USB\VID_046D&PID_085B&MI_00\7&5A1&0&0000", "Logitech Webcam C925e", "Camera", "usbvideo", "CAMERA")]
    [InlineData(@"USB\VID_04A9&PID_1912\ABCDEF", "Canon LiDE 400", "Image", "usbscan", "CAMERA")]
    // audio
    [InlineData(@"USB\VID_046D&PID_0A87&MI_00\7&1&0&0000", "Logitech G430 Headset", "MEDIA", "usbaudio", "AUDIO")]
    [InlineData(@"USB\VID_1B3F&PID_2008&MI_00\6&1&0&0000", "USB Audio Device", "AudioEndpoint", null, "AUDIO")]
    // HID
    [InlineData(@"HID\VID_046D&PID_C52B&MI_00\7&2A1&0&0000", "HID Keyboard Device", "Keyboard", "kbdhid", "HID")]
    [InlineData(@"HID\VID_046D&PID_C077\7&1A2&0&0000", "HID-compliant mouse", "Mouse", "mouhid", "HID")]
    [InlineData(@"USB\VID_046D&PID_C077\5&1&0&2", "USB Input Device", "HIDClass", "HidUsb", "HID")]
    [InlineData(@"HID\VID_045E&PID_028E&IG_00\8&1&0&0000", "XINPUT compatible HID device", "HIDClass", "HidUsb", "HID")]
    // other
    [InlineData(@"USB\VID_1A86&PID_7523\5&1&0&3", "USB-SERIAL CH340 (COM3)", "Ports", "CH341SER_A64", "OTHER")]
    [InlineData(@"USB\VID_0483&PID_DF11\1234", "STM Device in DFU Mode", "USBDevice", "WinUSB", "OTHER")]
    [InlineData(@"USB\VID_04F9&PID_0042\E12345", "Brother HL-1110", "Printer", "usbprint", "OTHER")]
    public void Classify_Table(string id, string name, string? pnpClass, string? service, string expected)
        => Assert.Equal(expected, UsbClassifier.Classify(new UsbComponent(id, name, pnpClass, service)));

    [Theory]
    [InlineData(@"USB\ROOT_HUB30\4&1A2B3C4D&0&0", "USB Root Hub (USB 3.0)", "USB", "USBHUB3")]
    [InlineData(@"USB\VID_05E3&PID_0610\5&1&0&1", "Generic USB Hub", "USB", "usbhub")]
    [InlineData(@"USB\VID_046D&PID_C52B\5&1&0&3", "USB Composite Device", "USB", "usbccgp")]
    [InlineData(@"PCI\VEN_8086&DEV_A36D&SUBSYS_00000000&REV_10\3&11583659&1&A0", "USB xHCI Compliant Host Controller", "USB", "USBXHCI")]
    [InlineData(@"USB\VID_2109&PID_2817\000000000", "USB Hub", "USB", null)]
    [InlineData(@"ACPI\PNP0303\4&1", "Standard PS/2 Keyboard", "Keyboard", "i8042prt")]
    [InlineData(@"SCSI\DISK&VEN_NVME&PROD_SAMSUNG\5&1", "Samsung SSD 980", "DiskDrive", "disk")]
    [InlineData(@"STORAGE\VOLUME\{GUID}#0000000000100000", "Volume", "Volume", "volume")]
    [InlineData("", "nothing", "USB", null)]
    public void Classify_IgnoresHubsControllersCompositeAndOtherBuses(string id, string name, string? pnpClass, string? service)
        => Assert.Null(UsbClassifier.Classify(new UsbComponent(id, name, pnpClass, service)));

    [Theory]
    [InlineData(@"USB\VID_0781&PID_5567\4C53", "0781", "5567")]
    [InlineData(@"usb\vid_04e8&pid_6860&mi_00\6&2&0&0000", "04E8", "6860")]
    [InlineData(@"HID\{00001124-0000-1000-8000-00805F9B34FB}_VID&0002046D_PID&B023&COL01\9&1", "046D", "B023")]
    [InlineData(@"USBSTOR\DISK&VEN_SANDISK&PROD_CRUZER\4C53&0", null, null)]
    [InlineData(null, null, null)]
    public void ParseVidPid(string? id, string? vid, string? pid)
    {
        (string? v, string? p) = UsbClassifier.ParseVidPid(id);
        Assert.Equal(vid, v);
        Assert.Equal(pid, p);
    }

    [Fact]
    public void DangerOrder_IsDocumented()
    {
        string[] order = { "NETWORK", "STORAGE", "PHONE", "BLUETOOTH", "CAMERA", "AUDIO", "OTHER", "HID" };
        for (int i = 0; i + 1 < order.Length; i++)
        {
            Assert.True(UsbClassifier.Danger(order[i]) > UsbClassifier.Danger(order[i + 1]), order[i]);
        }

        Assert.True(UsbClassifier.IsExamViolation("STORAGE"));
        Assert.True(UsbClassifier.IsExamViolation("PHONE"));
        Assert.True(UsbClassifier.IsExamViolation("NETWORK"));
        Assert.False(UsbClassifier.IsExamViolation("HID"));
        Assert.False(UsbClassifier.IsExamViolation("CAMERA"));
        Assert.False(UsbClassifier.IsExamViolation("BLUETOOTH"));
    }

    [Theory]
    [InlineData(@"USB\VID_0781&PID_5567\4C530001231109115260", "4C530001231109115260")]
    [InlineData(@"USBSTOR\DISK&VEN_SANDISK&PROD_CRUZER_BLADE&REV_1.00\4C530001231109115260&0", "4C530001231109115260")]
    [InlineData(@"USB\VID_046D&PID_C52B&MI_00\7&2A1&0&0000", "7&2A1&0")]
    public void SerialOf(string id, string expected) => Assert.Equal(expected, UsbClassifier.SerialOf(id));

    // ---- grouping ----

    private static ClassifiedUsbComponent D(string id, string name, string? cls, string? svc)
        => UsbClassifier.Describe(new UsbComponent(id, name, cls, svc))!;

    [Fact]
    public void Group_UsbStick_ParentAndDiskBecomeOneStorageEvent_WithFriendlyName()
    {
        var parts = new[]
        {
            D(@"USB\VID_0781&PID_5567\4C530001231109115260", "USB Mass Storage Device", "USB", "USBSTOR"),
            D(@"USBSTOR\DISK&VEN_SANDISK&PROD_CRUZER_BLADE&REV_1.00\4C530001231109115260&0", "SanDisk Cruzer Blade USB Device", "DiskDrive", "disk"),
            D(@"SWD\WPDBUSENUM\_??_USBSTOR#DISK&VEN_SANDISK&PROD_CRUZER_BLADE&REV_1.00#4C530001231109115260&0#{53F56307}", "E:\\", "WPD", "WUDFWpdFs"),
        };
        List<UsbEventPayload> events = UsbClassifier.Group("INSERT", parts);
        UsbEventPayload e = Assert.Single(events);
        Assert.Equal("INSERT", e.Action);
        Assert.Equal("STORAGE", e.DeviceClass);
        Assert.Equal("SanDisk Cruzer Blade USB Device", e.Name);
        Assert.Equal("0781", e.Vid);
        Assert.Equal("5567", e.Pid);
        Assert.StartsWith(@"USBSTOR\DISK&VEN_SANDISK", e.InstanceId);
    }

    [Fact]
    public void Group_KeyboardWithStorage_PicksMostDangerous()
    {
        var parts = new[]
        {
            D(@"USB\VID_1234&PID_ABCD&MI_00\7&1&0&0000", "USB Input Device", "HIDClass", "HidUsb"),
            D(@"HID\VID_1234&PID_ABCD&MI_00\8&1&0&0000", "HID Keyboard Device", "Keyboard", "kbdhid"),
            D(@"USB\VID_1234&PID_ABCD&MI_01\7&1&0&0001", "USB Mass Storage Device", "USB", "USBSTOR"),
        };
        UsbEventPayload e = Assert.Single(UsbClassifier.Group("INSERT", parts));
        Assert.Equal("STORAGE", e.DeviceClass);
        Assert.Equal("1234", e.Vid);
    }

    [Fact]
    public void Group_PhoneTethering_NetworkBeatsPhone()
    {
        var parts = new[]
        {
            D(@"USB\VID_04E8&PID_6863&MI_00\6&1&0&0000", "Remote NDIS based Internet Sharing Device", "Net", "usb_rndis"),
            D(@"USB\VID_04E8&PID_6863&MI_02\6&1&0&0002", "Galaxy", "WPD", "WUDFWpdMtp"),
        };
        Assert.Equal("NETWORK", Assert.Single(UsbClassifier.Group("INSERT", parts)).DeviceClass);
    }

    [Fact]
    public void Group_DifferentDevices_StaySeparate_OrphanWithoutMatchStaysAlone()
    {
        var parts = new[]
        {
            D(@"HID\VID_046D&PID_C077\7&1A2&0&0000", "HID-compliant mouse", "Mouse", "mouhid"),
            D(@"USB\VID_046D&PID_085B&MI_00\7&5A1&0&0000", "Logitech Webcam C925e", "Camera", "usbvideo"),
            D(@"USBSTOR\DISK&VEN_KINGSTON&PROD_DT\001A2B3C&0", "Kingston DataTraveler", "DiskDrive", "disk"),
        };
        List<UsbEventPayload> events = UsbClassifier.Group("INSERT", parts);
        Assert.Equal(3, events.Count);
        Assert.Contains(events, e => e.DeviceClass == "HID" && e.Vid == "046D" && e.Pid == "C077");
        Assert.Contains(events, e => e.DeviceClass == "CAMERA" && e.Pid == "085B");
        Assert.Contains(events, e => e.DeviceClass == "STORAGE" && e.Vid == null && e.Pid == null);
    }

    [Fact]
    public void Group_OrphanJoinsTheOnlyVidGroup()
    {
        var parts = new[]
        {
            D(@"USB\VID_0951&PID_1666\ABCDEF", "USB Mass Storage Device", "USB", "USBSTOR"),
            D(@"USBSTOR\DISK&VEN_KINGSTON&PROD_DT\OTHERSERIAL&0", "Kingston DataTraveler 3.0 USB Device", "DiskDrive", "disk"),
        };
        UsbEventPayload e = Assert.Single(UsbClassifier.Group("REMOVE", parts));
        Assert.Equal("REMOVE", e.Action);
        Assert.Equal("Kingston DataTraveler 3.0 USB Device", e.Name);
        Assert.Equal("0951", e.Vid);
    }

    [Fact]
    public void UsbEvent_JsonShape_AndLimits()
    {
        UsbEventPayload e = UsbEventPayload.Create("INSERT", "STORAGE", new string('n', 150), "0781", "5567", new string('i', 250));
        JsonElement j = Json(e);
        Assert.Equal("INSERT", j.GetProperty("action").GetString());
        Assert.Equal("STORAGE", j.GetProperty("deviceClass").GetString());
        Assert.Equal(120, j.GetProperty("name").GetString()!.Length);
        Assert.Equal("0781", j.GetProperty("vid").GetString());
        Assert.Equal("5567", j.GetProperty("pid").GetString());
        Assert.Equal(200, j.GetProperty("instanceId").GetString()!.Length);

        JsonElement n = Json(UsbEventPayload.Create("REMOVE", "OTHER", "  ", null, null, "X"));
        Assert.Equal(JsonValueKind.Null, n.GetProperty("vid").ValueKind);
        Assert.Equal(JsonValueKind.Null, n.GetProperty("pid").ValueKind);
        Assert.False(string.IsNullOrWhiteSpace(n.GetProperty("name").GetString()));
    }

    // ---- snapshot diff + 2 s window ----

    private static readonly UsbComponent Mouse = new(@"HID\VID_046D&PID_C077\7&1A2&0&0000", "HID-compliant mouse", "Mouse", "mouhid");
    private static readonly UsbComponent Hub = new(@"USB\ROOT_HUB30\4&1&0&0", "USB Root Hub (USB 3.0)", "USB", "USBHUB3");
    private static readonly UsbComponent StickParent = new(@"USB\VID_0781&PID_5567\4C530001231109115260", "USB Mass Storage Device", "USB", "USBSTOR");
    private static readonly UsbComponent StickDisk = new(@"USBSTOR\DISK&VEN_SANDISK&PROD_CRUZER_BLADE&REV_1.00\4C530001231109115260&0", "SanDisk Cruzer Blade USB Device", "DiskDrive", "disk");

    [Fact]
    public void Tracker_StartupSnapshot_IsNotReported()
    {
        var t = new UsbTracker();
        t.Observe(new[] { Mouse, Hub, StickParent, StickDisk }, 0);
        Assert.True(t.HasSnapshot);
        Assert.Empty(t.Flush(10_000));
    }

    [Fact]
    public void Tracker_Insert_GroupedAfterTwoSeconds()
    {
        var t = new UsbTracker();
        t.Observe(new[] { Mouse, Hub }, 0);
        t.Observe(new[] { Mouse, Hub, StickParent }, 1000);
        Assert.Empty(t.Flush(1500));
        t.Observe(new[] { Mouse, Hub, StickParent, StickDisk }, 2500); // disk appears 1.5 s later
        Assert.Empty(t.Flush(2999));
        UsbEventPayload e = Assert.Single(t.Flush(3000));
        Assert.Equal("INSERT", e.Action);
        Assert.Equal("STORAGE", e.DeviceClass);
        Assert.Equal("SanDisk Cruzer Blade USB Device", e.Name);
        Assert.Empty(t.Flush(9000)); // nothing reported twice
    }

    [Fact]
    public void Tracker_Remove_ReportsOnlyDiff()
    {
        var t = new UsbTracker();
        t.Observe(new[] { Mouse, StickParent, StickDisk }, 0);
        t.Observe(new[] { Mouse }, 100);
        UsbEventPayload e = Assert.Single(t.Flush(2100));
        Assert.Equal("REMOVE", e.Action);
        Assert.Equal("STORAGE", e.DeviceClass);
    }

    [Fact]
    public void Tracker_SameScanTwice_NoEvent_AndHubChangesIgnored()
    {
        var t = new UsbTracker();
        t.Observe(new[] { Mouse }, 0);
        t.Observe(new[] { Mouse }, 100);
        t.Observe(new[] { Mouse, Hub }, 200); // hub plugged in: plumbing, never reported
        Assert.Empty(t.Flush(5000));
    }

    [Fact]
    public void Tracker_ReEnumerationInsideWindow_CancelsOut()
    {
        var t = new UsbTracker();
        t.Observe(new[] { Mouse }, 0);
        t.Observe(Array.Empty<UsbComponent>(), 100); // USB reset: gone…
        t.Observe(new[] { Mouse }, 600);              // …and back
        Assert.Equal(0, t.PendingCount);
        Assert.Empty(t.Flush(5000));
    }

    [Fact]
    public void Tracker_InsertAndRemoveOfDifferentDevices_BothReported()
    {
        var t = new UsbTracker();
        t.Observe(new[] { Mouse }, 0);
        t.Observe(new[] { StickParent, StickDisk }, 100);
        List<UsbEventPayload> events = t.Flush(2100);
        Assert.Equal(2, events.Count);
        Assert.Equal("INSERT", events[0].Action);
        Assert.Equal("STORAGE", events[0].DeviceClass);
        Assert.Equal("REMOVE", events[1].Action);
        Assert.Equal("HID", events[1].DeviceClass);
    }

    [Fact]
    public void UsbViolationDetails_ClassAndName()
        => Assert.Equal("STORAGE: SanDisk Cruzer Blade USB Device", ExamController.UsbViolationDetails("STORAGE", "SanDisk Cruzer Blade USB Device"));

    // =====================================================================
    // Multi-monitor Remote
    // =====================================================================

    private static readonly MonitorInfo Primary = new(@"\\.\DISPLAY1", new Rectangle(0, 0, 1920, 1080), true);
    private static readonly MonitorInfo Left = new(@"\\.\DISPLAY2", new Rectangle(-1600, 180, 1600, 900), false);
    private static readonly MonitorInfo Right = new(@"\\.\DISPLAY3", new Rectangle(1920, 0, 1280, 1024), false);

    [Fact]
    public void Monitors_PrimaryFirst_ThenLeftToRight()
    {
        List<MonitorInfo> ordered = RemoteMonitors.Order(new[] { Right, Left, Primary });
        Assert.Equal(new[] { Primary, Left, Right }, ordered);
    }

    [Fact]
    public void RemoteInfo_JsonShape()
    {
        List<MonitorInfo> ordered = RemoteMonitors.Order(new[] { Primary, Left });
        JsonElement j = Json(RemoteMonitors.ToPayload(ordered, 1));
        Assert.Equal(1, j.GetProperty("current").GetInt32());
        JsonElement m0 = j.GetProperty("monitors")[0];
        Assert.Equal(0, m0.GetProperty("index").GetInt32());
        Assert.Equal(@"\\.\DISPLAY1", m0.GetProperty("name").GetString());
        Assert.Equal(1920, m0.GetProperty("width").GetInt32());
        Assert.Equal(1080, m0.GetProperty("height").GetInt32());
        Assert.True(m0.GetProperty("primary").GetBoolean());
        JsonElement m1 = j.GetProperty("monitors")[1];
        Assert.Equal(1600, m1.GetProperty("width").GetInt32());
        Assert.False(m1.GetProperty("primary").GetBoolean());
    }

    [Fact]
    public void RemoteInfo_UnknownCurrent_FallsBackToPrimary()
    {
        Assert.Equal(0, RemoteMonitors.ToPayload(new[] { Primary }, 3).Current);
        Assert.Equal(0, RemoteMonitors.Resolve(-1, 2));
        Assert.Equal(1, RemoteMonitors.Resolve(1, 2));
        Assert.Equal(0, RemoteMonitors.Resolve(2, 2));
    }

    [Fact]
    public void RemoteMonitorPayload_Parses()
    {
        Assert.Equal(1, ProtocolJson.Parse<RemoteMonitorPayload>("{\"index\":1}"u8.ToArray())!.Index);
        Assert.Null(ProtocolJson.TryParse<RemoteMonitorPayload>("{\"index\":1.5}"u8.ToArray(), "REMOTE_MONITOR")?.Index);
    }

    [Fact]
    public void VirtualBounds_IncludesNegativeMonitor()
        => Assert.Equal(new Rectangle(-1600, 0, 4800, 1080),
            RemoteMonitors.VirtualBounds(new[] { Primary, Left, Right }));

    [Fact]
    public void ToPixel_MapsOntoMonitorWithNegativeX()
    {
        Assert.Equal(new Point(-1600, 180), RemoteMonitors.ToPixel(0, 0, Left.Bounds));
        Assert.Equal(new Point(-1, 1079), RemoteMonitors.ToPixel(1, 1, Left.Bounds));
        Assert.Equal(new Point(-800, 630), RemoteMonitors.ToPixel(0.5, 0.5, Left.Bounds));
        Assert.Equal(new Point(-1600, 180), RemoteMonitors.ToPixel(double.NaN, -3, Left.Bounds)); // clamped
    }

    [Fact]
    public void MapInput_LeftMonitor_ToVirtualDesktopAbsolute()
    {
        Rectangle virt = RemoteMonitors.VirtualBounds(new[] { Primary, Left }); // (-1600,0) 3520×1080
        Assert.Equal(new Rectangle(-1600, 0, 3520, 1080), virt);

        (int x0, int y0) = RemoteMonitors.MapInput(0, 0, Left.Bounds, virt);
        Assert.Equal(0, x0);                                      // left edge of the virtual desktop
        Assert.Equal((int)Math.Round(180 * 65535.0 / 1079), y0);

        (int x1, int _) = RemoteMonitors.MapInput(1, 1, Left.Bounds, virt);
        Assert.Equal((int)Math.Round(1599 * 65535.0 / 3519), x1); // last pixel of the left display (x = -1)

        (int px, int py) = RemoteMonitors.MapInput(0, 0, Primary.Bounds, virt);
        Assert.Equal((int)Math.Round(1600 * 65535.0 / 3519), px); // primary origin is 1600 px into the desktop
        Assert.Equal(0, py);

        (int ex, int ey) = RemoteMonitors.MapInput(1, 1, Primary.Bounds, virt);
        Assert.Equal(65535, ex);
        Assert.Equal(65535, ey);
    }

    [Fact]
    public void MapInput_SingleMonitor_MatchesFullRange()
    {
        (int x, int y) = RemoteMonitors.MapInput(0.5, 0.25, Primary.Bounds, Primary.Bounds);
        Assert.InRange(x, 32700, 32800);
        Assert.InRange(y, 16300, 16450);
    }

    // =====================================================================
    // Clipboard
    // =====================================================================

    [Fact]
    public void Clipboard_AllowedOnlyWhileStreamingOutsideKiosk()
    {
        Assert.True(ClipboardBridge.IsAllowed(streaming: true, kiosk: false));
        Assert.False(ClipboardBridge.IsAllowed(streaming: true, kiosk: true));
        Assert.False(ClipboardBridge.IsAllowed(streaming: false, kiosk: false));
        Assert.False(ClipboardBridge.IsAllowed(streaming: false, kiosk: true));
    }

    [Fact]
    public void ClipboardData_Truncation()
    {
        ClipboardDataPayload ok = ClipboardDataPayload.Create("c-7f3a", new string('a', 65536));
        Assert.Equal(65536, ok.Text.Length);
        Assert.False(ok.Truncated);

        ClipboardDataPayload cut = ClipboardDataPayload.Create("c-7f3a", new string('a', 70000));
        Assert.Equal(65536, cut.Text.Length);
        Assert.True(cut.Truncated);

        // never split a surrogate pair at the cut
        string emoji = new string('a', 65535) + "😀" + "tail";
        ClipboardDataPayload s = ClipboardDataPayload.Create(null, emoji);
        Assert.Equal(65535, s.Text.Length);
        Assert.True(s.Truncated);

        ClipboardDataPayload none = ClipboardDataPayload.Create("r", null);
        Assert.Equal(string.Empty, none.Text);
        Assert.False(none.Truncated);
    }

    [Fact]
    public void ClipboardData_JsonShape()
    {
        JsonElement j = Json(ClipboardDataPayload.Create("c-7f3a", "Lỗi: undefined reference"));
        Assert.Equal("c-7f3a", j.GetProperty("requestId").GetString());
        Assert.Equal("Lỗi: undefined reference", j.GetProperty("text").GetString());
        Assert.False(j.GetProperty("truncated").GetBoolean());
        Assert.Equal("#include <stdio.h>", ProtocolJson.Parse<ClipboardSetPayload>("{\"text\":\"#include <stdio.h>\"}"u8.ToArray())!.Text);
        Assert.Equal("c-1", ProtocolJson.Parse<ClipboardGetPayload>("{\"requestId\":\"c-1\"}"u8.ToArray())!.RequestId);
    }

    private sealed class FakeClipboard : IClipboardPlatform
    {
        public string? Content;
        public int FailuresLeft;
        public int Calls;

        public string? GetText()
        {
            Calls++;
            if (FailuresLeft-- > 0)
            {
                throw new ExternalException("Requested Clipboard operation did not succeed.");
            }

            return Content;
        }

        public void SetText(string text)
        {
            Calls++;
            if (FailuresLeft-- > 0)
            {
                throw new ExternalException("Requested Clipboard operation did not succeed.");
            }

            Content = text;
        }
    }

    private static ClipboardBridge Bridge(FakeClipboard fake) => new(fake, _ => Task.CompletedTask);

    [Fact]
    public async Task ClipboardSet_RetriesWhileLocked()
    {
        var fake = new FakeClipboard { FailuresLeft = 2 };
        Assert.True(await Bridge(fake).SetAsync("#include <stdio.h>", allowed: true));
        Assert.Equal("#include <stdio.h>", fake.Content);
        Assert.Equal(3, fake.Calls);
    }

    [Fact]
    public async Task ClipboardSet_GivesUpAfterThreeAttempts()
    {
        var fake = new FakeClipboard { FailuresLeft = 5 };
        Assert.False(await Bridge(fake).SetAsync("x", allowed: true));
        Assert.Equal(ClipboardBridge.Attempts, fake.Calls);
        Assert.Null(fake.Content);
    }

    [Fact]
    public async Task ClipboardSet_NotAllowedOrEmpty_Ignored_LongTextCut()
    {
        var fake = new FakeClipboard();
        Assert.False(await Bridge(fake).SetAsync("x", allowed: false));
        Assert.False(await Bridge(fake).SetAsync("", allowed: true));
        Assert.Equal(0, fake.Calls);

        Assert.True(await Bridge(fake).SetAsync(new string('z', 70000), allowed: true));
        Assert.Equal(65536, fake.Content!.Length);
    }

    [Fact]
    public async Task ClipboardGet_NotAllowed_ReturnsEmpty_WithoutTouchingClipboard()
    {
        var fake = new FakeClipboard { Content = "bí mật" };
        ClipboardDataPayload r = await Bridge(fake).GetAsync("c-1", allowed: false);
        Assert.Equal("c-1", r.RequestId);
        Assert.Equal(string.Empty, r.Text);
        Assert.Equal(0, fake.Calls);
    }

    [Fact]
    public async Task ClipboardGet_NoText_Empty_LockedRetried_LongTruncated()
    {
        Assert.Equal(string.Empty, (await Bridge(new FakeClipboard()).GetAsync("a", true)).Text);

        var locked = new FakeClipboard { Content = "abc", FailuresLeft = 1 };
        Assert.Equal("abc", (await Bridge(locked).GetAsync("b", true)).Text);

        var stuck = new FakeClipboard { Content = "abc", FailuresLeft = 9 };
        Assert.Equal(string.Empty, (await Bridge(stuck).GetAsync("c", true)).Text);

        ClipboardDataPayload big = await Bridge(new FakeClipboard { Content = new string('q', 100_000) }).GetAsync("d", true);
        Assert.True(big.Truncated);
        Assert.Equal(65536, big.Text.Length);
    }
}
