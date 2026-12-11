using System.Runtime.InteropServices;
using LabAgent.Logging;
using LabAgent.Net;

namespace LabAgent.Remote;

/// <summary>
/// Executes INPUT_EVENT (0x0013) with Win32 <c>SendInput</c> (docs/04 §4, task 3.3). Remembers keys / buttons that
/// are down so <see cref="ReleaseAll"/> can release them on STOP_REMOTE or TCP loss (anti stuck keys).
/// Thread-safe; called from the network reader thread.
/// </summary>
public sealed class InputSimulator
{
    private const uint INPUT_MOUSE = 0;
    private const uint INPUT_KEYBOARD = 1;
    private const uint MOUSEEVENTF_MOVE = 0x0001;
    private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    private const uint MOUSEEVENTF_LEFTUP = 0x0004;
    private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    private const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    private const uint MOUSEEVENTF_WHEEL = 0x0800;
    private const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
    private const uint MOUSEEVENTF_ABSOLUTE = 0x8000;
    private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    private const uint KEYEVENTF_KEYUP = 0x0002;

    private readonly object _gate = new();
    private readonly HashSet<KeyCodeMap.VirtualKey> _keysDown = new();
    private readonly HashSet<int> _buttonsDown = new();

    /// <summary>
    /// v1.12: the display being streamed (docs/04 §17). Set → normalised coordinates map onto that display of the
    /// virtual desktop (MOUSEEVENTF_VIRTUALDESK); null / returns null → the primary screen as before.
    /// </summary>
    public Func<InputTarget?>? TargetProvider { get; set; }

    public void Handle(byte[] payload)
    {
        InputEventPayload? e = ProtocolJson.TryParse<InputEventPayload>(payload, "INPUT_EVENT");
        if (e == null)
        {
            return;
        }

        lock (_gate)
        {
            switch (e.Type)
            {
                case "mouse":
                    HandleMouse(e);
                    break;
                case "key":
                    HandleKey(e);
                    break;
                case "text":
                    HandleText(e.Text);
                    break;
                default:
                    Log.Debug($"INPUT_EVENT with unknown type '{e.Type}' ignored");
                    break;
            }
        }
    }

    /// <summary>Releases every key / mouse button still held down by the remote session.</summary>
    public void ReleaseAll()
    {
        lock (_gate)
        {
            foreach (KeyCodeMap.VirtualKey key in _keysDown)
            {
                SendKey(key, up: true);
            }

            foreach (int btn in _buttonsDown)
            {
                (_, uint upFlag) = ButtonFlags(btn);
                SendMouse(0, 0, 0, upFlag);
            }

            if (_keysDown.Count + _buttonsDown.Count > 0)
            {
                Log.Info($"Released {_keysDown.Count} key(s) and {_buttonsDown.Count} mouse button(s) left down by remote control");
            }

            _keysDown.Clear();
            _buttonsDown.Clear();
        }
    }

    /// <summary>Normalised [0,1] → SendInput absolute coordinates (0..65535) of the primary screen; clamped.</summary>
    public static int ToAbsolute(double? value)
    {
        double v = value is { } d && double.IsFinite(d) ? Math.Clamp(d, 0, 1) : 0;
        return (int)(v * 65535);
    }

    private void HandleMouse(InputEventPayload e)
    {
        int dx;
        int dy;
        uint move = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE;
        InputTarget? target = null;
        try
        {
            target = TargetProvider?.Invoke();
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            Log.Debug("Remote input target unavailable: " + ex.Message);
        }

        if (target is { } t && t.VirtualDesk.Width > 1 && t.VirtualDesk.Height > 1)
        {
            (dx, dy) = RemoteMonitors.MapInput(e.X, e.Y, t.Monitor, t.VirtualDesk);
            move |= MOUSEEVENTF_VIRTUALDESK;
        }
        else
        {
            dx = ToAbsolute(e.X);
            dy = ToAbsolute(e.Y);
        }

        switch (e.Action)
        {
            case "move":
                SendMouse(dx, dy, 0, move);
                break;
            case "down":
            {
                int btn = e.Btn ?? 0;
                if (btn is < 0 or > 2)
                {
                    return;
                }

                SendMouse(dx, dy, 0, move | ButtonFlags(btn).Down);
                _buttonsDown.Add(btn);
                break;
            }

            case "up":
            {
                int btn = e.Btn ?? 0;
                if (btn is < 0 or > 2)
                {
                    return;
                }

                SendMouse(dx, dy, 0, move | ButtonFlags(btn).Up);
                _buttonsDown.Remove(btn);
                break;
            }

            case "wheel":
                // delta: positive = scroll up, multiples of 120 (Win32 convention, docs/01 §3) → mouseData as-is.
                SendMouse(dx, dy, unchecked((uint)(e.Delta ?? 0)), move | MOUSEEVENTF_WHEEL);
                break;
        }
    }

