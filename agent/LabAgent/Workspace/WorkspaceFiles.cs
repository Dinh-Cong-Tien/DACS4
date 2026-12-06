using System.Globalization;
using System.IO.Compression;

namespace LabAgent.Workspace;

/// <summary>Result of <see cref="WorkspaceFiles.ResolveFolder"/>: the work folder and whether it already holds this exercise.</summary>
public sealed record WorkspaceFolder(string Path, bool AlreadyPrepared);

/// <summary>Result of <see cref="WorkspaceFiles.SafeExtract"/>.</summary>
public sealed record ExtractResult(int Extracted, int SkippedUnsafe, int SkippedExisting);

/// <summary>Result of <see cref="WorkspaceFiles.BuildSubmissionZip"/>.</summary>
public sealed record CollectResult(int Files, long Bytes, IReadOnlyList<string> SkippedLocked);

/// <summary>The work folder breaks the 50 MB / 5 000-file limit (docs/01 0x0091) → SUBMIT_FAILED with the message.</summary>
public sealed class WorkspaceLimitException(string message) : Exception(message);

/// <summary>
/// v1.10 disk side of the practice exercise (docs/04 §15): work folder resolution with the hidden marker file, safe
/// ("zip slip"-proof, never overwriting) extraction and the submission zip (excluded build / IDE folders, limits,
/// files locked by an IDE). Pure file-system code on explicit paths — tests use temp directories only.
/// </summary>
public static class WorkspaceFiles
{
    public const string MarkerFileName = ".labmaster-workspace";
    public const string ParentFolderName = "BaiTap";
    public const long MaxSubmissionBytes = 50L * 1024 * 1024;
    public const int MaxSubmissionFiles = 5000;
    public const long MaxStarterBytes = 50L * 1024 * 1024;
    public const long MaxExtractedBytes = 500L * 1024 * 1024; // zip-bomb guard for the starter
    public const int MaxExtractEntries = 20_000;
    public const int MaxSuffix = 99;

