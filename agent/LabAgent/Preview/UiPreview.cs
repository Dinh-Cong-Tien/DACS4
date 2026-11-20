using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Globalization;
using LabAgent.Exam;
using LabAgent.Net;
using LabAgent.UI;

namespace LabAgent.Preview;

/// <summary>
/// Command-line switches that show each student screen without a server, so the UI can be reviewed:
/// <c>--preview-lock</c>, <c>--preview-kiosk</c>, <c>--preview-multimonitor</c>, <c>--preview-vm</c>,
/// <c>--preview-broadcast</c>, <c>--preview-message</c>, <c>--preview-remote-badge</c>. Esc closes every preview (the real
/// screens cannot be closed by students) except the message popup, which never takes keyboard focus: close it with "Đóng"
/// or wait for it, and the remote badge, which is click-through and closes by itself after 15 s.
/// </summary>
internal static class UiPreview
{
    private const string SampleExamTitle = "Kiểm tra 15 phút – Mạng máy tính";

    public static bool TryRun(string[] args, out int exitCode)
    {
        exitCode = 0;
        string? mode = args
            .Select(a => a.Trim().ToLowerInvariant())
            .FirstOrDefault(a => a.StartsWith("--preview-", StringComparison.Ordinal));

        switch (mode)
        {
            case null:
                return false;
            case "--preview-lock":
                RunLock();
                return true;
            case "--preview-kiosk":
                RunKiosk(multiMonitor: false);
                return true;
            case "--preview-multimonitor":
                RunKiosk(multiMonitor: true);
                return true;
            case "--preview-vm":
                RunVm();
                return true;
            case "--preview-broadcast":
                RunBroadcast();
                return true;
            case "--preview-message":
                RunMessage();
                return true;
            case "--preview-remote-badge":
                RunRemoteBadge();
                return true;
            default:
                exitCode = 2; // unknown preview switch
                return true;
        }
    }

    private static void RunLock()
    {
        LockScreenGroup group = LockScreenGroup.Show(
            $"Vui lòng tập trung. Máy sẽ được mở khóa khi {Core.AgentTerms.Current.Manager} hướng dẫn xong phần này.",
            MachineInfo.MachineName,
            MachineInfo.GetLocalIPv4(),
            previewMode: true);
        LockScreenForm? primary = group.Primary;
        if (primary != null)
        {
            Application.Run(primary);
        }

        group.CloseAll();
    }

    private static void RunKiosk(bool multiMonitor)
    {
        ExamSession session = ExamSession.FromStartExam(new StartExamPayload(
            ExamId: 7,
            Title: SampleExamTitle,
            DurationMinutes: 15,
            RemainingSeconds: 15 * 60,
            Questions: SampleQuestions()));

        if (multiMonitor)
        {
            session.SetStudent("22IT123", "Nguyễn Văn A");
            session.SelectAnswer(1, "B");
            session.SelectAnswer(2, "C");
        }

        var form = new ExamKioskForm(session, MachineInfo.MachineName) { PreviewMode = true };
        form.SubmitRequested += autoSubmitted => SimulateServer(form, session, autoSubmitted);
        form.ResultDisplayFinished += form.ForceClose;
        form.NoAckDisplayFinished += form.ForceClose;
        form.FocusLost += () => System.Diagnostics.Debug.WriteLine("[preview] FOCUS_LOST would be reported");
        if (multiMonitor)
        {
            form.Shown += (_, _) => form.ShowMultiMonitorOverlay(true);
        }

        Application.Run(form);
    }

    /// <summary>
    /// Stands in for the server: submit → "Đang nộp bài..." → result after 1.5 s.
    /// PREVIEW ONLY: real agents never receive correct answers (Zero-Knowledge law); grading is done by
    /// the server. This local key exists only to make the preview score look realistic.
    /// </summary>
    private static void SimulateServer(ExamKioskForm form, ExamSession session, bool autoSubmitted)
    {
        if (!session.BeginSubmit(autoSubmitted))
        {
            return;
        }

        byte[] wire = ExamJson.SerializeSubmit(session.BuildSubmitPayload(MachineInfo.MachineName));
        System.Diagnostics.Debug.WriteLine("[preview] SUBMIT_EXAM " + System.Text.Encoding.UTF8.GetString(wire));
        session.MarkSubmitSent();
        form.ShowSubmitting();

        var timer = new System.Windows.Forms.Timer { Interval = 1500 };
        timer.Tick += (_, _) =>
        {
            timer.Stop();
            timer.Dispose();
            if (form.IsDisposed)
            {
                return;
            }

            string[] previewKey = { "B", "C", "D", "A", "B" };
            int total = session.Questions.Count;
            int correct = session.Questions
                .Select((q, i) => i < previewKey.Length && session.GetAnswer(q.Id) == previewKey[i])
                .Count(ok => ok);
            decimal score = total == 0 ? 0m : Math.Round(correct * 10m / total, 2);
            session.MarkDone();
            form.ShowResult(score, ExamSession.CorrectCountFromScore(score, total), total);
        };
        timer.Start();
    }

