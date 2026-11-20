using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.Unicode;

namespace LabAgent.Exam;

/// <summary>
/// One question of <c>START_EXAM (0x0020)</c>. Zero-Knowledge law: there is deliberately no
/// correct-answer member — unknown JSON members (if a buggy server sent one) are ignored.
/// </summary>
public sealed record ExamQuestion(
    [property: JsonPropertyName("id")] int Id,
    [property: JsonPropertyName("question")] string Question,
    [property: JsonPropertyName("options")] IReadOnlyList<string> Options)
{
    /// <summary>
    /// Value sent as <c>selected</c> for an option: its leading letter when the option is written
    /// "A. ..." / "A) ..." (docs/01 example), otherwise the letter of its position.
    /// </summary>
    public static string LetterFor(string? option, int index)
    {
        if (option is { Length: >= 2 } && option[0] is >= 'A' and <= 'F' && option[1] is '.' or ')' or ':')
        {
            return option[0].ToString();
        }

        return ((char)('A' + Math.Clamp(index, 0, 25))).ToString();
    }
}

/// <summary><c>0x0020 START_EXAM</c> (docs/01 §3).</summary>
public sealed record StartExamPayload(
    [property: JsonPropertyName("examId")] int ExamId,
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("durationMinutes")] int DurationMinutes,
    [property: JsonPropertyName("remainingSeconds")] int RemainingSeconds,
    [property: JsonPropertyName("questions")] IReadOnlyList<ExamQuestion> Questions);

/// <summary>One entry of <c>SUBMIT_EXAM.answers</c>; <c>selected</c> is A–F or null (left blank).</summary>
public sealed record SubmitAnswer(
    [property: JsonPropertyName("questionId")] int QuestionId,
    [property: JsonPropertyName("selected")] string? Selected);

/// <summary><c>0x0022 SUBMIT_EXAM</c> (docs/01 §3).</summary>
public sealed record SubmitExamPayload(
    [property: JsonPropertyName("examId")] int ExamId,
    [property: JsonPropertyName("studentCode")] string StudentCode,
    [property: JsonPropertyName("studentName")] string StudentName,
    [property: JsonPropertyName("autoSubmitted")] bool AutoSubmitted,
    [property: JsonPropertyName("answers")] IReadOnlyList<SubmitAnswer> Answers);

/// <summary><c>0x0023 END_EXAM</c>.</summary>
public sealed record EndExamPayload(
    [property: JsonPropertyName("examId")] int ExamId);

/// <summary><c>0x0024 EXAM_RESULT</c>. <c>status</c> ∈ ACCEPTED, DUPLICATE, EXAM_NOT_ACTIVE.</summary>
public sealed record ExamResultPayload(
    [property: JsonPropertyName("examId")] int ExamId,
    [property: JsonPropertyName("status")] string Status,
    [property: JsonPropertyName("score")] decimal? Score)
{
    public const string Accepted = "ACCEPTED";
    public const string Duplicate = "DUPLICATE";
    public const string ExamNotActive = "EXAM_NOT_ACTIVE";
}

/// <summary>JSON helpers for the exam opcodes. Parse methods throw <see cref="JsonException"/> on bad JSON.</summary>
public static class ExamJson
{
    public static readonly JsonSerializerOptions Options = new()
    {
        // Keep Vietnamese readable on the wire (still valid JSON either way).
        Encoder = JavaScriptEncoder.Create(UnicodeRanges.All),
    };

    public static StartExamPayload? ParseStartExam(ReadOnlySpan<byte> utf8Json)
        => JsonSerializer.Deserialize<StartExamPayload>(utf8Json, Options);

    public static EndExamPayload? ParseEndExam(ReadOnlySpan<byte> utf8Json)
        => JsonSerializer.Deserialize<EndExamPayload>(utf8Json, Options);

    public static ExamResultPayload? ParseExamResult(ReadOnlySpan<byte> utf8Json)
        => JsonSerializer.Deserialize<ExamResultPayload>(utf8Json, Options);

    public static byte[] SerializeSubmit(SubmitExamPayload payload)
        => JsonSerializer.SerializeToUtf8Bytes(payload, Options);
}
