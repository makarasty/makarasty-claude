// Size map of one drive or folder for `machine.mjs map`, loaded by walk.ps1 with Add-Type. Read only: it lists and sums, it
// never opens a file for writing, and it never follows a link (a junction, a symlink or any other reparse point is counted
// and skipped), so nothing is counted twice and no walk leaves the tree it was given.
//
// C# 5 only: Windows PowerShell 5.1 compiles it with the .NET Framework compiler. DirectoryInfo.EnumerateFileSystemInfos
// is the enumeration that framework has; a whole C: (4.25M entries) takes about 16 s at 8 threads and 165 MB.
//
// Sizes are bytes ON DISK: the length of a file, except a sparse, compressed or offline one, whose allocated size comes from
// GetCompressedFileSizeW (a call per such file only). A modified time in the future counts as now.
// Output (UTF-8 JSON, one object): totals, the denied folders, every folder holding at least keepMin bytes with its
// children of that size (the tree machine.mjs cuts its listing from), and the biggest files.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

public class WNode { public long Bytes, Alloc, Files, Newest; public List<string> Kids = new List<string>(); }

public static class MapWalk
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern uint GetCompressedFileSizeW(string f, out uint hi);

    const uint REPARSE = 0x400, DIR = 0x10, SPARSE = 0x200, COMPRESSED = 0x800, OFFLINE = 0x1000;
    const long EPOCH_TICKS = 621355968000000000L;
    static int parDepth, dop;
    static long entries, denied, links, files, dirs, logical, alloc, nowTicks;
    static long keepMin, fileMin;
    static ConcurrentDictionary<string, WNode> nodes = new ConcurrentDictionary<string, WNode>();
    static List<KeyValuePair<long, string>> big = new List<KeyValuePair<long, string>>();
    static List<string> deniedPaths = new List<string>();

    static long Allocated(string p, long size, uint attr)
    {
        if ((attr & (SPARSE | COMPRESSED | OFFLINE)) == 0) return size;
        uint hi; uint lo = GetCompressedFileSizeW(@"\\?\" + p, out hi);
        if (lo == 0xFFFFFFFF && Marshal.GetLastWin32Error() != 0) return size;
        return ((long)hi << 32) | lo;
    }

    static void AddFile(string p, long size, uint attr, long wt, WNode me)
    {
        long a = Allocated(p, size, attr);
        if (wt > nowTicks) wt = nowTicks;
        me.Bytes += size; me.Alloc += a; me.Files++;
        long ms = (wt - EPOCH_TICKS) / 10000;
        if (ms > me.Newest) me.Newest = ms;
        Interlocked.Increment(ref files);
        Interlocked.Add(ref logical, size); Interlocked.Add(ref alloc, a);
        if (a >= fileMin) lock (big) { big.Add(new KeyValuePair<long, string>(a, p + "|" + size + "|" + ms)); }
    }

    static void Deny(string dir)
    {
        Interlocked.Increment(ref denied);
        lock (deniedPaths) { if (deniedPaths.Count < 200) deniedPaths.Add(dir); }
    }

    static WNode Walk(string dir, int d)
    {
        WNode me = new WNode();
        List<string> subs = new List<string>();
        string sep = dir.EndsWith("\\") ? "" : "\\";
        IEnumerator<FileSystemInfo> en;
        try { en = new DirectoryInfo(@"\\?\" + dir).EnumerateFileSystemInfos().GetEnumerator(); }
        catch { Deny(dir); return me; }
        try
        {
            while (en.MoveNext())
            {
                FileSystemInfo fi = en.Current; uint at = (uint)fi.Attributes;
                Interlocked.Increment(ref entries);
                if ((at & REPARSE) != 0) { Interlocked.Increment(ref links); continue; }
                string p = dir + sep + fi.Name;
                if ((at & DIR) != 0) { Interlocked.Increment(ref dirs); subs.Add(p); continue; }
                AddFile(p, ((FileInfo)fi).Length, at, fi.LastWriteTimeUtc.Ticks, me);
            }
        }
        catch { Deny(dir); }
        finally { en.Dispose(); }
        WNode[] rs = new WNode[subs.Count];
        if (d <= parDepth && subs.Count > 1)
            Parallel.For(0, subs.Count, new ParallelOptions { MaxDegreeOfParallelism = dop }, i => { rs[i] = Walk(subs[i], d + 1); });
        else for (int i = 0; i < subs.Count; i++) rs[i] = Walk(subs[i], d + 1);
        for (int i = 0; i < subs.Count; i++)
        {
            me.Bytes += rs[i].Bytes; me.Alloc += rs[i].Alloc; me.Files += rs[i].Files;
            if (rs[i].Newest > me.Newest) me.Newest = rs[i].Newest;
            if (rs[i].Alloc >= keepMin) me.Kids.Add(subs[i]);
        }
        if (me.Alloc >= keepMin || d == 0) nodes[dir] = me;
        return me;
    }

    static string J(string s) { return "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\""; }

    // root: C:\ or C:\some\folder, no trailing slash except a drive root. Returns a one-line summary; the JSON goes to outFile.
    public static string Run(string root, int concurrency, long keepMinBytes, long fileMinBytes, string outFile)
    {
        dop = concurrency; parDepth = 2; keepMin = keepMinBytes; fileMin = fileMinBytes; nowTicks = DateTime.UtcNow.Ticks;
        ThreadPool.SetMinThreads(Math.Max(concurrency * 2, 16), 16);
        var sw = System.Diagnostics.Stopwatch.StartNew();
        WNode top = Walk(root, 0);
        double wall = sw.Elapsed.TotalSeconds;
        long driveTotal = 0, driveFree = 0, mft = 0;
        bool isRoot = root.Length <= 3;
        if (isRoot)
        {
            try { DriveInfo di = new DriveInfo(root.Substring(0, 1)); driveTotal = di.TotalSize; driveFree = di.AvailableFreeSpace; } catch { }
            try { mft = new FileInfo(@"\\?\" + root.Substring(0, 2) + @"\$MFT").Length; } catch { }
        }
        var ns = new List<string>();
        foreach (var kv in nodes)
            ns.Add("{\"path\":" + J(kv.Key) + ",\"bytes\":" + kv.Value.Bytes + ",\"alloc\":" + kv.Value.Alloc + ",\"files\":" + kv.Value.Files + ",\"newest\":" + kv.Value.Newest +
                ",\"kids\":[" + string.Join(",", kv.Value.Kids.Select(k => J(k)).ToArray()) + "]}");
        var fl = big.OrderByDescending(x => x.Key).Take(200).Select(x =>
        {
            var q = x.Value.Split('|');
            return "{\"path\":" + J(q[0]) + ",\"bytes\":" + q[1] + ",\"alloc\":" + x.Key + ",\"mtime\":" + q[2] + "}";
        });
        var pr = System.Diagnostics.Process.GetCurrentProcess();
        string json = "{\"root\":" + J(root) + ",\"engine\":\"cs\",\"wallSec\":" + wall.ToString("F1", System.Globalization.CultureInfo.InvariantCulture) +
            ",\"peakWSMB\":" + (pr.PeakWorkingSet64 / 1048576) + ",\"entries\":" + entries + ",\"files\":" + files + ",\"dirs\":" + dirs + ",\"links\":" + links +
            ",\"denied\":" + denied + ",\"logical\":" + logical + ",\"alloc\":" + alloc + ",\"driveTotal\":" + driveTotal + ",\"driveFree\":" + driveFree + ",\"mft\":" + mft +
            ",\"deniedPaths\":[" + string.Join(",", deniedPaths.Select(x => J(x)).ToArray()) + "]" +
            ",\"nodes\":[" + string.Join(",", ns.ToArray()) + "],\"bigFiles\":[" + string.Join(",", fl.ToArray()) + "]}";
        File.WriteAllText(outFile, json, new UTF8Encoding(false));
        return "walked " + entries + " entries in " + wall.ToString("F1", System.Globalization.CultureInfo.InvariantCulture) + " s";
    }
}