    private static ExamQuestion[] SampleQuestions() =>
    [
        new(1, "Cổng mặc định của giao thức HTTP là?",
            ["A. 21", "B. 80", "C. 443", "D. 8080"]),
        new(2, "Giao thức nào hoạt động ở tầng Giao vận (Transport) của mô hình OSI?",
            ["A. IP", "B. ARP", "C. TCP", "D. Ethernet"]),
        new(3, "Địa chỉ 239.255.42.99 mà hệ thống dùng để phát bài giảng thuộc lớp địa chỉ nào?",
            ["A. Lớp A", "B. Lớp B", "C. Lớp C", "D. Lớp D (Multicast)"]),
        new(4, "Lệnh nào thường được dùng để kiểm tra một máy khác trong mạng LAN có phản hồi hay không?",
            ["A. ping", "B. ipconfig", "C. netstat", "D. nslookup"]),
        new(5, "Trong bộ giao thức TCP/IP, điểm khác biệt quan trọng nhất của UDP so với TCP là gì? " +
               "Hãy chọn phát biểu đúng nhất khi xét tới việc truyền hình ảnh bài giảng tới nhiều máy cùng lúc.",
            [
                "A. UDP thiết lập kết nối bằng cơ chế bắt tay ba bước trước khi gửi dữ liệu",
                "B. UDP không đảm bảo thứ tự và độ tin cậy của gói tin, nhưng hỗ trợ gửi Multicast tới nhiều máy với chi phí thấp",
                "C. UDP chỉ hoạt động trong mạng không dây",
                "D. UDP luôn nhanh hơn TCP vì dữ liệu được mã hóa trước khi gửi",
            ]),
    ];

    private static void RunVm()
    {
        var form = new VmNoticeForm(SampleExamTitle) { PreviewMode = true };
        Application.Run(form);
    }

    /// <summary>
    /// SHOW_MESSAGE popup: a first message for 15 s; after 6 s a second one replaces it and restarts the countdown
    /// (single instance). The preview ends when the popup closes.
    /// </summary>
    private static void RunMessage()
    {
        var popup = new MessagePopupForm();
        popup.ShowMessage(new TeacherMessage(
            "Còn 5 phút nữa hết giờ, các em kiểm tra lại bài và nhớ lưu file vào thư mục D:\\BaiThucHanh trước khi nộp.",
            "Nguyễn Văn A",
            TeacherMessage.DefaultDurationSeconds));

        var replace = new System.Windows.Forms.Timer { Interval = 6000 };
        replace.Tick += (_, _) =>
        {
            replace.Stop();
            if (!popup.IsDisposed)
            {
                popup.ShowMessage(new TeacherMessage(
                    "Cả lớp chú ý: tiết sau chúng ta học tiếp chương 4 – Lập trình UDP Multicast.",
                    "Nguyễn Văn A",
                    10));
            }
        };
        popup.FormClosed += (_, _) => replace.Dispose();
        replace.Start();
        Application.Run(popup);
    }

    /// <summary>Remote Desktop badge (docs/04 §5.2): non-activating, click-through; the preview ends after 15 s.</summary>
    private static void RunRemoteBadge()
    {
        var badge = new RemoteIndicatorForm();
        badge.ShowBadge();
        var timer = new System.Windows.Forms.Timer { Interval = 15000 };
        timer.Tick += (_, _) =>
        {
            timer.Stop();
            badge.Close();
        };
        badge.FormClosed += (_, _) => timer.Dispose();
        timer.Start();
        Application.Run(badge);
    }

