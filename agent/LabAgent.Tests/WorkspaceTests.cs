using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using LabAgent.Net;
using LabAgent.Workspace;

namespace LabAgent.Tests;

/// <summary>
/// v1.10 practice exercise (docs/01 0x0090–0x0093, docs/04 §15). Temp directories only (never the real Desktop), fake
/// HTTP transport / stub HttpMessageHandler (never a real network call), no Form.
/// </summary>
public sealed class WorkspaceTests : IDisposable
{
    private static readonly DateTimeOffset Now = new(2026, 11, 28, 14, 0, 0, TimeSpan.FromHours(7));
    private readonly string _root = Path.Combine(Path.GetTempPath(), "labmaster-ws-tests-" + Guid.NewGuid().ToString("N"));

    public WorkspaceTests() => Directory.CreateDirectory(_root);

    public void Dispose()
    {
        for (int attempt = 0; attempt < 5 && Directory.Exists(_root); attempt++)
        {
            try
            {
                foreach (string f in Directory.EnumerateFiles(_root, "*", SearchOption.AllDirectories))
                {
                    File.SetAttributes(f, FileAttributes.Normal);
                }

                Directory.Delete(_root, true);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Thread.Sleep(100); // antivirus / indexer briefly holding a just-written file
            }
        }
    }

    private string Desktop => Path.Combine(_root, "Desktop");
    private string Temp => Path.Combine(_root, "tmp");

    // ---------------- helpers ----------------

    private static byte[] Zip(params (string Name, string Content)[] entries)
    {
        using var ms = new MemoryStream();
        using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach ((string name, string content) in entries)
            {
                ZipArchiveEntry e = zip.CreateEntry(name);
                if (!name.EndsWith('/'))
                {
                    using var w = new StreamWriter(e.Open());
                    w.Write(content);
                }
            }
        }

