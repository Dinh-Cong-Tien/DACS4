using System.Buffers.Binary;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json.Serialization;
using LabAgent.Net;

namespace LabAgent.Exam;

/// <summary>
/// v1.15 JSON part of <c>0x0025 VIOLATION_EVIDENCE</c> (docs/01, docs/04 §18). <c>violationType</c> is null for
/// <c>MANUAL</c>; <c>foregroundTitle</c> may be null.
/// </summary>
public sealed record ViolationEvidenceMeta(
    [property: JsonPropertyName("examId")] int ExamId,
    [property: JsonPropertyName("eventId")] string EventId,
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("violationType")] string? ViolationType,
    [property: JsonPropertyName("capturedAt")] string CapturedAt,
    [property: JsonPropertyName("foregroundProcess")] string? ForegroundProcess,
    [property: JsonPropertyName("foregroundTitle")] string? ForegroundTitle,
    [property: JsonPropertyName("screens")] int Screens)
{
    public const string KindViolation = "VIOLATION";
    public const string KindManual = "MANUAL";
    public const int MaxProcessLength = 120;
    public const int MaxTitleLength = 200;

    /// <summary>Local ISO-8601 without offset, seconds precision ("2026-12-05T09:31:02").</summary>
    public static string FormatCapturedAt(DateTime local) => local.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture);
}

/// <summary>v1.15 <c>0x0026 CAPTURE_EVIDENCE</c> (S→A): the teacher pressed "Chụp màn hình ngay".</summary>
public sealed record CaptureEvidenceRequest(
    [property: JsonPropertyName("examId")] int ExamId,
    [property: JsonPropertyName("requestId")] string? RequestId);

/// <summary>v1.15 evidence helpers: event ids and the binary <c>VIOLATION_EVIDENCE</c> payload.</summary>
public static class EvidencePayload
{
    public const string SeverityWarn = "WARN";
    public const string SeverityInfo = "INFO";
    public const int MaxEventIdLength = 40;

    /// <summary>Server bounds (docs/01 0x0025): JSON 2..16384 bytes.</summary>
    public const int MinJsonLength = 2;
    public const int MaxJsonLength = 16384;

    /// <summary>"e-" + 8 lowercase hex digits (cryptographic RNG – unique enough within one exam).</summary>
    public static string NewEventId()
    {
        Span<byte> b = stackalloc byte[4];
        RandomNumberGenerator.Fill(b);
        return "e-" + Convert.ToHexString(b).ToLowerInvariant();
    }

    /// <summary><c>eventId</c> / <c>requestId</c> rule: 1..40 characters of <c>[A-Za-z0-9_-]</c>.</summary>
    public static bool IsValidEventId(string? id)
    {
        if (string.IsNullOrEmpty(id) || id.Length > MaxEventIdLength)
        {
            return false;
        }

        foreach (char c in id)
        {
            if (!(c is (>= 'a' and <= 'z') or (>= 'A' and <= 'Z') or (>= '0' and <= '9') or '_' or '-'))
            {
                return false;
            }
        }

        return true;
    }

    /// <summary><c>[4 byte Big-Endian J][J byte JSON UTF-8][JPEG]</c>.</summary>
    public static byte[] Encode(ReadOnlySpan<byte> json, ReadOnlySpan<byte> jpeg)
    {
        var payload = new byte[4 + json.Length + jpeg.Length];
        BinaryPrimitives.WriteUInt32BigEndian(payload, (uint)json.Length);
        json.CopyTo(payload.AsSpan(4));
        jpeg.CopyTo(payload.AsSpan(4 + json.Length));
        return payload;
    }

    public static byte[] Encode(ViolationEvidenceMeta meta, ReadOnlySpan<byte> jpeg) => Encode(ProtocolJson.Serialize(meta), jpeg);

    /// <summary>Inverse of <see cref="Encode(ReadOnlySpan{byte}, ReadOnlySpan{byte})"/>; false when the length prefix is impossible.</summary>
    public static bool TryDecode(byte[] payload, out byte[] json, out byte[] jpeg)
    {
        json = Array.Empty<byte>();
        jpeg = Array.Empty<byte>();
        if (payload.Length < 4)
        {
            return false;
        }

        uint j = BinaryPrimitives.ReadUInt32BigEndian(payload);
        if (j > (uint)(payload.Length - 4))
        {
            return false;
        }

        json = payload.AsSpan(4, (int)j).ToArray();
        jpeg = payload.AsSpan(4 + (int)j).ToArray();
        return true;
    }
}