    private static void RunBroadcast()
    {
        var viewer = new BroadcastViewerForm { PreviewMode = true };
        var timer = new System.Windows.Forms.Timer { Interval = 1000 };
        int frame = 0;
        timer.Tick += (_, _) =>
        {
            viewer.ShowFrame(RenderSlide(++frame));
            viewer.SetWaiting(false);
        };
        viewer.Load += (_, _) => timer.Start(); // first second: the "waiting for the teacher" state
        viewer.FormClosed += (_, _) => timer.Dispose();
        Application.Run(viewer);
    }

    /// <summary>A 1280×720 "teacher screen" frame drawn with GDI+ (stands in for a decoded multicast JPEG).</summary>
    private static Bitmap RenderSlide(int frame)
    {
        const int W = 1280;
        const int H = 720;
        var bitmap = new Bitmap(W, H);
        using Graphics g = Graphics.FromImage(bitmap);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
        g.Clear(Color.White);

        using var primary = new SolidBrush(Theme.Primary);
        using var text = new SolidBrush(Theme.Text);
        using var secondary = new SolidBrush(Theme.TextSecondary);
        using var codeBack = new SolidBrush(Theme.SurfaceAlt);
        using var border = new Pen(Theme.Border);
        using var caption = new Font("Segoe UI Semibold", 15f, GraphicsUnit.Pixel);
        using var title = new Font("Segoe UI Semibold", 40f, GraphicsUnit.Pixel);
        using var body = new Font("Segoe UI", 24f, GraphicsUnit.Pixel);
        using var code = new Font("Consolas", 19f, GraphicsUnit.Pixel);
        using var footer = new Font("Segoe UI", 15f, GraphicsUnit.Pixel);

        g.FillRectangle(primary, 0, 0, W, 8);
        g.DrawString("MẠNG MÁY TÍNH  ·  CHƯƠNG 3", caption, primary, 64, 44);
        g.DrawString("Lập trình Socket TCP: đóng khung gói tin", title, text, 60, 70);

        string[] bullets =
        {
            "Mỗi gói tin có header 8 byte: Magic (0x4C4D), Opcode, Length – Big-Endian",
            "Luôn đọc đủ 8 + N byte bằng ReadExactly, không dùng ReadLine",
            "Mỗi socket chỉ có một khóa ghi: header và payload ghi liền nhau",
        };
        float y = 160;
        foreach (string bullet in bullets)
        {
            g.FillRectangle(primary, 66, y + 13, 8, 8);
            g.DrawString(bullet, body, text, 88, y);
            y += 44;
        }

        var codeRect = new Rectangle(64, 316, W - 128, 300);
        g.FillRectangle(codeBack, codeRect);
        g.DrawRectangle(border, codeRect);
        string[] lines =
        {
            "var header = new byte[8];",
            "await stream.ReadExactlyAsync(header, ct);",
            "ushort magic  = BinaryPrimitives.ReadUInt16BigEndian(header);",
            "ushort opcode = BinaryPrimitives.ReadUInt16BigEndian(header.AsSpan(2));",
            "int    length = BinaryPrimitives.ReadInt32BigEndian(header.AsSpan(4));",
            "if (magic != 0x4C4D || length < 0 || length > 8 * 1024 * 1024)",
            "    throw new InvalidDataException(\"Bad frame\");",
            "var payload = new byte[length];",
            "await stream.ReadExactlyAsync(payload, ct);",
        };
        float cy = codeRect.Top + 20;
        for (int i = 0; i < lines.Length; i++)
        {
            g.DrawString((i + 1).ToString(CultureInfo.InvariantCulture).PadLeft(2), code, secondary, codeRect.Left + 16, cy);
            g.DrawString(lines[i], code, text, codeRect.Left + 64, cy);
            cy += 29;
        }

        g.DrawLine(border, 64, H - 64, W - 64, H - 64);
        g.DrawString("Hybrid LabMaster  ·  Bài giảng trực tiếp", footer, secondary, 64, H - 50);
        string stamp = $"Khung hình #{frame}  ·  {DateTime.Now.ToString("HH:mm:ss", CultureInfo.InvariantCulture)}";
        SizeF stampSize = g.MeasureString(stamp, footer);
        g.DrawString(stamp, footer, secondary, W - 64 - stampSize.Width, H - 50);
        return bitmap;
    }
}
