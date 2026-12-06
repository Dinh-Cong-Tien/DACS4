using System.Runtime.InteropServices;
using LabAgent.Logging;
using LabAgent.Net;

namespace LabAgent.Remote;

/// <summary>Clipboard access (production: WinForms <see cref="Clipboard"/> on the STA UI thread; tests: a fake).</summary>
public interface IClipboardPlatform
{
    /// <summary>Unicode text on the clipboard, null when there is none. Throws <see cref="ExternalException"/> when locked.</summary>
    string? GetText();

    /// <summary>Throws <see cref="ExternalException"/> when the clipboard is locked by another program.</summary>
    void SetText(string text);
}

internal sealed class WinFormsClipboardPlatform : IClipboardPlatform
{
    public string? GetText() => Clipboard.ContainsText(TextDataFormat.UnicodeText) ? Clipboard.GetText(TextDataFormat.UnicodeText) : null;

    public void SetText(string text) => Clipboard.SetText(text, TextDataFormat.UnicodeText);
}

/// <summary>
/// v1.12 <c>CLIPBOARD_SET</c> / <c>CLIPBOARD_GET</c> (docs/01 0x0019–0x001B, docs/04 §17). Must be called on the UI
/// (STA) thread; retries (3 attempts, 100 ms apart, awaited – the UI thread is never blocked) while another program
/// holds the clipboard.
/// </summary>
public sealed class ClipboardBridge
{
    public const int Attempts = 3;
    public const int RetryDelayMs = 100;

    private readonly IClipboardPlatform _platform;
    private readonly Func<int, Task> _delay;

    public ClipboardBridge(IClipboardPlatform? platform = null, Func<int, Task>? delay = null)
    {
        _platform = platform ?? new WinFormsClipboardPlatform();
        _delay = delay ?? (ms => Task.Delay(ms));
    }

    /// <summary>Pure: clipboard commands are honoured only while streaming Remote and not in a Kiosk exam.</summary>
    public static bool IsAllowed(bool streaming, bool kiosk) => streaming && !kiosk;

    /// <summary>
    /// Puts <paramref name="text"/> (cut to 65 536 chars) on the clipboard. Not allowed / empty → ignored (false).
    /// </summary>
    public async Task<bool> SetAsync(string? text, bool allowed)
    {
        if (!allowed)
        {
            Log.Info("CLIPBOARD_SET ignored: not streaming Remote or in a Kiosk exam");
            return false;
        }

        (string t, bool truncated) = ClipboardDataPayload.Truncate(text);
        if (t.Length == 0)
        {
            return false;
        }

        for (int attempt = 1; attempt <= Attempts; attempt++)
        {
            try
            {
                _platform.SetText(t);
                Log.Info($"CLIPBOARD_SET: {t.Length} chars{(truncated ? " (truncated)" : string.Empty)}");
                return true;
            }
            catch (ExternalException ex)
            {
                if (attempt == Attempts)
                {
                    Log.Warn("CLIPBOARD_SET failed: clipboard busy", ex);
                    return false;
                }
            }

            await _delay(RetryDelayMs);
        }

        return false;
    }

    /// <summary>
    /// The <c>CLIPBOARD_DATA</c> reply: clipboard text (cut to 65 536, <c>truncated</c>), or <c>""</c> when there is
    /// no text, it is not allowed or the clipboard stays locked.
    /// </summary>
    public async Task<ClipboardDataPayload> GetAsync(string? requestId, bool allowed)
    {
        if (!allowed)
        {
            Log.Info("CLIPBOARD_GET answered empty: not streaming Remote or in a Kiosk exam");
            return ClipboardDataPayload.Create(requestId, null);
        }

        for (int attempt = 1; attempt <= Attempts; attempt++)
        {
            try
            {
                return ClipboardDataPayload.Create(requestId, _platform.GetText());
            }
            catch (ExternalException ex)
            {
                if (attempt == Attempts)
                {
                    Log.Warn("CLIPBOARD_GET failed: clipboard busy", ex);
                    break;
                }
            }

            await _delay(RetryDelayMs);
        }

        return ClipboardDataPayload.Create(requestId, null);
    }
}
