using System.Diagnostics;
using System.Runtime.InteropServices;
using LabAgent.Logging;

namespace LabAgent.Core;

/// <summary>
/// Monitors the parent process that launched LabAgent (e.g. cmd.exe, powershell.exe, Windows Terminal).
/// If the user closes the console/terminal window (clicks the [X] button), this monitor automatically
/// shuts down LabAgent so it does not remain running as an orphaned background process during testing.
/// In production (launched by Windows shell/registry), the parent is explorer.exe and is ignored.
/// </summary>
internal static class ParentProcessMonitor
{
    private const uint TH32CS_SNAPPROCESS = 0x00000002;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
    private struct PROCESSENTRY32
    {
        public uint dwSize;
        public uint cntUsage;
        public uint th32ProcessID;
        public IntPtr th32DefaultHeapID;
        public uint th32ModuleID;
        public uint cntThreads;
        public uint th32ParentProcessID;
        public int pcPriClassBase;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
        public string szExeFile;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);

    [DllImport("kernel32.dll")]
    private static extern bool Process32First(IntPtr hSnapshot, ref PROCESSENTRY32 lppe);

    [DllImport("kernel32.dll")]
    private static extern bool Process32Next(IntPtr hSnapshot, ref PROCESSENTRY32 lppe);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    public static void StartMonitoring()
    {
        try
        {
            int currentPid = Environment.ProcessId;
            int parentPid = GetParentProcessId(currentPid);
            if (parentPid <= 0)
            {
                return;
            }

            Process parent;
            try
            {
                parent = Process.GetProcessById(parentPid);
            }
            catch
            {
                return; // Parent already exited
            }

            string name = parent.ProcessName.ToLowerInvariant();
            // Only monitor if launched from a terminal/console (cmd, powershell, pwsh, windows terminal, etc.)
            if (name.Contains("cmd") || name.Contains("powershell") || name.Contains("pwsh") ||
                name.Contains("windowsterminal") || name.Contains("wt") || name.Contains("conhost"))
            {
                Log.Info($"Attached to parent console: {parent.ProcessName} (PID {parentPid}). Agent will exit when console is closed.");

                var thread = new Thread(() =>
                {
                    try
                    {
                        parent.WaitForExit();
                        Log.Info("Parent console closed. Terminating LabAgent.");
                        AgentController.EmergencyRelease?.Invoke();
                        Environment.Exit(0);
                    }
                    catch
                    {
                        // Ignore
                    }
                })
                {
                    IsBackground = true,
                    Name = "ConsoleParentWatcher"
                };

                thread.Start();
            }
        }
        catch (Exception ex)
        {
            Log.Warn("ParentProcessMonitor initialization skipped: " + ex.Message);
        }
    }

    private static int GetParentProcessId(int pid)
    {
        IntPtr snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if (snapshot == IntPtr.Zero || snapshot == new IntPtr(-1))
        {
            return 0;
        }

        try
        {
            var procEntry = new PROCESSENTRY32
            {
                dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32))
            };

            if (Process32First(snapshot, ref procEntry))
            {
                do
                {
                    if (procEntry.th32ProcessID == (uint)pid)
                    {
                        return (int)procEntry.th32ParentProcessID;
                    }
                } while (Process32Next(snapshot, ref procEntry));
            }
        }
        finally
        {
            CloseHandle(snapshot);
        }

        return 0;
    }
}