    private void HandleKey(InputEventPayload e)
    {
        KeyCodeMap.VirtualKey? key = KeyCodeMap.Lookup(e.Code);
        if (key is not { } vk)
        {
            return; // not in the table → ignored
        }

        switch (e.Action)
        {
            case "down":
                SendKey(vk, up: false);
                _keysDown.Add(vk);
                break;
            case "up":
                SendKey(vk, up: true);
                _keysDown.Remove(vk);
                break;
        }
    }

    /// <summary>v1.7: max characters of one "text" event (the STOMP relay limits a message to 4 KB).</summary>
    public const int MaxTextLength = 500;

    private const uint KEYEVENTF_UNICODE = 0x0004;
    private const ushort VK_RETURN = 0x0D;
    private const ushort VK_TAB = 0x09;

    /// <summary>
    /// v1.7 <c>{"type":"text","text":"…"}</c>: types the text into the focused window with KEYEVENTF_UNICODE (any
    /// language incl. Vietnamese, independent of the student's keyboard layout / IME); newline → Enter, tab → Tab.
    /// </summary>
    private static void HandleText(string? text)
    {
        List<(ushort Vk, ushort Scan, uint Flags)> plan = PlanText(text);
        if (plan.Count == 0)
        {
            return;
        }

        var inputs = new Input[plan.Count];
        for (int i = 0; i < plan.Count; i++)
        {
            inputs[i] = new Input
            {
                Type = INPUT_KEYBOARD,
                U = new InputUnion { Keyboard = new KeybdInput { Vk = plan[i].Vk, Scan = plan[i].Scan, Flags = plan[i].Flags } },
            };
        }

        if (SendInput((uint)inputs.Length, inputs, Marshal.SizeOf<Input>()) == 0)
        {
            Log.Debug($"SendInput (text) failed, error {Marshal.GetLastWin32Error()}");
        }
    }

    /// <summary>
    /// Pure (unit-tested): down/up pairs for each UTF-16 unit (surrogate pairs sent as two units, as Windows expects),
    /// Enter / Tab as virtual keys, other control characters dropped; text cut to <see cref="MaxTextLength"/>.
    /// </summary>
    public static List<(ushort Vk, ushort Scan, uint Flags)> PlanText(string? text)
    {
        var plan = new List<(ushort, ushort, uint)>();
        if (string.IsNullOrEmpty(text))
        {
            return plan;
        }

        string t = text.Replace("\r\n", "\n").Replace('\r', '\n');
        if (t.Length > MaxTextLength)
        {
            // v1.19: never split a surrogate pair (a lone high surrogate would be typed as U+FFFD)
            t = t[..(char.IsHighSurrogate(t[MaxTextLength - 1]) ? MaxTextLength - 1 : MaxTextLength)];
        }

        foreach (char c in t)
        {
            if (c == '\n' || c == '\t')
            {
                ushort vk = c == '\n' ? VK_RETURN : VK_TAB;
                plan.Add((vk, 0, 0));
                plan.Add((vk, 0, KEYEVENTF_KEYUP));
            }
            else if (!char.IsControl(c))
            {
                plan.Add((0, c, KEYEVENTF_UNICODE));
                plan.Add((0, c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
            }
        }

        return plan;
    }

    private static (uint Down, uint Up) ButtonFlags(int btn) => btn switch
    {
        1 => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
        2 => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
        _ => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
    };

    private static void SendMouse(int dx, int dy, uint mouseData, uint flags)
    {
        var input = new Input
        {
            Type = INPUT_MOUSE,
            U = new InputUnion { Mouse = new MouseInput { Dx = dx, Dy = dy, MouseData = mouseData, Flags = flags } },
        };
        Send(input);
    }

    private static void SendKey(KeyCodeMap.VirtualKey key, bool up)
    {
        uint flags = (key.Extended ? KEYEVENTF_EXTENDEDKEY : 0) | (up ? KEYEVENTF_KEYUP : 0);
        var input = new Input
        {
            Type = INPUT_KEYBOARD,
            U = new InputUnion
            {
                Keyboard = new KeybdInput { Vk = key.Vk, Scan = (ushort)MapVirtualKey(key.Vk, 0), Flags = flags },
            },
        };
        Send(input);
    }

    private static void Send(Input input)
    {
        Input[] inputs = { input };
        if (SendInput(1, inputs, Marshal.SizeOf<Input>()) == 0)
        {
            // Typically UIPI: the foreground window runs elevated (accepted limitation, docs/04 §0).
            Log.Debug($"SendInput failed, error {Marshal.GetLastWin32Error()}");
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Input
    {
        public uint Type;
        public InputUnion U;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)] public MouseInput Mouse;
        [FieldOffset(0)] public KeybdInput Keyboard;
        [FieldOffset(0)] public HardwareInput Hardware;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MouseInput
    {
        public int Dx;
        public int Dy;
        public uint MouseData;
        public uint Flags;
        public uint Time;
        public IntPtr ExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KeybdInput
    {
        public ushort Vk;
        public ushort Scan;
        public uint Flags;
        public uint Time;
        public IntPtr ExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct HardwareInput
    {
        public uint Msg;
        public ushort ParamL;
        public ushort ParamH;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, Input[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    private static extern uint MapVirtualKey(uint uCode, uint uMapType);
}
