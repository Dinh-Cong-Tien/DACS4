using System.Net;
using System.Security.Cryptography;
using System.Text;
using LabAgent.Classroom;
using LabAgent.Net;
using LabAgent.Workspace;

namespace LabAgent.Tests;

/// <summary>v1.19: LAUNCH, FILE_PUSH, LOGOFF (docs/01 0x003A–0x003E, docs/04 §19). No real process / network / log-off.</summary>
[Collection("AgentTerms")]
public class ClassroomV119Tests : IDisposable
{
    private readonly string _desktop = Path.Combine(Path.GetTempPath(), "labmaster-v119-" + Guid.NewGuid().ToString("N"));

    public ClassroomV119Tests() => Directory.CreateDirectory(_desktop);

    public void Dispose()
    {
        try
        {
            Directory.Delete(_desktop, true);
        }
        catch (IOException)
        {
        }
    }

    private static T Parse<T>(string json) where T : class => ProtocolJson.Parse<T>(Encoding.UTF8.GetBytes(json))!;

    [Fact]
    public void Opcodes_Registered()
    {
        Assert.Equal(0x003A, Opcodes.Launch);
        Assert.Equal(0x003B, Opcodes.LaunchResult);
        Assert.Equal(0x003C, Opcodes.FilePush);
        Assert.Equal(0x003D, Opcodes.FileStatus);
        Assert.Equal(0x003E, Opcodes.Logoff);
        Assert.Equal("LOGOFF", Opcodes.Name(Opcodes.Logoff));
        Assert.Equal("FILE_PUSH", Opcodes.Name(Opcodes.FilePush));
    }

    // ------------------------------------------------------------------ LAUNCH

    [Fact]
    public void Launch_ParseUrl()
    {
        LaunchRequest r = ProgramLauncher.Parse(Parse<LaunchPayload>(
            "{\"launchId\":\"l-0123456789ab\",\"kind\":\"url\",\"target\":\" https://lms.vku.udn.vn/de \",\"arguments\":\"x\",\"from\":\"GV A\"}"))!;
        Assert.True(r.IsUrl);
        Assert.Equal("https://lms.vku.udn.vn/de", r.Target);
        Assert.Null(r.Arguments);
        Assert.Equal("GV A", r.From);
        var psi = ProgramLauncher.BuildStartInfo(r);
        Assert.True(psi.UseShellExecute);
        Assert.Equal("https://lms.vku.udn.vn/de", psi.FileName);
    }

