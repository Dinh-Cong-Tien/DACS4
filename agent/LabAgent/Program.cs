using LabAgent.Config;
using LabAgent.Core;
using LabAgent.Logging;
using LabAgent.Preview;
using LabAgent.UI;

namespace LabAgent;

internal static class Program
{
    private const string MutexName = @"Global\HybridLabMasterAgent";

    [STAThread]
    private static int Main(string[] args)
    {
        // docs/04 §0: Per-Monitor V2. ApplicationConfiguration.Initialize() (generated from the .csproj)
        // applies the same mode plus visual styles and GDI text rendering.
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        ApplicationConfiguration.Initialize();

        // A UI exception must never kill the agent (it would leave the lab without fail-safe handling).
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Log.Error("UI exception", e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
        {
            Log.Error("Unhandled exception" + (e.IsTerminating ? " (terminating)" : string.Empty), e.ExceptionObject as Exception);
            if (e.IsTerminating)
            {
                // docs/07 §1b: a dying agent must not leave Task Manager disabled / keys blocked until the next start.
                AgentController.EmergencyRelease?.Invoke();
                Log.Flush(TimeSpan.FromSeconds(1));
            }
        };
        TaskScheduler.UnobservedTaskException += (_, e) =>
        {
            Log.Warn("Unobserved task exception", e.Exception);
            e.SetObserved();
        };

        // Teacher previews run without the mutex so they also work next to a running agent.
        if (UiPreview.TryRun(args, out int previewExitCode))
        {
            return previewExitCode;
        }

        Mutex mutex;
        bool ownsMutex;
        try
        {
            mutex = new Mutex(initiallyOwned: true, MutexName, out ownsMutex);
        }
        catch (UnauthorizedAccessException)
        {
            return 0; // Mutex exists with another session's ACL: an agent is already running.
        }

        if (!ownsMutex)
        {
            mutex.Dispose();
            return 0; // Second instance: exit immediately (docs/04 §0).
        }

        try
        {
            ParentProcessMonitor.StartMonitoring();
            AgentSettings settings = AgentSettings.Load();
            AgentTerms.LoadCached(); // v1.7: display words from the last connection (docs/01 §3 terms)
            CommandLineOptions cli = CommandLineOptions.Parse(args); // --server <host>[:port], --room <id> (docs/04 §0)
            foreach (string error in cli.Errors)
            {
                Log.Warn("Command line: " + error + " (ignored)");
            }

            cli.ApplyTo(settings);
            using var tray = new TrayContext(settings);

            // TCP client, AgentState.ApplyState() (Lock / Kiosk / Broadcast), 15 s Fail-safe watchdog, remote,
            // multicast and exam flow. Created on the UI thread (it captures its SynchronizationContext).
            using var controller = new AgentController(settings, tray, args);
            controller.Start();
            Application.Run(tray);
        }
        finally
        {
            mutex.ReleaseMutex();
            mutex.Dispose();
            Log.Flush(TimeSpan.FromSeconds(2)); // the logger writes on a background thread
        }

        return 0;
    }
}
