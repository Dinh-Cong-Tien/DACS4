using System.Text;
using System.Text.Json;
using LabAgent.Exam;
using LabAgent.UI.Controls;
using Xunit;

namespace LabAgent.Tests;

/// <summary>v1.9 – bài kiểm tra chuyên sâu: loại câu, trọng số, ảnh, đáp án ngắn (docs/01 0x0020 / 0x0022).</summary>
public class ExamV19Tests
{
    private const string V19Json = """
        {
          "examId": 9, "title": "Kiểm tra chuyên sâu", "durationMinutes": 20, "remainingSeconds": 1200,
          "questions": [
            { "id": 1, "question": "Cổng HTTP?", "options": ["A. 21", "B. 80"] },
            { "id": 2, "type": "MULTIPLE", "question": "Tầng Transport?", "options": ["A. TCP", "B. IP", "C. UDP"], "points": 2 },
            { "id": 3, "type": "TRUE_FALSE", "question": "IPv4 dài 32 bit", "options": ["A. Đúng", "B. Sai"], "points": 0.5 },
            { "id": 4, "type": "SHORT", "question": "Cổng HTTPS?", "options": [], "points": 1,
              "image": "data:image/png;base64,iVBORw0KGgo=" }
          ]
        }
        """;

    private static ExamSession V19Session()
        => ExamSession.FromStartExam(ExamJson.ParseStartExam(Encoding.UTF8.GetBytes(V19Json))!);

    private static ExamSession OldSession()
    {
        const string json = """
            { "examId": 7, "title": "Cũ", "durationMinutes": 15, "remainingSeconds": 900,
              "questions": [ { "id": 1, "question": "Q1", "options": ["A. 21", "B. 80", "C. 443"] },
                             { "id": 2, "question": "Q2", "options": ["A. x", "B. y"] } ] }
            """;
        return ExamSession.FromStartExam(ExamJson.ParseStartExam(Encoding.UTF8.GetBytes(json))!);
    }

    private static string Wire(ExamSession s) => Encoding.UTF8.GetString(ExamJson.SerializeSubmit(s.BuildSubmitPayload("PC01")));

    // ---------------- Parsing ----------------

    [Fact]
    public void ParseV19_TypesPointsImage()
    {
        ExamSession s = V19Session();
        Assert.Equal(
            new[] { QuestionKind.Single, QuestionKind.Multiple, QuestionKind.TrueFalse, QuestionKind.Short },
            s.Questions.Select(q => q.Kind));
        Assert.Equal(new[] { 1d, 2d, 0.5d, 1d }, s.Questions.Select(q => q.EffectivePoints));
        Assert.Empty(s.Questions[3].Options);
        Assert.StartsWith("data:image/png;base64,", s.Questions[3].Image);
        Assert.Null(s.Questions[0].Image);
        Assert.True(s.HasTextQuestions);
        Assert.False(s.HasUniformPoints);
    }

    [Fact]
    public void ParseOldFormat_BehavesAsBefore()
    {
        ExamSession s = OldSession();
        Assert.All(s.Questions, q => Assert.Equal(QuestionKind.Single, q.Kind));
        Assert.All(s.Questions, q => Assert.Equal(1d, q.EffectivePoints));
        Assert.All(s.Questions, q => Assert.Null(q.Image));
        Assert.False(s.HasTextQuestions);
        Assert.True(s.HasUniformPoints);

        Assert.True(s.SelectAnswer(1, "B"));
        string wire = Wire(s);
        Assert.Contains("\"answers\":[{\"questionId\":1,\"selected\":\"B\"},{\"questionId\":2,\"selected\":null}]", wire);
        Assert.DoesNotContain("\"text\"", wire);
    }

    [Theory]
    [InlineData(null, QuestionKind.Single)]
    [InlineData("SINGLE", QuestionKind.Single)]
    [InlineData("multiple", QuestionKind.Multiple)]
    [InlineData("TRUE_FALSE", QuestionKind.TrueFalse)]
    [InlineData(" SHORT ", QuestionKind.Short)]
    [InlineData("ESSAY", QuestionKind.Single)]
    public void ParseKind_DefaultsToSingle(string? type, QuestionKind expected)
        => Assert.Equal(expected, ExamQuestion.ParseKind(type));

    [Fact]
    public void Sanitize_TrueFalseWithoutOptions_ShortWithOptions()
    {
        var payload = new StartExamPayload(1, "T", 10, 600, new[]
        {
            new ExamQuestion(1, "TF", null!, "TRUE_FALSE"),
            new ExamQuestion(2, "S", new[] { "A. x" }, "SHORT", null, "  "),
        });
        ExamSession s = ExamSession.FromStartExam(payload);
        Assert.Equal(new[] { "A. Đúng", "B. Sai" }, s.Questions[0].Options);
        Assert.Empty(s.Questions[1].Options);
        Assert.Null(s.Questions[1].Image);
    }