        return ms.ToArray();
    }

    private static string Sha(byte[] data) => Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant();

    private static WorkspaceStartPayload Start(long id = 5, byte[]? zip = null, string? sha = "auto", bool collecting = false,
        string folderName = "Lab 3 - Danh sach lien ket", string deadlineAt = "2026-11-28T09:30:00")
    {
        zip ??= Zip(("Main.java", "class Main {}"));
        return new WorkspaceStartPayload(id, "Lab 3 – Danh sách liên kết", folderName, 90, "2026-11-28T08:00:00",
            deadlineAt, "2026-11-28T08:00:01",
            new WorkspaceDownloadDto(8080, $"/api/v1/agent/workspaces/{id}/starter", "9f2c0000000000000000000000000abc", zip.Length,
                sha == "auto" ? Sha(zip) : sha),
            new WorkspaceUploadDto($"/api/v1/agent/workspaces/{id}/submission"), collecting);
    }

    private sealed class FakeHttp : IWorkspaceHttp
    {
        public byte[] Starter = Zip(("Main.java", "class Main {}"));
        public readonly Queue<Exception?> DownloadFailures = new();
        public readonly Queue<Exception?> UploadFailures = new();
        public readonly List<Uri> Downloads = [];
        public readonly List<(Uri Url, byte[] Body, IReadOnlyList<KeyValuePair<string, string>> Headers)> Uploads = [];

        public async Task DownloadAsync(Uri url, Stream destination, long maxBytes, CancellationToken ct)
        {
            Downloads.Add(url);
            if (DownloadFailures.Count > 0 && DownloadFailures.Dequeue() is { } ex)
            {
                if (ex is InvalidDataException)
                {
                    await destination.WriteAsync(Encoding.UTF8.GetBytes("corrupted"), ct); // sha mismatch
                    return;
                }

                throw ex;
            }

            await destination.WriteAsync(Starter, ct);
        }

        public Task UploadAsync(Uri url, Stream zip, IReadOnlyList<KeyValuePair<string, string>> headers, CancellationToken ct)
        {
            using var ms = new MemoryStream();
            zip.CopyTo(ms);
            Uploads.Add((url, ms.ToArray(), headers));
            if (UploadFailures.Count > 0 && UploadFailures.Dequeue() is { } ex)
            {
                throw ex;
            }

            return Task.CompletedTask;
        }
    }

    private sealed class Harness
    {
        public readonly FakeHttp Http = new();
        public readonly List<WorkspaceStatusPayload> Statuses = [];
        public readonly List<TimeSpan> Delays = [];
        public readonly List<WorkspaceView?> Views = [];
        public WorkspaceServer? Server = new("192.168.1.10", 7);
        public WorkspaceManager Manager = null!;
    }

    private Harness NewHarness(FakeHttp? http = null)
    {
        var h = new Harness();
        if (http != null)
        {
            h.Http.Starter = http.Starter;
        }

        h.Manager = Create(h);
        return h;
    }

    private WorkspaceManager Create(Harness h)
    {
        var m = new WorkspaceManager(h.Http,
            s =>
            {
                lock (h.Statuses)
                {
                    h.Statuses.Add(s);
                }

                return Task.CompletedTask;
            },
            () => h.Server, () => Desktop, Temp, () => Now,
            (t, _) =>
            {
                h.Delays.Add(t);
                return Task.CompletedTask;
            });
        m.Changed += v =>
        {
            lock (h.Views)
            {
                h.Views.Add(v);
            }
        };
        return m;
    }

    private static List<string> ZipNames(byte[] zip)
    {
        using var a = new ZipArchive(new MemoryStream(zip), ZipArchiveMode.Read);
        return a.Entries.Select(e => e.FullName).OrderBy(n => n, StringComparer.Ordinal).ToList();
    }

    // ---------------- opcodes / payloads ----------------

    [Fact]
    public void Opcodes_MatchRegistry()
    {
        Assert.Equal(0x0090, Opcodes.WorkspaceStart);
        Assert.Equal(0x0091, Opcodes.WorkspaceCollect);
        Assert.Equal(0x0092, Opcodes.WorkspaceStatus);
        Assert.Equal(0x0093, Opcodes.WorkspaceEnd);
        Assert.Equal("WORKSPACE_START", Opcodes.Name(Opcodes.WorkspaceStart));
        Assert.Equal("WORKSPACE_COLLECT", Opcodes.Name(Opcodes.WorkspaceCollect));
        Assert.Equal("WORKSPACE_STATUS", Opcodes.Name(Opcodes.WorkspaceStatus));
        Assert.Equal("WORKSPACE_END", Opcodes.Name(Opcodes.WorkspaceEnd));
    }

    [Fact]
    public void StartPayload_DocExample_Parses()
    {
        const string json = """
            { "workspaceId": 5, "title": "Lab 3 – Danh sách liên kết", "folderName": "Lab 3 - Danh sach lien ket",
              "durationMinutes": 90.0, "startedAt": "2026-11-28T08:00:00", "deadlineAt": "2026-11-28T09:30:00", "serverNow": "2026-11-28T08:00:01",
              "download": { "httpPort": 8080, "path": "/api/v1/agent/workspaces/5/starter", "token": "9f2cABCDEF",
                            "sizeBytes": 18234, "sha256": "AB12AB12AB12AB12AB12AB12AB12AB12AB12AB12AB12AB12AB12AB12AB12AB12" },
              "upload": { "path": "/api/v1/agent/workspaces/5/submission" },
              "collecting": false }
            """;
        WorkspaceStartPayload? p = ProtocolJson.TryParse<WorkspaceStartPayload>(Encoding.UTF8.GetBytes(json), "WORKSPACE_START");
        WorkspaceAssignment? a = WorkspaceAssignment.FromPayload(p, Now, out string? error);

        Assert.Null(error);
        Assert.NotNull(a);
        Assert.Equal(5, a!.WorkspaceId);
        Assert.Equal("Lab 3 – Danh sách liên kết", a.Title);
        Assert.Equal("Lab 3 - Danh sach lien ket", a.FolderName);
        Assert.Equal(8080, a.HttpPort);
        Assert.Equal(8080, a.UploadPort);
        Assert.Equal("/api/v1/agent/workspaces/5/starter", a.DownloadPath);
        Assert.Equal("/api/v1/agent/workspaces/5/submission", a.UploadPath);
        Assert.Equal("9f2cABCDEF", a.Token);
        Assert.Equal("ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12", a.Sha256);
        Assert.Equal(18234, a.SizeBytes);
        Assert.False(a.Collecting);
        Assert.Equal(Now + TimeSpan.FromMinutes(90) - TimeSpan.FromSeconds(1), a.Deadline);
    }

    [Fact]
    public void CollectAndEndPayloads_Parse()
    {
        Assert.Equal(5, ProtocolJson.TryParse<WorkspaceCollectPayload>("{\"workspaceId\":5}"u8.ToArray(), "x")!.WorkspaceId);
        Assert.Equal(9, ProtocolJson.TryParse<WorkspaceEndPayload>("{\"workspaceId\":\"9\"}"u8.ToArray(), "x")!.WorkspaceId);
        Assert.Null(ProtocolJson.TryParse<WorkspaceEndPayload>("{bad"u8.ToArray(), "x"));
    }

    [Theory]
    [InlineData(null, "/p", "tok")]
    [InlineData(0L, "/p", "tok")]
    [InlineData(5L, null, "tok")]
    [InlineData(5L, "http://evil/p", "tok")]
    [InlineData(5L, "//evil/p", "tok")]
    [InlineData(5L, "/p?x=1", "tok")]
    [InlineData(5L, "/p", "")]
    public void StartPayload_Unusable_Rejected(long? id, string? path, string token)
    {
        var p = new WorkspaceStartPayload(id, "t", "f", 10, null, null, null,
            new WorkspaceDownloadDto(8080, path, token, null, null), null, null);
        Assert.Null(WorkspaceAssignment.FromPayload(p, Now, out string? error));
        Assert.NotNull(error);
    }

    [Fact]
    public void StartPayload_Defaults_PortAndUploadPath()
    {
        var p = new WorkspaceStartPayload(12, "  ", null, null, null, null, null,
            new WorkspaceDownloadDto(null, "/s", "tok", null, "not-a-hash"), null, null);
        WorkspaceAssignment a = WorkspaceAssignment.FromPayload(p, Now, out _)!;
        Assert.Equal(WorkspaceAssignment.DefaultHttpPort, a.HttpPort);
        Assert.Equal("/api/v1/agent/workspaces/12/submission", a.UploadPath);
        Assert.Equal("Bài tập 12", a.Title);
        Assert.Equal("BaiTap-12", a.FolderName);
        Assert.Null(a.Sha256);
        Assert.Null(a.Deadline);
    }

    [Fact]
    public void StatusPayload_SerializesFieldsAndCutsDetail()
    {
        WorkspaceStatusPayload s = WorkspaceStatusPayload.Create(5, WorkspaceStatusPayload.Ready, new string('x', 300), @"C:\Users\sv\Desktop\BaiTap\Lab");
        Assert.Equal(200, s.Detail!.Length);
        using JsonDocument doc = JsonDocument.Parse(ProtocolJson.Serialize(s));
        Assert.Equal(5, doc.RootElement.GetProperty("workspaceId").GetInt64());
        Assert.Equal("READY", doc.RootElement.GetProperty("state").GetString());
        Assert.Equal(@"C:\Users\sv\Desktop\BaiTap\Lab", doc.RootElement.GetProperty("folder").GetString());
        Assert.Null(WorkspaceStatusPayload.Create(5, "SUBMITTED", "  ", null).Detail);
        using JsonDocument doc2 = JsonDocument.Parse(ProtocolJson.Serialize(WorkspaceStatusPayload.Create(5, "SUBMITTED", null, null)));
        Assert.Equal(JsonValueKind.Null, doc2.RootElement.GetProperty("detail").ValueKind);
    }

    // ---------------- deadline math / timer texts ----------------

    [Fact]
    public void Deadline_UsesServerDifference_NotServerClock()
    {
        // Agent clock is 6 hours "off" from the server: only deadlineAt − serverNow matters.
        DateTimeOffset? d = WorkspaceAssignment.ComputeDeadline("2026-11-28T09:30:00", "2026-11-28T08:00:01", 90, Now);
        Assert.Equal(Now + new TimeSpan(1, 29, 59), d);
    }

    [Fact]
    public void Deadline_ExtensionAndPast()
    {
        Assert.Equal(Now - TimeSpan.FromMinutes(3),
            WorkspaceAssignment.ComputeDeadline("2026-11-28T09:30:00", "2026-11-28T09:33:00", 90, Now));
        Assert.Equal(Now + TimeSpan.FromMinutes(10),
            WorkspaceAssignment.ComputeDeadline("2026-11-28T09:40:00Z", "2026-11-28T09:30:00Z", null, Now));
    }

    [Fact]
    public void Deadline_FallsBackToDuration_ThenNone()
    {
        Assert.Equal(Now + TimeSpan.FromMinutes(45), WorkspaceAssignment.ComputeDeadline(null, "2026-11-28T08:00:00", 45, Now));
        Assert.Equal(Now + TimeSpan.FromMinutes(45), WorkspaceAssignment.ComputeDeadline("garbage", "2026-11-28T08:00:00", 45, Now));
        Assert.Null(WorkspaceAssignment.ComputeDeadline(null, null, null, Now));
        Assert.Null(WorkspaceAssignment.ComputeDeadline(null, null, 0, Now));
    }

    [Theory]
    [InlineData(0, "00:00")]
    [InlineData(59.2, "01:00")]
    [InlineData(65, "01:05")]
    [InlineData(3599, "59:59")]
    [InlineData(3600, "1:00:00")]
    [InlineData(5400, "1:30:00")]
    [InlineData(-30, "00:00")]
    public void FormatRemaining(double seconds, string expected)
        => Assert.Equal(expected, WorkspaceTimerText.FormatRemaining(TimeSpan.FromSeconds(seconds)));

    private static WorkspaceView View(DateTimeOffset? deadline, WorkspacePhase phase = WorkspacePhase.Ready,
        DateTimeOffset? submittedAt = null, string? detail = null)
        => new(5, "Lab 3", @"C:\x", deadline, phase, submittedAt, detail);

    [Fact]
    public void TimerText_Tones()
    {
        WorkspaceTimerDisplay normal = WorkspaceTimerText.Compute(View(Now.AddMinutes(30)), Now);
        Assert.Equal("Còn 30:00", normal.Main);
        Assert.Equal(WorkspaceTone.Normal, normal.Tone);

        WorkspaceTimerDisplay warn = WorkspaceTimerText.Compute(View(Now.AddMinutes(5)), Now);
        Assert.Equal(WorkspaceTone.Warning, warn.Tone);
        Assert.Equal(WorkspaceTone.Normal, WorkspaceTimerText.Compute(View(Now.AddMinutes(5).AddSeconds(1)), Now).Tone);

        WorkspaceTimerDisplay over = WorkspaceTimerText.Compute(View(Now.AddMinutes(-3).AddSeconds(-20)), Now);
        Assert.Equal(WorkspaceTone.Overdue, over.Tone);
        Assert.Equal("Đã hết giờ – chờ giảng viên thu bài", over.Main);
        Assert.Equal("Trễ 3 phút", over.Status);
        Assert.Equal(3, WorkspaceTimerText.LateMinutes(Now.AddMinutes(-3).AddSeconds(-20), Now));
    }

    [Fact]
    public void TimerText_SubmitStates()
    {
        var at = new DateTimeOffset(2026, 11, 28, 9, 45, 10, TimeSpan.FromHours(7));
        WorkspaceTimerDisplay done = WorkspaceTimerText.Compute(View(Now.AddMinutes(-10), WorkspacePhase.Submitted, at), Now);
        Assert.Equal($"Đã nộp lúc {at.ToLocalTime():HH:mm} ✓", done.Main);
        Assert.Equal(WorkspaceTone.Done, done.Tone);

        Assert.Equal("Đang nộp bài…", WorkspaceTimerText.Compute(View(Now.AddMinutes(1), WorkspacePhase.Submitting), Now).Main);

        WorkspaceTimerDisplay failed = WorkspaceTimerText.Compute(View(Now.AddMinutes(20), WorkspacePhase.SubmitFailed), Now);
        Assert.Equal("Nộp bài lỗi – giảng viên sẽ thu lại", failed.Status);
        Assert.Equal(WorkspaceTone.Error, failed.Tone);
        Assert.Equal("Còn 20:00", failed.Main);
    }

    // ---------------- folder name / marker ----------------

    [Theory]
    [InlineData("Lab 3 - Danh sach lien ket", "Lab 3 - Danh sach lien ket")]
    [InlineData("Lab 3 – Danh sách liên kết", "Lab 3 - Danh sach lien ket")]
    [InlineData("Đồ án: C#/Java", "Do an C Java")]
    [InlineData("../..", "BaiTap-5")]
    [InlineData("  ", "BaiTap-5")]
    [InlineData("con<>|*?", "con")]
    public void SanitizeFolderName(string input, string expected)
        => Assert.Equal(expected, WorkspaceAssignment.SanitizeFolderName(input, 5));

    [Fact]
    public void SanitizeFolderName_MaxLength()
        => Assert.True(WorkspaceAssignment.SanitizeFolderName(new string('a', 200), 5).Length <= 60);

    [Fact]
    public void ResolveFolder_NewThenSuffixForOtherExercise()
    {
        string parent = Path.Combine(_root, "BaiTap");
        WorkspaceFolder f1 = WorkspaceFiles.ResolveFolder(parent, "Lab", 5);
        Assert.Equal(Path.Combine(parent, "Lab"), f1.Path);
        Assert.False(f1.AlreadyPrepared);

        Directory.CreateDirectory(f1.Path);
        WorkspaceFiles.WriteMarker(f1.Path, 4); // folder of another exercise
        WorkspaceFolder f2 = WorkspaceFiles.ResolveFolder(parent, "Lab", 5);
        Assert.Equal(Path.Combine(parent, "Lab (2)"), f2.Path);
        Assert.False(f2.AlreadyPrepared);

        Directory.CreateDirectory(f2.Path);
        WorkspaceFiles.WriteMarker(f2.Path, 5);
        WorkspaceFolder again = WorkspaceFiles.ResolveFolder(parent, "Lab", 5);
        Assert.Equal(f2.Path, again.Path);
        Assert.True(again.AlreadyPrepared);
    }

    [Fact]
    public void ResolveFolder_StudentFolderWithoutMarker_NotMixed_EmptyReused()
    {
        string parent = Path.Combine(_root, "BaiTap");
        Directory.CreateDirectory(Path.Combine(parent, "Lab"));
        File.WriteAllText(Path.Combine(parent, "Lab", "mine.txt"), "x");
        Directory.CreateDirectory(Path.Combine(parent, "Lab (2)")); // empty, no marker → usable

        WorkspaceFolder f = WorkspaceFiles.ResolveFolder(parent, "Lab", 5);
        Assert.Equal(Path.Combine(parent, "Lab (2)"), f.Path);
        Assert.False(f.AlreadyPrepared);
    }

    [Fact]
    public void Marker_HiddenAndRoundTrip()
    {
        string dir = Path.Combine(_root, "m");
        Directory.CreateDirectory(dir);
        Assert.Null(WorkspaceFiles.ReadMarker(dir));
        WorkspaceFiles.WriteMarker(dir, 5);
        WorkspaceFiles.WriteMarker(dir, 6); // rewrite a hidden file
        string file = Path.Combine(dir, WorkspaceFiles.MarkerFileName);
        Assert.True(File.GetAttributes(file).HasFlag(FileAttributes.Hidden));
        Assert.Equal(6, WorkspaceFiles.ReadMarker(dir));
        File.SetAttributes(file, FileAttributes.Normal);
        File.WriteAllText(file, "junk");
        Assert.Null(WorkspaceFiles.ReadMarker(dir));
    }

    // ---------------- extraction ----------------

    [Fact]
    public void SafeExtract_RejectsZipSlip()
    {
        string zipPath = Path.Combine(_root, "slip.zip");
        File.WriteAllBytes(zipPath, Zip(
            ("../evil.txt", "x"),
            ("a/../../evil2.txt", "x"),
            ("/abs.txt", "x"),
            ("C:/Windows/evil3.txt", "x"),
            ("..\\evil4.txt", "x"),
            ("file.txt:stream", "x"),
            (".labmaster-workspace", "999"),
            ("src/", ""),
            ("src/Main.java", "class Main {}")));
        string dest = Path.Combine(_root, "out", "Lab");

        ExtractResult r = WorkspaceFiles.SafeExtract(zipPath, dest);

        Assert.Equal(1, r.Extracted);
        Assert.Equal(7, r.SkippedUnsafe);
        Assert.True(File.Exists(Path.Combine(dest, "src", "Main.java")));
        Assert.False(File.Exists(Path.Combine(_root, "out", "evil.txt")));
        Assert.False(File.Exists(Path.Combine(_root, "out", "evil2.txt")));
        Assert.False(File.Exists(Path.Combine(_root, "out", "evil4.txt")));
        Assert.False(File.Exists(Path.Combine(dest, WorkspaceFiles.MarkerFileName)));
    }

    [Theory]
    [InlineData("ok.txt", true)]
    [InlineData("a/b/c.txt", true)]
    [InlineData("a\\b.txt", true)]
    [InlineData("../x", false)]
    [InlineData("a/./b", false)]
    [InlineData("\\\\server\\share\\x", false)]
    [InlineData("", false)]
    public void SafeTarget(string name, bool ok)
    {
        string root = Path.Combine(_root, "d") + Path.DirectorySeparatorChar;
        Assert.Equal(ok, WorkspaceFiles.SafeTarget(root, name) != null);
    }

    [Fact]
    public void SafeExtract_NeverOverwrites()
    {
        string dest = Path.Combine(_root, "Lab");
        Directory.CreateDirectory(dest);
        File.WriteAllText(Path.Combine(dest, "Main.java"), "student work");
        string zipPath = Path.Combine(_root, "s.zip");
        File.WriteAllBytes(zipPath, Zip(("Main.java", "starter"), ("README.md", "read me")));

        ExtractResult r = WorkspaceFiles.SafeExtract(zipPath, dest);

        Assert.Equal(1, r.Extracted);
        Assert.Equal(1, r.SkippedExisting);
        Assert.Equal("student work", File.ReadAllText(Path.Combine(dest, "Main.java")));
        Assert.Equal("read me", File.ReadAllText(Path.Combine(dest, "README.md")));
    }

    [Fact]
    public void SafeExtract_BrokenZip_Throws()
    {
        string zipPath = Path.Combine(_root, "broken.zip");
        File.WriteAllText(zipPath, "not a zip");
        Assert.ThrowsAny<InvalidDataException>(() => WorkspaceFiles.SafeExtract(zipPath, Path.Combine(_root, "x")));
    }

    // ---------------- collection ----------------

    private string MakeWorkFolder()
    {
        string dir = Path.Combine(_root, "work");
        void Put(string rel, string content = "x")
        {
            string full = Path.Combine(dir, rel);
            Directory.CreateDirectory(Path.GetDirectoryName(full)!);
            File.WriteAllText(full, content);
        }

        Put("src/Main.java", "class Main {}");
        Put("README.md");
        Put("bin/Debug/app.exe");
        Put("obj/x.cache");
        Put(".vs/state");
        Put(".idea/ws.xml");
        Put(".vscode/settings.json");
        Put("node_modules/pkg/index.js");
        Put(".git/HEAD");
        Put("py/__pycache__/m.pyc");
        Put("py/m.py");
        Put("proj/x64/Release/a.dll");
        Put("proj/Debug/b.pdb");
        Put("proj/RELEASE/c.dll");
        Put("proj/Program.cs");
        WorkspaceFiles.WriteMarker(dir, 5);
        return dir;
    }

    [Fact]
    public void Collect_ExcludesBuildAndIdeFoldersAndMarker()
    {
        string dir = MakeWorkFolder();
        using var ms = new MemoryStream();
        CollectResult r = WorkspaceFiles.BuildSubmissionZip(dir, ms);

        Assert.Equal(["README.md", "proj/Program.cs", "py/m.py", "src/Main.java"], ZipNames(ms.ToArray()));
        Assert.Equal(4, r.Files);
        Assert.Empty(r.SkippedLocked);
    }

    [Fact]
    public void Collect_TooManyFiles_Throws()
    {
        string dir = MakeWorkFolder();
        Assert.Throws<WorkspaceLimitException>(() => WorkspaceFiles.BuildSubmissionZip(dir, new MemoryStream(), maxFiles: 3));
        using var ok = new MemoryStream();
        Assert.Equal(4, WorkspaceFiles.BuildSubmissionZip(dir, ok, maxFiles: 4).Files);
    }

    [Fact]
    public void Collect_TooLarge_Throws()
    {
        string dir = MakeWorkFolder();
        File.WriteAllBytes(Path.Combine(dir, "big.bin"), new byte[2048]);
        WorkspaceLimitException ex = Assert.Throws<WorkspaceLimitException>(
            () => WorkspaceFiles.BuildSubmissionZip(dir, new MemoryStream(), maxBytes: 1024));
        Assert.Contains("MB", ex.Message);
        File.WriteAllBytes(Path.Combine(dir, "bin", "huge.bin"), new byte[4096]); // excluded: does not count
        File.Delete(Path.Combine(dir, "big.bin"));
        WorkspaceFiles.BuildSubmissionZip(dir, new MemoryStream(), maxBytes: 1024);
    }

    [Fact]
    public void Collect_SharedOpenFileIncluded_ExclusiveLockSkipped()
    {
        string dir = MakeWorkFolder();
        string shared = Path.Combine(dir, "src", "Main.java");
        string locked = Path.Combine(dir, "README.md");
        using var ideHandle = new FileStream(shared, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite | FileShare.Delete);
        using var exclusive = new FileStream(locked, FileMode.Open, FileAccess.ReadWrite, FileShare.None);
        using var ms = new MemoryStream();

        CollectResult r = WorkspaceFiles.BuildSubmissionZip(dir, ms);

        Assert.Equal(["README.md"], r.SkippedLocked);
        List<string> names = ZipNames(ms.ToArray());
        Assert.Contains("src/Main.java", names);
        Assert.DoesNotContain("README.md", names);
        Assert.Contains("README.md", WorkspaceManager.SkippedDetail(r.SkippedLocked));
    }

    // ---------------- URLs / headers ----------------

    [Fact]
    public void BuildUrl_HostPortPathQuery()
    {
        Uri u = WorkspaceAssignment.BuildUrl("192.168.1.10", 8080, "/api/v1/agent/workspaces/5/starter", 7, "9f2c+/=");
        Assert.Equal("http://192.168.1.10:8080/api/v1/agent/workspaces/5/starter?computerId=7&token=9f2c%2B%2F%3D", u.AbsoluteUri);
        Assert.Equal("http://lab-server:9000/p?computerId=12&token=abc",
            WorkspaceAssignment.BuildUrl("lab-server", 9000, "/p", 12, "abc").AbsoluteUri);
        Assert.Equal("[fd00::1]", WorkspaceAssignment.BuildUrl("fd00::1", 8080, "/p", 1, "t").Host);
        Assert.Throws<ArgumentException>(() => WorkspaceAssignment.BuildUrl("", 8080, "/p", 1, "t"));
    }

    [Fact]
    public void Assignment_UploadUrl_UsesDownloadPortAndToken()
    {
        WorkspaceAssignment a = WorkspaceAssignment.FromPayload(Start(), Now, out _)!;
        Assert.Equal("http://10.0.0.2:8080/api/v1/agent/workspaces/5/submission?computerId=3&token=9f2c0000000000000000000000000abc",
            a.UploadUrl("10.0.0.2", 3).AbsoluteUri);
    }

    [Fact]
    public void StudentHeaders_UrlEncodedUtf8_EmptyWhenBlank()
    {
        IReadOnlyList<KeyValuePair<string, string>> h = WorkspaceManager.BuildStudentHeaders(" 2251220001 ", "Nguyễn Văn An");
        Assert.Equal("X-Student-Code", h[0].Key);
        Assert.Equal("2251220001", h[0].Value);
        Assert.Equal("X-Student-Name", h[1].Key);
        Assert.Equal("Nguy%E1%BB%85n%20V%C4%83n%20An", h[1].Value);
        Assert.Equal("Nguyễn Văn An", Uri.UnescapeDataString(h[1].Value));
        IReadOnlyList<KeyValuePair<string, string>> empty = WorkspaceManager.BuildStudentHeaders(null, "  ");
        Assert.Equal("", empty[0].Value);
        Assert.Equal("", empty[1].Value);
    }

    // ---------------- manager flows ----------------

    private string LabFolder => Path.Combine(Desktop, "BaiTap", "Lab 3 - Danh sach lien ket");

    [Fact]
    public async Task Start_DownloadsExtractsMarksAndReportsReady()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());

        Assert.Single(h.Http.Downloads);
        Assert.Equal("http://192.168.1.10:8080/api/v1/agent/workspaces/5/starter?computerId=7&token=9f2c0000000000000000000000000abc",
            h.Http.Downloads[0].AbsoluteUri);
        Assert.Equal("class Main {}", File.ReadAllText(Path.Combine(LabFolder, "Main.java")));
        Assert.Equal(5, WorkspaceFiles.ReadMarker(LabFolder));
        WorkspaceStatusPayload s = Assert.Single(h.Statuses);
        Assert.Equal(WorkspaceStatusPayload.Ready, s.State);
        Assert.Equal(LabFolder, s.Folder);
        Assert.Equal(WorkspacePhase.Ready, h.Manager.Current!.Phase);
        Assert.Equal(Now + new TimeSpan(1, 29, 59), h.Manager.Current.Deadline);
        Assert.Empty(Directory.EnumerateFiles(Temp)); // staged starter deleted
        Assert.Contains(h.Views, v => v?.Phase == WorkspacePhase.Preparing);
    }

    [Fact]
    public async Task Start_SameIdAgain_DoesNotReExtract_UpdatesDeadline()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());
        File.WriteAllText(Path.Combine(LabFolder, "Main.java"), "student work");

        await h.Manager.StartAsync(Start(deadlineAt: "2026-11-28T09:45:00")); // extension

        Assert.Single(h.Http.Downloads);
        Assert.Equal("student work", File.ReadAllText(Path.Combine(LabFolder, "Main.java")));
        Assert.Equal(Now + new TimeSpan(1, 44, 59), h.Manager.Current!.Deadline);
        Assert.Equal(2, h.Statuses.Count(s => s.State == WorkspaceStatusPayload.Ready)); // READY re-confirmed
    }

    [Fact]
    public async Task Start_AfterAgentRestart_MarkerMatches_NoDownload()
    {
        Harness first = NewHarness();
        await first.Manager.StartAsync(Start());
        File.WriteAllText(Path.Combine(LabFolder, "Main.java"), "student work");

        Harness second = NewHarness(); // fresh process: memory lost, marker on disk
        await second.Manager.StartAsync(Start());

        Assert.Empty(second.Http.Downloads);
        Assert.Equal("student work", File.ReadAllText(Path.Combine(LabFolder, "Main.java")));
        Assert.Equal(LabFolder, Assert.Single(second.Statuses).Folder);
    }

    [Fact]
    public async Task Start_FolderOfOtherExercise_UsesSuffix()
    {
        Directory.CreateDirectory(LabFolder);
        WorkspaceFiles.WriteMarker(LabFolder, 4);
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());
        Assert.Equal(LabFolder + " (2)", h.Manager.Current!.Folder);
        Assert.Equal(5, WorkspaceFiles.ReadMarker(LabFolder + " (2)"));
        Assert.Equal(4, WorkspaceFiles.ReadMarker(LabFolder));
    }

    [Fact]
    public async Task Start_ShaMismatch_ThreeAttempts_ThenDownloadFailed()
    {
        Harness h = NewHarness();
        for (int i = 0; i < 3; i++)
        {
            h.Http.DownloadFailures.Enqueue(new InvalidDataException());
        }

        await h.Manager.StartAsync(Start());

        Assert.Equal(3, h.Http.Downloads.Count);
        Assert.Equal([TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5)], h.Delays);
        WorkspaceStatusPayload s = Assert.Single(h.Statuses);
        Assert.Equal(WorkspaceStatusPayload.DownloadFailed, s.State);
        Assert.Contains("sha256", s.Detail);
        Assert.Equal(WorkspacePhase.DownloadFailed, h.Manager.Current!.Phase);
        Assert.False(File.Exists(Path.Combine(LabFolder, "Main.java")));
        Assert.Empty(Directory.EnumerateFiles(Temp));
    }

    [Fact]
    public async Task Start_NetworkErrorThenSuccess_Retries()
    {
        Harness h = NewHarness();
        h.Http.DownloadFailures.Enqueue(new WorkspaceHttpException("down"));
        await h.Manager.StartAsync(Start());
        Assert.Equal(2, h.Http.Downloads.Count);
        Assert.Equal(WorkspaceStatusPayload.Ready, Assert.Single(h.Statuses).State);
    }

    [Fact]
    public async Task Start_Forbidden_NoRetry_ThenResendRetries()
    {
        Harness h = NewHarness();
        h.Http.DownloadFailures.Enqueue(new WorkspaceHttpException("HTTP 403", HttpStatusCode.Forbidden));
        await h.Manager.StartAsync(Start());
        Assert.Single(h.Http.Downloads);
        Assert.Equal(WorkspaceStatusPayload.DownloadFailed, h.Statuses[0].State);
        Assert.Contains("403", h.Statuses[0].Detail);

        await h.Manager.StartAsync(Start()); // same id again: the failed download is retried
        Assert.Equal(2, h.Http.Downloads.Count);
        Assert.Equal(WorkspaceStatusPayload.Ready, h.Statuses[^1].State);
    }

    [Fact]
    public async Task Start_NoServerYet_DownloadFailed()
    {
        Harness h = NewHarness();
        h.Server = null;
        await h.Manager.StartAsync(Start());
        Assert.Empty(h.Http.Downloads);
        Assert.Equal(WorkspaceStatusPayload.DownloadFailed, Assert.Single(h.Statuses).State);
    }

    [Fact]
    public async Task Start_InvalidPayloadWithId_ReportsDownloadFailed()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(new WorkspaceStartPayload(5, "t", "f", 10, null, null, null, null, null, null));
        Assert.Equal(WorkspaceStatusPayload.DownloadFailed, Assert.Single(h.Statuses).State);
        Assert.Null(h.Manager.Current);
    }

    [Fact]
    public async Task Collect_ZipsUploadsWithHeaders_Submitted()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());
        Directory.CreateDirectory(Path.Combine(LabFolder, "bin"));
        File.WriteAllText(Path.Combine(LabFolder, "bin", "Main.class"), "x");
        File.WriteAllText(Path.Combine(LabFolder, "Main.java"), "done");
        h.Manager.SetStudent("2251220001", "Nguyễn Văn An");

        await h.Manager.CollectAsync(5);

        var upload = Assert.Single(h.Http.Uploads);
        Assert.Equal("http://192.168.1.10:8080/api/v1/agent/workspaces/5/submission?computerId=7&token=9f2c0000000000000000000000000abc",
            upload.Url.AbsoluteUri);
        Assert.Equal(["Main.java"], ZipNames(upload.Body));
        Assert.Contains(upload.Headers, kv => kv.Key == "X-Student-Code" && kv.Value == "2251220001");
        Assert.Contains(upload.Headers, kv => kv.Key == "X-Student-Name" && Uri.UnescapeDataString(kv.Value) == "Nguyễn Văn An");
        Assert.Equal(WorkspaceStatusPayload.Submitted, h.Statuses[^1].State);
        Assert.Equal(WorkspacePhase.Submitted, h.Manager.Current!.Phase);
        Assert.Equal(Now, h.Manager.Current.SubmittedAt);
        Assert.Empty(Directory.EnumerateFiles(Temp));
        Assert.True(Directory.Exists(LabFolder)); // never deleted
    }

    [Fact]
    public async Task Collect_Again_Resubmits()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());
        await h.Manager.CollectAsync(5);
        await h.Manager.CollectAsync(5); // "Thu lại"
        Assert.Equal(2, h.Http.Uploads.Count);
        Assert.Equal(2, h.Statuses.Count(s => s.State == WorkspaceStatusPayload.Submitted));
    }

    [Fact]
    public async Task Collect_UploadRetries_Backoff_2_5_10_ThenFails()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());
        for (int i = 0; i < 4; i++)
        {
            h.Http.UploadFailures.Enqueue(new WorkspaceHttpException("HTTP 503", HttpStatusCode.ServiceUnavailable));
        }

        await h.Manager.CollectAsync(5);

        Assert.Equal(4, h.Http.Uploads.Count);
        Assert.Equal([TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(10)], h.Delays);
        Assert.Equal(WorkspaceStatusPayload.SubmitFailed, h.Statuses[^1].State);
        Assert.Equal(WorkspacePhase.SubmitFailed, h.Manager.Current!.Phase);
    }

    [Fact]
    public async Task Collect_UploadRecoversAfterNetworkError()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());
        h.Http.UploadFailures.Enqueue(new WorkspaceHttpException("Lỗi mạng"));
        h.Http.UploadFailures.Enqueue(new WorkspaceHttpException("HTTP 500", HttpStatusCode.InternalServerError));
        await h.Manager.CollectAsync(5);
        Assert.Equal(3, h.Http.Uploads.Count);
        Assert.Equal([TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5)], h.Delays);
        Assert.Equal(WorkspaceStatusPayload.Submitted, h.Statuses[^1].State);
    }

    [Fact]
    public async Task Collect_Conflict_NoRetry()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());
        h.Http.UploadFailures.Enqueue(new WorkspaceHttpException("HTTP 409", HttpStatusCode.Conflict));
        await h.Manager.CollectAsync(5);
        Assert.Single(h.Http.Uploads);
        Assert.Empty(h.Delays);
        Assert.Equal(WorkspaceStatusPayload.SubmitFailed, h.Statuses[^1].State);
        Assert.Contains("409", h.Statuses[^1].Detail);
    }

    [Fact]
    public async Task Collect_TooManyFiles_SubmitFailedWithoutUpload()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());
        for (int i = 0; i < WorkspaceFiles.MaxSubmissionFiles + 1; i++)
        {
            File.WriteAllText(Path.Combine(LabFolder, $"f{i}.txt"), string.Empty);
        }

        await h.Manager.CollectAsync(5);
        Assert.Empty(h.Http.Uploads);
        Assert.Equal(WorkspaceStatusPayload.SubmitFailed, h.Statuses[^1].State);
        Assert.Contains("5000", h.Statuses[^1].Detail);
    }

    [Fact]
    public async Task Collect_OtherId_Ignored()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());
        await h.Manager.CollectAsync(99);
        Assert.Empty(h.Http.Uploads);
        Assert.Single(h.Statuses);
    }

    [Fact]
    public async Task Start_CollectingTrue_SubmitsAfterPrepare()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start(collecting: true));
        Assert.Single(h.Http.Downloads);
        Assert.Single(h.Http.Uploads);
        Assert.Equal([WorkspaceStatusPayload.Ready, WorkspaceStatusPayload.Submitted], h.Statuses.Select(s => s.State));
    }

    [Fact]
    public async Task End_ClosesTimer_KeepsFolder()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());
        Assert.False(h.Manager.End(99));
        Assert.True(h.Manager.End(5));
        Assert.Null(h.Manager.Current);
        Assert.Null(h.Views[^1]);
        Assert.True(File.Exists(Path.Combine(LabFolder, "Main.java")));
        await h.Manager.CollectAsync(5); // after END: ignored
        Assert.Empty(h.Http.Uploads);
    }

    [Fact]
    public async Task Start_DifferentId_ReplacesOld_KeepsOldFolder()
    {
        Harness h = NewHarness();
        await h.Manager.StartAsync(Start());
        await h.Manager.StartAsync(Start(id: 6, folderName: "Lab 4"));
        Assert.Equal(6, h.Manager.Current!.WorkspaceId);
        Assert.True(Directory.Exists(LabFolder));
        Assert.True(File.Exists(Path.Combine(Desktop, "BaiTap", "Lab 4", "Main.java")));
        await h.Manager.CollectAsync(5); // the old exercise is gone
        Assert.Empty(h.Http.Uploads);
    }

    // ---------------- HttpWorkspaceClient (stub handler, no network) ----------------

    private sealed class StubHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public HttpRequestMessage? Last;
        public byte[]? LastBody;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Last = request;
            if (request.Content != null)
            {
                LastBody = await request.Content.ReadAsByteArrayAsync(ct);
            }

            return respond(request);
        }
    }

    private static readonly Uri StubUrl = new("http://127.0.0.1:1/p?computerId=1&token=t");

    [Fact]
    public async Task HttpClient_Download_StreamsAndEnforcesLimit()
    {
        var handler = new StubHandler(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(new byte[100]) });
        using var client = new HttpWorkspaceClient(handler);
        using var ok = new MemoryStream();
        await client.DownloadAsync(StubUrl, ok, 100, CancellationToken.None);
        Assert.Equal(100, ok.Length);

        WorkspaceHttpException ex = await Assert.ThrowsAsync<WorkspaceHttpException>(
            () => client.DownloadAsync(StubUrl, new MemoryStream(), 99, CancellationToken.None));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, ex.StatusCode);
        Assert.False(ex.Retryable);
    }

    [Fact]
    public async Task HttpClient_Download_ErrorStatus()
    {
        using var client = new HttpWorkspaceClient(new StubHandler(_ => new HttpResponseMessage(HttpStatusCode.Forbidden)));
        WorkspaceHttpException ex = await Assert.ThrowsAsync<WorkspaceHttpException>(
            () => client.DownloadAsync(StubUrl, new MemoryStream(), 100, CancellationToken.None));
        Assert.Equal(HttpStatusCode.Forbidden, ex.StatusCode);
        Assert.False(ex.Retryable);
    }

    [Fact]
    public async Task HttpClient_Upload_ZipContentTypeAndHeaders()
    {
        var handler = new StubHandler(_ => new HttpResponseMessage(HttpStatusCode.OK));
        using var client = new HttpWorkspaceClient(handler);
        await client.UploadAsync(StubUrl, new MemoryStream([1, 2, 3]),
            WorkspaceManager.BuildStudentHeaders("SV1", "Lê Thị Bình"), CancellationToken.None);

        Assert.Equal(HttpMethod.Post, handler.Last!.Method);
        Assert.Equal("application/zip", handler.Last.Content!.Headers.ContentType!.MediaType);
        Assert.Equal([1, 2, 3], handler.LastBody);
        Assert.Equal("SV1", handler.Last.Headers.GetValues("X-Student-Code").Single());
        Assert.Equal("Lê Thị Bình", Uri.UnescapeDataString(handler.Last.Headers.GetValues("X-Student-Name").Single()));
    }

    [Fact]
    public async Task HttpClient_Upload_ServerErrorRetryable_NetworkRetryable()
    {
        using var client = new HttpWorkspaceClient(new StubHandler(_ => new HttpResponseMessage(HttpStatusCode.BadGateway)));
        WorkspaceHttpException ex = await Assert.ThrowsAsync<WorkspaceHttpException>(
            () => client.UploadAsync(StubUrl, new MemoryStream(), [], CancellationToken.None));
        Assert.True(ex.Retryable);

        using var broken = new HttpWorkspaceClient(new StubHandler(_ => throw new HttpRequestException("refused")));
        WorkspaceHttpException net = await Assert.ThrowsAsync<WorkspaceHttpException>(
            () => broken.UploadAsync(StubUrl, new MemoryStream(), [], CancellationToken.None));
        Assert.Null(net.StatusCode);
        Assert.True(net.Retryable);
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData(HttpStatusCode.RequestTimeout, true)]
    [InlineData(HttpStatusCode.TooManyRequests, true)]
    [InlineData(HttpStatusCode.ServiceUnavailable, true)]
    [InlineData(HttpStatusCode.Forbidden, false)]
    [InlineData(HttpStatusCode.Conflict, false)]
    [InlineData(HttpStatusCode.RequestEntityTooLarge, false)]
    public void RetryPolicy_ByStatus(HttpStatusCode? code, bool retry)
        => Assert.Equal(retry, new WorkspaceHttpException("x", code).Retryable);

    [Fact]
    public void RetryDelays_MatchSpec()
    {
        Assert.Equal([TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(10)], WorkspaceManager.UploadRetryDelays);
        Assert.Equal(2, WorkspaceManager.DownloadRetryDelays.Count); // 3 attempts in total
    }
}
