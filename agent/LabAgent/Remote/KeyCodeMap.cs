namespace LabAgent.Remote;

/// <summary>Browser <c>KeyboardEvent.code</c> → Win32 virtual key (docs/04 §4 table). Unknown codes → null (ignored).</summary>
public static class KeyCodeMap
{
    public readonly record struct VirtualKey(ushort Vk, bool Extended);

    private static readonly Dictionary<string, VirtualKey> Map = Build();

    public static VirtualKey? Lookup(string? code)
        => code != null && Map.TryGetValue(code, out VirtualKey vk) ? vk : null;

    private static Dictionary<string, VirtualKey> Build()
    {
        var map = new Dictionary<string, VirtualKey>(StringComparer.Ordinal);
        for (char c = 'A'; c <= 'Z'; c++)
        {
            map["Key" + c] = new VirtualKey(c, false);               // 0x41..0x5A
        }

        for (int d = 0; d <= 9; d++)
        {
            map["Digit" + d] = new VirtualKey((ushort)(0x30 + d), false);
        }

        for (int f = 1; f <= 12; f++)
        {
            map["F" + f] = new VirtualKey((ushort)(0x70 + f - 1), false);
        }

        void Add(string code, ushort vk, bool extended = false) => map[code] = new VirtualKey(vk, extended);

        Add("Enter", 0x0D);
        Add("Backspace", 0x08);
        Add("Tab", 0x09);
        Add("Escape", 0x1B);
        Add("Space", 0x20);

        // Navigation keys need KEYEVENTF_EXTENDEDKEY.
        Add("ArrowLeft", 0x25, true);
        Add("ArrowUp", 0x26, true);
        Add("ArrowRight", 0x27, true);
        Add("ArrowDown", 0x28, true);
        Add("Delete", 0x2E, true);
        Add("Home", 0x24, true);
        Add("End", 0x23, true);
        Add("PageUp", 0x21, true);
        Add("PageDown", 0x22, true);

        Add("ShiftLeft", 0x10);
        Add("ShiftRight", 0x10);
        Add("ControlLeft", 0x11);
        Add("ControlRight", 0x11, true);
        Add("AltLeft", 0x12);
        Add("AltRight", 0x12, true);

        Add("Minus", 0xBD);
        Add("Equal", 0xBB);
        Add("BracketLeft", 0xDB);
        Add("BracketRight", 0xDD);
        Add("Backslash", 0xDC);
        Add("Semicolon", 0xBA);
        Add("Quote", 0xDE);
        Add("Comma", 0xBC);
        Add("Period", 0xBE);
        Add("Slash", 0xBF);
        Add("Backquote", 0xC0);
        return map;
    }
}