    [Fact]
    public void InvalidPoints_DefaultToOne()
    {
        Assert.Equal(1d, new ExamQuestion(1, "Q", new[] { "A. x" }, Points: 0).EffectivePoints);
        Assert.Equal(1d, new ExamQuestion(1, "Q", new[] { "A. x" }, Points: -3).EffectivePoints);
        Assert.Equal(1d, new ExamQuestion(1, "Q", new[] { "A. x" }, Points: double.NaN).EffectivePoints);
    }

    // ---------------- Answers ----------------

    [Fact]
    public void Multiple_SortedDistinct_BlankIsNull()
    {
        ExamSession s = V19Session();
        Assert.True(s.SetMultipleAnswer(2, "CAC"));
        Assert.Equal("AC", s.GetAnswer(2));
        Assert.True(s.SetMultipleAnswer(2, new[] { "B", "A" }));
        Assert.Equal("AB", s.GetAnswer(2));
        Assert.Contains("{\"questionId\":2,\"selected\":\"AB\"}", Wire(s));

        Assert.True(s.SetMultipleAnswer(2, string.Empty));
        Assert.Null(s.GetAnswer(2));
        Assert.Contains("{\"questionId\":2,\"selected\":null}", Wire(s));

        Assert.False(s.SetMultipleAnswer(2, "AZ"));   // chữ lạ
        Assert.False(s.SetMultipleAnswer(1, "AB"));   // không phải câu MULTIPLE
    }

    [Fact]
    public void Short_TrimmedLimitedAndBlankOmitted()
    {
        ExamSession s = V19Session();
        Assert.True(s.SetTextAnswer(4, "  443  "));
        Assert.Equal("443", s.GetAnswer(4));
        Assert.Contains("{\"questionId\":4,\"selected\":null,\"text\":\"443\"}", Wire(s));

        Assert.True(s.SetTextAnswer(4, new string('x', 250)));
        Assert.Equal(ExamSession.MaxTextAnswerLength, s.GetAnswer(4)!.Length);

        Assert.True(s.SetTextAnswer(4, "   "));
        Assert.Null(s.GetAnswer(4));
        string wire = Wire(s);
        Assert.Contains("{\"questionId\":4,\"selected\":null}", wire);
        Assert.DoesNotContain("\"text\"", wire);

        Assert.False(s.SelectAnswer(4, "A"));  // SHORT không nhận chữ cái
        Assert.False(s.SetTextAnswer(1, "x")); // SINGLE không nhận văn bản
    }

    [Fact]
    public void NormalizeText_DoesNotSplitSurrogatePair()
    {
        string text = new string('a', ExamSession.MaxTextAnswerLength - 1) + "😀" + "tail";
        string result = ExamSession.NormalizeText(text)!;
        Assert.Equal(ExamSession.MaxTextAnswerLength - 1, result.Length);
        Assert.False(char.IsHighSurrogate(result[^1]));
    }

    [Fact]
    public void SubmitJson_AllTypes()
    {
        ExamSession s = V19Session();
        s.SetStudent("22it1", "Nguyễn Văn A");
        s.SelectAnswer(1, "B");
        s.SetMultipleAnswer(2, "CA");
        s.SelectAnswer(3, "A");
        s.SetTextAnswer(4, " cổng 443 ");
        using JsonDocument doc = JsonDocument.Parse(Wire(s));
        JsonElement[] answers = doc.RootElement.GetProperty("answers").EnumerateArray().ToArray();
        Assert.Equal("B", answers[0].GetProperty("selected").GetString());
        Assert.Equal("AC", answers[1].GetProperty("selected").GetString());
        Assert.Equal("A", answers[2].GetProperty("selected").GetString());
        Assert.Equal(JsonValueKind.Null, answers[3].GetProperty("selected").ValueKind);
        Assert.Equal("cổng 443", answers[3].GetProperty("text").GetString());
        Assert.False(answers[0].TryGetProperty("text", out _));
        Assert.DoesNotContain("correctAnswer", doc.RootElement.GetRawText());
    }

    [Fact]
    public void AnsweredCount_CountsNonEmptyAnswersOnly()
    {
        ExamSession s = V19Session();
        Assert.Equal(0, s.AnsweredCount);
        s.SelectAnswer(1, "A");
        s.SetMultipleAnswer(2, "B");
        s.SetTextAnswer(4, "  ");
        Assert.Equal(2, s.AnsweredCount);
        s.SetTextAnswer(4, "443");
        Assert.Equal(3, s.AnsweredCount);
        s.SetMultipleAnswer(2, (string?)null);
        Assert.Equal(2, s.AnsweredCount);
        Assert.False(s.IsAnswered(2));
        Assert.True(s.IsAnswered(4));
    }

