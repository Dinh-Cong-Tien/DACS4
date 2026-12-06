namespace LabAgent.Exam;

/// <summary>
/// v1.9 (docs/02 Mục 4): ảnh minh họa của câu hỏi là data URL <c>data:image/png;base64,…</c> hoặc
/// <c>data:image/jpeg;base64,…</c>, ảnh sau giải mã ≤ 512 KB. Logic thuần (không GDI+) để kiểm thử được;
/// ảnh không hợp lệ / quá lớn → bỏ qua (Kiosk vẫn hiện câu hỏi, chỉ thiếu ảnh).
/// </summary>
public static class ExamImage
{
    public const int MaxDecodedBytes = 512 * 1024;

    /// <summary>Kích thước ảnh tối đa (pixel) chấp nhận giải nén – tránh ảnh nhỏ nhưng kích thước khổng lồ.</summary>
    public const int MaxPixelDimension = 4096;

    private static readonly string[] Prefixes =
    {
        "data:image/png;base64,",
        "data:image/jpeg;base64,",
    };

    private static readonly byte[] PngMagic = { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A };

    /// <summary>
    /// Decodes a PNG / JPEG data URL. False (with a short reason for the Debug log) when the prefix is not
    /// png/jpeg, base64 is invalid, the decoded size is over 512 KB or the bytes are not a PNG / JPEG file.
    /// </summary>
    public static bool TryDecodeDataUrl(string? dataUrl, out byte[] bytes, out string? error)
    {
        bytes = Array.Empty<byte>();
        if (string.IsNullOrWhiteSpace(dataUrl))
        {
            error = "empty";
            return false;
        }

        string? prefix = Prefixes.FirstOrDefault(p => dataUrl.StartsWith(p, StringComparison.OrdinalIgnoreCase));
        if (prefix == null)
        {
            error = "not a png/jpeg base64 data URL";
            return false;
        }

        ReadOnlySpan<char> base64 = dataUrl.AsSpan(prefix.Length).Trim();

        // Kiểm tra độ dài trước khi cấp phát: 4 ký tự base64 = 3 byte.
        if ((long)base64.Length / 4 * 3 > MaxDecodedBytes + 3)
        {
            error = $"image larger than {MaxDecodedBytes} bytes";
            return false;
        }

        byte[] buffer = new byte[MaxDecodedBytes + 3];
        if (!Convert.TryFromBase64Chars(base64, buffer, out int written))
        {
            error = "invalid base64";
            return false;
        }

        if (written > MaxDecodedBytes)
        {
            error = $"image larger than {MaxDecodedBytes} bytes";
            return false;
        }

        bool png = prefix.Contains("png", StringComparison.Ordinal);
        ReadOnlySpan<byte> data = buffer.AsSpan(0, written);
        bool magicOk = png
            ? data.StartsWith(PngMagic)
            : data.Length >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF;
        if (!magicOk)
        {
            error = png ? "not a PNG file" : "not a JPEG file";
            return false;
        }

        bytes = data.ToArray();
        error = null;
        return true;
    }

    /// <summary>
    /// Size to draw an image of <paramref name="width"/>×<paramref name="height"/> pixels: never wider than
    /// <paramref name="maxWidth"/>, never taller than <paramref name="maxHeight"/>, never enlarged beyond
    /// <paramref name="naturalScale"/> (DPI factor), aspect ratio kept, at least 1×1.
    /// </summary>
    public static (int Width, int Height) FitSize(int width, int height, int maxWidth, int maxHeight, double naturalScale = 1d)
    {
        if (width <= 0 || height <= 0 || maxWidth <= 0 || maxHeight <= 0)
        {
            return (0, 0);
        }

        double scale = Math.Min(naturalScale > 0 ? naturalScale : 1d, Math.Min(maxWidth / (double)width, maxHeight / (double)height));
        return (Math.Max(1, (int)Math.Round(width * scale)), Math.Max(1, (int)Math.Round(height * scale)));
    }
}