    /// <summary>Folders never collected, at any depth (case-insensitive) – docs/01 0x0091.</summary>
    public static readonly IReadOnlySet<string> ExcludedFolders = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "bin", "obj", ".vs", ".idea", ".vscode", "node_modules", ".git", "__pycache__", "x64", "Debug", "Release",
    };

    /// <summary><c>&lt;desktop&gt;\BaiTap</c>.</summary>
    public static string ParentFolder(string desktop) => Path.Combine(desktop, ParentFolderName);

    /// <summary>
    /// docs/01 0x0090: a folder whose marker holds this <paramref name="workspaceId"/> is reused (not extracted again –
    /// the student keeps the work), looking at <c>&lt;name&gt;</c>, <c>&lt;name&gt; (2)</c>, … first. Otherwise the first
    /// name that does not exist (or is an empty folder without marker) is used; a folder of another exercise or the
    /// student's own folder is never mixed in.
    /// </summary>
    public static WorkspaceFolder ResolveFolder(string parent, string folderName, long workspaceId)
    {
        for (int i = 1; i <= MaxSuffix; i++)
        {
            string candidate = Candidate(parent, folderName, i);
            if (Directory.Exists(candidate) && ReadMarker(candidate) == workspaceId)
            {
                return new WorkspaceFolder(candidate, true);
            }
        }

        for (int i = 1; i <= MaxSuffix; i++)
        {
            string candidate = Candidate(parent, folderName, i);
            if (File.Exists(candidate))
            {
                continue;
            }

            if (!Directory.Exists(candidate) || IsEmptyDirectory(candidate))
            {
                return new WorkspaceFolder(candidate, false);
            }
        }

        throw new IOException($"Không tìm được tên thư mục trống cho '{folderName}'");
    }

    private static string Candidate(string parent, string name, int index)
        => Path.Combine(parent, index == 1 ? name : string.Create(CultureInfo.InvariantCulture, $"{name} ({index})"));

    private static bool IsEmptyDirectory(string path)
    {
        try
        {
            return !Directory.EnumerateFileSystemEntries(path).Any();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    /// <summary>The workspaceId in <c>&lt;folder&gt;\.labmaster-workspace</c>; null when absent / unreadable.</summary>
    public static long? ReadMarker(string folder)
    {
        try
        {
            string file = Path.Combine(folder, MarkerFileName);
            if (!File.Exists(file))
            {
                return null;
            }

            string text = File.ReadAllText(file).Trim();
            return long.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out long id) ? id : null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    /// <summary>Writes the hidden marker file (the folder must exist).</summary>
    public static void WriteMarker(string folder, long workspaceId)
    {
        string file = Path.Combine(folder, MarkerFileName);
        if (File.Exists(file))
        {
            File.SetAttributes(file, FileAttributes.Normal); // a Hidden file cannot be overwritten by WriteAllText
        }

        File.WriteAllText(file, workspaceId.ToString(CultureInfo.InvariantCulture));
        File.SetAttributes(file, FileAttributes.Hidden);
    }

    /// <summary>
    /// Extracts <paramref name="zipPath"/> into <paramref name="destination"/> safely: entries with an absolute / drive
    /// path, a <c>..</c> segment or that resolve outside the destination are skipped (zip slip); an existing file is
    /// never overwritten; the marker name is never written from the zip. Throws <see cref="InvalidDataException"/> for a
    /// broken zip or one that is too big when extracted.
    /// </summary>
    public static ExtractResult SafeExtract(string zipPath, string destination)
    {
        string root = Path.GetFullPath(destination);
        string rootWithSep = Path.EndsInDirectorySeparator(root) ? root : root + Path.DirectorySeparatorChar;
        Directory.CreateDirectory(root);
        int extracted = 0, unsafeCount = 0, existing = 0;
        long total = 0;

        using ZipArchive zip = ZipFile.OpenRead(zipPath);
        if (zip.Entries.Count > MaxExtractEntries)
        {
            throw new InvalidDataException($"File đề có quá nhiều mục ({zip.Entries.Count})");
        }

        foreach (ZipArchiveEntry entry in zip.Entries)
        {
            string? target = SafeTarget(rootWithSep, entry.FullName);
            if (target == null)
            {
                unsafeCount++;
                continue;
            }

            bool isDirectory = entry.FullName.EndsWith('/') || entry.FullName.EndsWith('\\');
            if (isDirectory)
            {
                if (!File.Exists(target))
                {
                    Directory.CreateDirectory(target);
                }

                continue;
            }

            if (string.Equals(Path.GetFileName(target), MarkerFileName, StringComparison.OrdinalIgnoreCase))
            {
                unsafeCount++;
                continue;
            }

            if (File.Exists(target) || Directory.Exists(target))
            {
                existing++;
                continue;
            }

            total += Math.Max(0, entry.Length);
            if (total > MaxExtractedBytes)
            {
                throw new InvalidDataException("File đề giải nén quá lớn");
            }

            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                entry.ExtractToFile(target, overwrite: false);
                extracted++;
            }
            catch (Exception ex) when (ex is IOException and not FileNotFoundException || ex is UnauthorizedAccessException)
            {
                unsafeCount++; // invalid name for Windows / file appeared meanwhile: skip that entry only
            }
        }

        return new ExtractResult(extracted, unsafeCount, existing);
    }

    /// <summary>Full target path for a zip entry, or null when it is unsafe (zip slip, absolute, drive, ADS, empty).</summary>
    internal static string? SafeTarget(string rootWithSep, string entryName)
    {
        if (string.IsNullOrWhiteSpace(entryName))
        {
            return null;
        }

        string name = entryName.Replace('\\', '/');
        if (name.StartsWith('/') || name.Contains(':') || name.Any(char.IsControl))
        {
            return null; // absolute, drive letter / UNC, alternate data stream
        }

        string[] segments = name.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (segments.Length == 0 || segments.Any(s => s == ".." || s == "." || s.Trim().Length == 0))
        {
            return null;
        }

        string full;
        try
        {
            full = Path.GetFullPath(Path.Combine(rootWithSep, Path.Combine(segments)));
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
        {
            return null;
        }

        return full.StartsWith(rootWithSep, StringComparison.OrdinalIgnoreCase) && full.Length > rootWithSep.Length ? full : null;
    }

    /// <summary>
    /// Lists the files to collect (relative paths with '/'), skipping excluded folders at any depth, the marker file
    /// and reparse points (links never lead outside the folder). Throws <see cref="WorkspaceLimitException"/> past
    /// 5 000 files or 50 MB.
    /// </summary>
    public static IReadOnlyList<(string Relative, string Full, long Length)> ListSubmissionFiles(string folder,
        long maxBytes = MaxSubmissionBytes, int maxFiles = MaxSubmissionFiles)
    {
        var result = new List<(string, string, long)>();
        long total = 0;
        var pending = new Stack<(DirectoryInfo Dir, string Prefix)>();
        pending.Push((new DirectoryInfo(folder), string.Empty));
        while (pending.Count > 0)
        {
            (DirectoryInfo dir, string prefix) = pending.Pop();
            FileSystemInfo[] items;
            try
            {
                items = dir.GetFileSystemInfos();
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                continue;
            }

            foreach (FileSystemInfo item in items.OrderBy(i => i.Name, StringComparer.OrdinalIgnoreCase))
            {
                if ((item.Attributes & FileAttributes.ReparsePoint) != 0)
                {
                    continue;
                }

                if (item is DirectoryInfo sub)
                {
                    if (!ExcludedFolders.Contains(sub.Name))
                    {
                        pending.Push((sub, prefix + sub.Name + "/"));
                    }

                    continue;
                }

                if (item is not FileInfo file
                    || (prefix.Length == 0 && string.Equals(file.Name, MarkerFileName, StringComparison.OrdinalIgnoreCase)))
                {
                    continue;
                }

                total += file.Length;
                result.Add((prefix + file.Name, file.FullName, file.Length));
                if (result.Count > maxFiles)
                {
                    throw new WorkspaceLimitException($"Thư mục bài làm có quá {maxFiles} file (đã bỏ bin/obj/.git…)");
                }

                if (total > maxBytes)
                {
                    throw new WorkspaceLimitException($"Thư mục bài làm vượt {maxBytes / (1024 * 1024)} MB (đã bỏ bin/obj/.git…)");
                }
            }
        }

        return result;
    }

    /// <summary>
    /// Zips the work folder into <paramref name="output"/> (left open). Files locked by an IDE are opened with
    /// <c>FileShare.ReadWrite | FileShare.Delete</c>; a file still unreadable is skipped and listed in
    /// <see cref="CollectResult.SkippedLocked"/>. Throws <see cref="WorkspaceLimitException"/> past the limits.
    /// </summary>
    public static CollectResult BuildSubmissionZip(string folder, Stream output,
        long maxBytes = MaxSubmissionBytes, int maxFiles = MaxSubmissionFiles)
    {
        IReadOnlyList<(string Relative, string Full, long Length)> files = ListSubmissionFiles(folder, maxBytes, maxFiles);
        var skipped = new List<string>();
        int count = 0;
        long bytes = 0;
        using (var zip = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach ((string relative, string full, _) in files)
            {
                FileStream source;
                try
                {
                    source = new FileStream(full, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    skipped.Add(relative);
                    continue;
                }

                using (source)
                {
                    ZipArchiveEntry entry = zip.CreateEntry(relative, CompressionLevel.Optimal);
                    try
                    {
                        entry.LastWriteTime = File.GetLastWriteTime(full);
                    }
                    catch (ArgumentOutOfRangeException)
                    {
                        // dates outside the zip range: keep the default
                    }

                    using Stream target = entry.Open();
                    try
                    {
                        source.CopyTo(target);
                    }
                    catch (IOException)
                    {
                        // a locked region (byte-range lock) – the entry stays with what was read; still report it
                        skipped.Add(relative);
                        continue;
                    }

                    count++;
                    bytes += source.Length;
                }
            }
        }

        return new CollectResult(count, bytes, skipped);
    }
}