    [Fact]
    public void AnswersFrozenAfterSubmit_AllTypes()
    {
        ExamSession s = V19Session();
        s.SetTextAnswer(4, "443");
        s.BeginSubmit(autoSubmitted: false);
        Assert.False(s.SetTextAnswer(4, "80"));
        Assert.False(s.SetMultipleAnswer(2, "A"));
        Assert.Equal("443", s.GetAnswer(4));
    }

    [Fact]
    public void ResentStartExam_KeepsAllAnswerTypes()
    {
        ExamSession s = V19Session();
        s.SetMultipleAnswer(2, "AC");
        s.SetTextAnswer(4, "443");
        s.UpdateRemaining(60); // reconnect: same examId → only the clock changes
        Assert.Equal("AC", s.GetAnswer(2));
        Assert.Equal("443", s.GetAnswer(4));
    }

    // ---------------- Keyboard lock ----------------

    [Fact]
    public void KeyboardLock_OnlyWithoutShortQuestions()
    {
        ExamSession old = OldSession();
        Assert.False(old.ShouldLockKeyboard(pastStudentInfo: false));
        Assert.False(old.ShouldLockKeyboard(pastStudentInfo: true)); // v1.22: không khóa bàn phím khi làm bài

        ExamSession withShort = V19Session();
        Assert.False(withShort.ShouldLockKeyboard(pastStudentInfo: false));
        Assert.False(withShort.ShouldLockKeyboard(pastStudentInfo: true));
    }

    // ---------------- Points label ----------------

    [Fact]
    public void PointsLabel_HiddenForOne()
    {
        Assert.Null(QuestionBlock.PointsLabel(1));
        Assert.Equal("(2 điểm)", QuestionBlock.PointsLabel(2));
        Assert.Equal("(0,5 điểm)", QuestionBlock.PointsLabel(0.5));
        Assert.Equal("(0,25 điểm)", QuestionBlock.PointsLabel(0.25));
    }

    // ---------------- Image data URL ----------------

    private static readonly byte[] TinyPng = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

    [Fact]
    public void ImageDataUrl_ValidPngAndJpeg()
    {
        Assert.True(ExamImage.TryDecodeDataUrl("data:image/png;base64," + Convert.ToBase64String(TinyPng), out byte[] png, out string? err));
        Assert.Null(err);
        Assert.Equal(TinyPng, png);

        byte[] jpeg = { 0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10 };
        Assert.True(ExamImage.TryDecodeDataUrl("data:image/jpeg;base64," + Convert.ToBase64String(jpeg), out byte[] j, out _));
        Assert.Equal(jpeg, j);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("data:image/gif;base64,R0lGODlhAQABAAAAACw=")]
    [InlineData("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")]
    [InlineData("http://example.com/a.png")]
    [InlineData("data:image/png;base64,@@@not-base64@@@")]
    [InlineData("data:image/png;base64,/9j/4AAQ")]          // JPEG bytes labelled PNG
    [InlineData("data:image/jpeg;base64,iVBORw0KGgo=")]     // PNG bytes labelled JPEG
    public void ImageDataUrl_InvalidRejected(string? url)
    {
        Assert.False(ExamImage.TryDecodeDataUrl(url, out byte[] bytes, out string? error));
        Assert.Empty(bytes);
        Assert.NotNull(error);
    }

    [Fact]
    public void ImageDataUrl_SizeLimit()
    {
        byte[] atLimit = new byte[ExamImage.MaxDecodedBytes];
        TinyPng.AsSpan(0, 8).CopyTo(atLimit);
        Assert.True(ExamImage.TryDecodeDataUrl("data:image/png;base64," + Convert.ToBase64String(atLimit), out byte[] ok, out _));
        Assert.Equal(ExamImage.MaxDecodedBytes, ok.Length);

        byte[] over = new byte[ExamImage.MaxDecodedBytes + 1];
        TinyPng.AsSpan(0, 8).CopyTo(over);
        Assert.False(ExamImage.TryDecodeDataUrl("data:image/png;base64," + Convert.ToBase64String(over), out _, out string? error));
        Assert.Contains("larger", error);

        byte[] huge = new byte[2 * ExamImage.MaxDecodedBytes];
        Assert.False(ExamImage.TryDecodeDataUrl("data:image/png;base64," + Convert.ToBase64String(huge), out _, out _));
    }

    [Theory]
    [InlineData(800, 400, 880, 320, 1.0, 640, 320)]    // limited by height
    [InlineData(2000, 500, 880, 320, 1.0, 880, 220)]   // limited by width
    [InlineData(100, 50, 880, 320, 1.0, 100, 50)]      // never enlarged
    [InlineData(100, 50, 1320, 480, 1.5, 150, 75)]     // DPI 144: natural size × 1.5
    [InlineData(0, 50, 880, 320, 1.0, 0, 0)]
    public void FitSize_KeepsAspect(int w, int h, int maxW, int maxH, double scale, int ew, int eh)
        => Assert.Equal((ew, eh), ExamImage.FitSize(w, h, maxW, maxH, scale));
}
