// The desktop's windows through user32, for windows.ps1 and minimizeWindows.ps1.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

/** A window, as the suite reads it (desktop.ts, `DesktopWindow`). */
public class CiWindow {
	public string process;
	public int pid;
	public string kind;
	public string title;
	public int left;
	public int top;
	public int right;
	public int bottom;
}

public static class CiWindows {
	[StructLayout(LayoutKind.Sequential)]
	struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
	[StructLayout(LayoutKind.Sequential)]
	struct POINT { public int X; public int Y; }
	[DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT point);
	[DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, int which);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string title);
	[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
	[DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int how);
	[DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
	[DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr window, out int process);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int max);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int max);
	[DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
	// DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2: places in the screen's own pixels.
	static void Aware() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
	static CiWindow Read(IntPtr window) {
		RECT r;
		GetWindowRect(window, out r);
		int id;
		GetWindowThreadProcessId(window, out id);
		string name = "?";
		try { using (Process p = Process.GetProcessById(id)) name = p.ProcessName; } catch (Exception) { }
		StringBuilder title = new StringBuilder(200), kind = new StringBuilder(200);
		GetWindowText(window, title, 200);
		GetClassName(window, kind, 200);
		return new CiWindow { process = name, pid = id, kind = kind.ToString(), title = title.ToString(), left = r.Left, top = r.Top, right = r.Right, bottom = r.Bottom };
	}
	public static CiWindow[] At(int left, int top, int width, int height, int points) {
		Aware();
		Dictionary<IntPtr, int> seen = new Dictionary<IntPtr, int>();
		for (int i = 0; i < points; i++)
			for (int j = 0; j < points; j++) {
				POINT p;
				p.X = left + (int)((i + 0.5) * width / points);
				p.Y = top + (int)((j + 0.5) * height / points);
				IntPtr window = WindowFromPoint(p);
				if (window == IntPtr.Zero) continue;
				IntPtr root = GetAncestor(window, 2); // GA_ROOT
				if (root != IntPtr.Zero) window = root;
				int count;
				seen.TryGetValue(window, out count);
				seen[window] = count + 1;
			}
		List<IntPtr> order = new List<IntPtr>(seen.Keys);
		order.Sort(delegate(IntPtr a, IntPtr b) { return seen[b].CompareTo(seen[a]); });
		return order.ConvertAll<CiWindow>(Read).ToArray();
	}
	public static void Minimize(int[] processes) {
		IntPtr window = IntPtr.Zero;
		for (int i = 0; i < 5000; i++) {
			window = FindWindowEx(IntPtr.Zero, window, null, null);
			if (window == IntPtr.Zero) break;
			int id;
			GetWindowThreadProcessId(window, out id);
			if (IsWindowVisible(window) && Array.IndexOf(processes, id) >= 0) ShowWindowAsync(window, 7); // SW_SHOWMINNOACTIVE
		}
	}
}