    [Fact]
    public void Launch_ParseProgram_ExpandsEnv()
    {
        LaunchRequest r = ProgramLauncher.Parse(Parse<LaunchPayload>(
            "{\"launchId\":\"l-1\",\"kind\":\"PROGRAM\",\"target\":\"%WINDIR%\\\\notepad.exe\",\"arguments\":\"%TEMP%\\\\a.txt\"}"))!;
        Assert.False(r.IsUrl);
        var psi = ProgramLauncher.BuildStartInfo(r);
        Assert.True(psi.UseShellExecute);
        Assert.DoesNotContain("%", psi.FileName);
        Assert.EndsWith("notepad.exe", psi.FileName, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("%", psi.Arguments);
        Assert.False(string.IsNullOrEmpty(r.From)); // default = manager word
    }

    [Theory]
    [InlineData("{\"kind\":\"URL\",\"target\":\"https://a.b\"}")]                                  // no id
    [InlineData("{\"launchId\":\"l-1\",\"kind\":\"URL\",\"target\":\"javascript:alert(1)\"}")]
    [InlineData("{\"launchId\":\"l-1\",\"kind\":\"URL\",\"target\":\"file:///C:/Windows\"}")]
    [InlineData("{\"launchId\":\"l-1\",\"kind\":\"URL\",\"target\":\"ftp://a.b\"}")]
    [InlineData("{\"launchId\":\"l-1\",\"kind\":\"SCRIPT\",\"target\":\"a\"}")]
    [InlineData("{\"launchId\":\"l-1\",\"kind\":\"PROGRAM\",\"target\":\"a\\\"b\"}")]
    [InlineData("{\"launchId\":\"l-1\",\"kind\":\"PROGRAM\",\"target\":\"a\",\"arguments\":\"x\\ny\"}")]
    [InlineData("{\"launchId\":\"l-1\",\"kind\":\"PROGRAM\",\"target\":\"  \"}")]
    [InlineData("{\"launchId\":\"l-0123456789abcdefghij\",\"kind\":\"PROGRAM\",\"target\":\"a\"}")] // id > 20
    public void Launch_Rejects(string json) => Assert.Null(ProgramLauncher.Parse(Parse<LaunchPayload>(json)));

    [Fact]
    public void Launch_ErrorMessages()
    {
        Assert.Contains("Không tìm thấy", ProgramLauncher.DescribeError(new System.ComponentModel.Win32Exception(2)));
        Assert.Contains("Không có ứng dụng", ProgramLauncher.DescribeError(new System.ComponentModel.Win32Exception(1155)));
        Assert.True(ProgramLauncher.DescribeError(new InvalidOperationException(new string('x', 500))).Length <= 200);
    }

    [Fact]
    public void LaunchResult_Json()
    {
        string json = Encoding.UTF8.GetString(ProtocolJson.Serialize(new LaunchResultPayload("l-1", false, "Lỗi")));
        Assert.Contains("\"launchId\":\"l-1\"", json);
        Assert.Contains("\"ok\":false", json);
    }

    // ------------------------------------------------------------------ FILE_PUSH

    private const string Push = "{\"transferId\":\"f-0123456789ab\",\"fileName\":\"Tài liệu buổi 3.pdf\",\"sizeBytes\":5," +
                                "\"sha256\":\"SHA\",\"from\":\"GV A\",\"download\":{\"httpPort\":8080," +
                                "\"path\":\"/api/v1/agent/files/f-0123456789ab\",\"token\":\"abc123\"}}";

    private static string Sha(byte[] b) => Convert.ToHexString(SHA256.HashData(b)).ToLowerInvariant();

    [Fact]
    public void FilePush_Parse()
    {
        IncomingFile f = FileReceiver.Parse(Parse<FilePushPayload>(Push.Replace("SHA", new string('A', 64))))!;
        Assert.Equal("f-0123456789ab", f.TransferId);
        Assert.Equal("Tài liệu buổi 3.pdf", f.FileName);
        Assert.Equal(new string('a', 64), f.Sha256);
        Assert.Equal("http://10.0.0.5:8080/api/v1/agent/files/f-0123456789ab?computerId=12&token=abc123",
            f.DownloadUrl("10.0.0.5", 12).ToString());
        Assert.Null(FileReceiver.Parse(Parse<FilePushPayload>(Push)).Sha256); // malformed sha → not checked
    }

    [Theory]
    [InlineData("\"sizeBytes\":5", "\"sizeBytes\":0")]
    [InlineData("\"sizeBytes\":5", "\"sizeBytes\":99999999999")]
    [InlineData("\"httpPort\":8080", "\"httpPort\":0")]
    [InlineData("\"path\":\"/api", "\"path\":\"http://evil/api")]
    [InlineData("\"token\":\"abc123\"", "\"token\":\"\"")]
    [InlineData("\"transferId\":\"f-0123456789ab\"", "\"transferId\":\"\"")]
    public void FilePush_Rejects(string from, string to) =>
        Assert.Null(FileReceiver.Parse(Parse<FilePushPayload>(Push.Replace(from, to))));

    [Theory]
    [InlineData("bai tap.docx", "bai tap.docx")]
    [InlineData("..\\..\\evil.bat", "evil.bat")]
    [InlineData("a/b/c.txt", "c.txt")]
    [InlineData("a<b>c:d|e?.txt", "a_b_c_d_e_.txt")]
    [InlineData(" . ", "file")]
    [InlineData(null, "file")]
    [InlineData("CON.txt", "_CON.txt")]
    [InlineData(".gitignore", "gitignore")] // leading dots dropped (same as the Server)
    public void FileName_Clean(string? input, string expected) => Assert.Equal(expected, FileReceiver.CleanFileName(input));

    [Fact]
    public void FileName_Long_KeepsExtension()
    {
        string s = FileReceiver.CleanFileName(new string('x', 300) + ".pdf");
        Assert.Equal(120, s.Length);
        Assert.EndsWith(".pdf", s);
    }

    [Fact]
    public void UniquePath_NoOverwrite()
    {
        Assert.Equal(Path.Combine(_desktop, "a.txt"), FileReceiver.UniquePath(_desktop, "a.txt"));
        File.WriteAllText(Path.Combine(_desktop, "a.txt"), "1");
        Assert.Equal(Path.Combine(_desktop, "a (2).txt"), FileReceiver.UniquePath(_desktop, "a.txt"));
        File.WriteAllText(Path.Combine(_desktop, "a (2).txt"), "2");
        Assert.Equal(Path.Combine(_desktop, "a (3).txt"), FileReceiver.UniquePath(_desktop, "a.txt"));
    }

    private sealed class FakeHttp(byte[] body) : IWorkspaceHttp
    {
        public readonly Queue<Exception?> Failures = new();
        public readonly List<Uri> Downloads = [];

        public async Task DownloadAsync(Uri url, Stream destination, long maxBytes, CancellationToken ct)
        {
            Downloads.Add(url);
            if (Failures.Count > 0 && Failures.Dequeue() is { } ex)
            {
                throw ex;
            }

            await destination.WriteAsync(body, ct);
        }

        public Task UploadAsync(Uri url, Stream zip, IReadOnlyList<KeyValuePair<string, string>> headers, CancellationToken ct) =>
            throw new NotSupportedException();
    }

    private IncomingFile File1(byte[] body, string name = "Tài liệu.pdf") =>
        FileReceiver.Parse(Parse<FilePushPayload>(Push.Replace("SHA", Sha(body)).Replace("Tài liệu buổi 3.pdf", name)))!;

    [Fact]
    public async Task Receive_SavesToTaiLieu_NoOverwrite()
    {
        byte[] body = Encoding.UTF8.GetBytes("hello");
        var http = new FakeHttp(body);
        var rx = new FileReceiver(http, () => _desktop, (_, _) => Task.CompletedTask);
        var server = new WorkspaceServer("10.0.0.5", 12);
        string p1 = await rx.ReceiveAsync(File1(body), server);
        string p2 = await rx.ReceiveAsync(File1(body), server);
        string folder = Path.Combine(_desktop, "TaiLieu");
        Assert.Equal(Path.Combine(folder, "Tài liệu.pdf"), p1);
        Assert.Equal(Path.Combine(folder, "Tài liệu (2).pdf"), p2);
        Assert.Equal(body, File.ReadAllBytes(p1));
        Assert.Empty(Directory.GetFiles(folder, "*.part"));
        Assert.Contains("computerId=12", http.Downloads[0].Query);
    }

    [Fact]
    public async Task Receive_RetriesNetwork_ThenSucceeds()
    {
        byte[] body = Encoding.UTF8.GetBytes("data");
        var http = new FakeHttp(body);
        http.Failures.Enqueue(new WorkspaceHttpException("Lỗi mạng"));
        http.Failures.Enqueue(new WorkspaceHttpException("HTTP 503", HttpStatusCode.ServiceUnavailable));
        var delays = new List<TimeSpan>();
        var rx = new FileReceiver(http, () => _desktop, (d, _) => { delays.Add(d); return Task.CompletedTask; });
        string p = await rx.ReceiveAsync(File1(body), new WorkspaceServer("h", 1));
        Assert.True(File.Exists(p));
        Assert.Equal(3, http.Downloads.Count);
        Assert.Equal(FileReceiver.RetryDelays, delays);
    }

    [Fact]
    public async Task Receive_Forbidden_NoRetry_NoFile()
    {
        var http = new FakeHttp([1]);
        http.Failures.Enqueue(new WorkspaceHttpException("HTTP 403", HttpStatusCode.Forbidden));
        var rx = new FileReceiver(http, () => _desktop, (_, _) => Task.CompletedTask);
        var ex = await Assert.ThrowsAsync<WorkspaceHttpException>(() => rx.ReceiveAsync(File1([1]), new WorkspaceServer("h", 1)));
        Assert.Equal(HttpStatusCode.Forbidden, ex.StatusCode);
        Assert.Single(http.Downloads);
        Assert.Empty(Directory.GetFiles(Path.Combine(_desktop, "TaiLieu")));
    }

    [Fact]
    public async Task Receive_ShaMismatch_Fails()
    {
        var http = new FakeHttp(Encoding.UTF8.GetBytes("corrupted"));
        var rx = new FileReceiver(http, () => _desktop, (_, _) => Task.CompletedTask);
        await Assert.ThrowsAsync<InvalidDataException>(() =>
            rx.ReceiveAsync(File1(Encoding.UTF8.GetBytes("original")), new WorkspaceServer("h", 1)));
        Assert.Equal(3, http.Downloads.Count);
        Assert.Empty(Directory.GetFiles(Path.Combine(_desktop, "TaiLieu")));
    }

    // ------------------------------------------------------------------ LOGOFF

    [Fact]
    public void Logoff_Countdown_Text()
    {
        TeacherMessage m = TeacherMessage.ForPower(TeacherMessage.LogoffAction,
            Parse<PowerPayload>("{\"delaySeconds\":30,\"from\":\"Quản trị\",\"message\":\"Hết giờ\"}"));
        Assert.Equal("Máy sắp đăng xuất", m.Title);
        Assert.Equal("Đăng xuất sau 00:30 – lưu bài ngay", m.FooterText(30));
        Assert.True(m.IsPower);
        Assert.Equal("Hết giờ", m.Message);
    }

    [Fact]
    public async Task LogoffScheduler_FiresOnce_CancelStops()
    {
        int fired = 0;
        using var s = new LogoffScheduler(() => Interlocked.Increment(ref fired));
        s.Schedule(0);
        for (int i = 0; i < 100 && Volatile.Read(ref fired) == 0; i++)
        {
            await Task.Delay(20);
        }

        Assert.Equal(1, fired);
        Assert.False(s.IsPending);

        s.Schedule(60);
        Assert.True(s.IsPending);
        Assert.True(s.Cancel());
        Assert.False(s.IsPending);
        Assert.False(s.Cancel());
        await Task.Delay(100);
        Assert.Equal(1, fired);
    }

    [Fact]
    public async Task LogoffScheduler_NewerReplacesOlder()
    {
        int fired = 0;
        using var s = new LogoffScheduler(() => Interlocked.Increment(ref fired));
        s.Schedule(60);
        s.Schedule(0); // replaces the 60 s one
        for (int i = 0; i < 100 && Volatile.Read(ref fired) == 0; i++)
        {
            await Task.Delay(20);
        }

        await Task.Delay(100);
        Assert.Equal(1, fired);
        Assert.False(s.IsPending);
    }

    // v1.19+: several files in a row → one combined notice
    [Fact]
    public void ReceivedFilesNotice_CombinesBurst_ResetsAfterWindow()
    {
        var n = new ReceivedFilesNotice();
        var t0 = new DateTime(2026, 12, 8, 8, 0, 0, DateTimeKind.Utc);
        Assert.Equal(@"Đã nhận file “a.pdf”. File được lưu tại Desktop\TaiLieu\a.pdf.", n.Add("a.pdf", t0));
        string two = n.Add("b.docx", t0.AddSeconds(5));
        Assert.Equal(@"Đã nhận 2 file: “a.pdf”, “b.docx”. Các file được lưu trong thư mục Desktop\TaiLieu.", two);
        for (int i = 0; i < 4; i++) n.Add($"c{i}.txt", t0.AddSeconds(10 + i));
        Assert.Equal(6, n.Count);
        Assert.Contains("“a.pdf”, “b.docx”, “c0.txt”, “c1.txt” và 2 file khác", n.Text());
        // each file extends the window; a long pause starts a new burst
        Assert.Equal(@"Đã nhận file “z.zip”. File được lưu tại Desktop\TaiLieu\z.zip.", n.Add("z.zip", t0.AddSeconds(13 + 31)));
        Assert.Equal(1, n.Count);
    }
}
