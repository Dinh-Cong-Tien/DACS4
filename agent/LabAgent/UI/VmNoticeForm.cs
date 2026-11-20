using System.ComponentModel;
using LabAgent.UI.Controls;

namespace LabAgent.UI;

/// <summary>
/// Shown instead of the exam when the machine is a VM (docs/04 §9, TC09). Deliberately an ordinary
/// window: not TopMost, no keyboard hook, IsKioskModeActive stays false, so it can never trap the
/// machine. It has no close button; it is closed by the agent on END_EXAM (<see cref="CloseByServer"/>).
/// </summary>
[DesignerCategory("Code")]
internal sealed class VmNoticeForm : Form
{
    private bool _allowClose;

    public VmNoticeForm(string? examTitle)
    {
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        Text = "Hybrid LabMaster – Thông báo";
        FormBorderStyle = FormBorderStyle.FixedDialog;
        ControlBox = false;
        MaximizeBox = false;
        MinimizeBox = false;
        ShowIcon = false;
        ShowInTaskbar = true;
        TopMost = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Theme.Surface;
        ForeColor = Theme.Text;
        Font = Theme.Body;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        KeyPreview = true;

        var root = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            Location = Point.Empty,
            Margin = Padding.Empty,
            MinimumSize = new Size(560, 0),
        };
        root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));

        // Body: glyph | text
        var body = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 2,
            RowCount = 1,
            Padding = new Padding(24, 24, 32, 24),
            Margin = Padding.Empty,
            Dock = DockStyle.Fill,
        };
        body.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        body.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        body.RowStyles.Add(new RowStyle(SizeType.AutoSize));

        var glyph = new GlyphIcon(GlyphKind.Warning, Theme.Danger, Color.White, 40)
        {
            Anchor = AnchorStyles.Top | AnchorStyles.Left,
            Margin = new Padding(0, 2, 20, 0),
        };

        var text = new TableLayoutPanel
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            Margin = Padding.Empty,
            Anchor = AnchorStyles.Top | AnchorStyles.Left,
        };
        text.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));

        Theme.AddRow(text, Theme.MakeLabel("Không được làm bài trên máy ảo", Theme.Heading2, Theme.Text));

        Label reason = Theme.MakeWrappingLabel(
            "Hệ thống phát hiện máy tính này đang chạy trong môi trường máy ảo (VMware, VirtualBox, Hyper-V...). " +
            "Theo quy chế thi, đề thi không được hiển thị trên máy ảo.",
            Theme.Body, Theme.Text, 440);
        reason.Margin = new Padding(0, 10, 0, 0);
        Theme.AddRow(text, reason);

        Label action = Theme.MakeWrappingLabel(
            $"Sự việc đã được ghi nhận và gửi tới {Core.AgentTerms.Current.Manager}. Vui lòng chuyển sang một máy thật trong phòng " +
            $"và liên hệ {Core.AgentTerms.Current.Manager} coi thi.",
            Theme.Body, Theme.Text, 440);
        action.Margin = new Padding(0, 8, 0, 0);
        Theme.AddRow(text, action);

        if (!string.IsNullOrWhiteSpace(examTitle))
        {
            Label exam = Theme.MakeWrappingLabel($"{Core.AgentTerms.Current.ExamCap}: {examTitle}", Theme.Body, Theme.TextSecondary, 440);
            exam.Margin = new Padding(0, 16, 0, 0);
            Theme.AddRow(text, exam);
        }

        body.Controls.Add(glyph, 0, 0);
        body.Controls.Add(text, 1, 0);

        // Footer
        var footer = new BorderedTable(BorderSides.Top, Theme.Border)
        {
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            ColumnCount = 1,
            BackColor = Theme.SurfaceAlt,
            Padding = new Padding(24, 12, 24, 12),
            Margin = Padding.Empty,
            Dock = DockStyle.Fill,
        };
        footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
        Theme.AddRow(footer, Theme.MakeLabel(
            $"Cửa sổ này sẽ tự đóng khi {Core.AgentTerms.Current.Exam} kết thúc.  ·  Máy {Environment.MachineName}",
            Theme.Small, Theme.TextSecondary));

        Theme.AddRow(root, body);
        Theme.AddRow(root, footer);
        Controls.Add(root);

        ResumeLayout(false);
        PerformLayout();
    }

    internal bool PreviewMode { get; set; }

    /// <summary>END_EXAM received (no submission from a VM).</summary>
    public void CloseByServer()
    {
        _allowClose = true;
        if (IsHandleCreated)
        {
            Close();
        }
        else
        {
            Dispose();
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!_allowClose && e.CloseReason is not (CloseReason.WindowsShutDown or CloseReason.ApplicationExitCall))
        {
            e.Cancel = true;
        }

        base.OnFormClosing(e);
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (PreviewMode && keyData == Keys.Escape)
        {
            CloseByServer();
            return true;
        }

        return base.ProcessCmdKey(ref msg, keyData);
    }
}
