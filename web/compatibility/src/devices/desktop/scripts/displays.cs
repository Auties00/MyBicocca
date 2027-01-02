// The displays through user32, for display.ps1 and virtualDisplay.ps1. In C#, as PowerShell copies a struct where its
// fields are set.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
internal struct DEVMODE {
	[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
	public short dmSpecVersion; public short dmDriverVersion; public short dmSize; public short dmDriverExtra;
	public int dmFields; public int dmPositionX; public int dmPositionY;
	public int dmDisplayOrientation; public int dmDisplayFixedOutput;
	public short dmColor; public short dmDuplex; public short dmYResolution; public short dmTTOption; public short dmCollate;
	[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
	public short dmLogPixels; public int dmBitsPerPel; public int dmPelsWidth; public int dmPelsHeight;
	public int dmDisplayFlags; public int dmDisplayFrequency; public int dmICMMethod; public int dmICMIntent;
	public int dmMediaType; public int dmDitherType; public int dmReserved1; public int dmReserved2;
	public int dmPanningWidth; public int dmPanningHeight;
}

/** What the scripts say, as the suite reads it (display.ts). */
public class CiSize {
	public int width;
	public int height;
	public CiSize() { }
	internal CiSize(DEVMODE dm) { width = dm.dmPelsWidth; height = dm.dmPelsHeight; }
	internal static void Add(List<CiSize> seen, DEVMODE dm) {
		if (!seen.Exists(delegate(CiSize s) { return s.width == dm.dmPelsWidth && s.height == dm.dmPelsHeight; })) seen.Add(new CiSize(dm));
	}
}
public class CiAdapter {
	public string name;
	public string description;
	public int flags;
	public CiSize size;
}
public class CiScale {
	public int min;
	public int current;
	public int max;
}

public static class CiScreen {
	[StructLayout(LayoutKind.Sequential)]
	struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
	[DllImport("user32.dll")]
	static extern bool SystemParametersInfo(int action, int param, ref RECT rect, int winIni);
	[DllImport("user32.dll")]
	static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
	// Makes the script's thread per-monitor DPI aware (DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2):
	// Windows scales what a process unaware of DPI reads of a scaled display down to 96 dpi, so that
	// the work area would come out in the scaled pixels rather than the screen's.
	internal static void Aware() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
	// SPI_GETWORKAREA: the primary screen less the taskbar.
	public static CiSize Work() {
		Aware();
		RECT r = new RECT();
		if (!SystemParametersInfo(0x30, 0, ref r, 0)) throw new InvalidOperationException("SystemParametersInfo failed");
		return new CiSize { width = r.Right - r.Left, height = r.Bottom - r.Top };
	}
}

public static class CiDisplay {
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern bool EnumDisplaySettings(string device, int mode, ref DEVMODE dm);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern int ChangeDisplaySettingsEx(string device, ref DEVMODE dm, IntPtr hwnd, int flags, IntPtr param);
	const int ENUM_CURRENT_SETTINGS = -1;
	static bool Mode(int index, out DEVMODE dm) {
		dm = new DEVMODE();
		dm.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
		return EnumDisplaySettings(null, index, ref dm);
	}
	public static CiSize Current() {
		DEVMODE dm;
		if (!Mode(ENUM_CURRENT_SETTINGS, out dm)) throw new InvalidOperationException("EnumDisplaySettings failed");
		return new CiSize(dm);
	}
	public static CiSize[] Offered() {
		List<CiSize> seen = new List<CiSize>();
		DEVMODE dm;
		for (int i = 0; Mode(i, out dm); i++) CiSize.Add(seen, dm);
		return seen.ToArray();
	}
	public static int Set(int width, int height) {
		DEVMODE now, dm, best = new DEVMODE();
		if (!Mode(ENUM_CURRENT_SETTINGS, out now)) throw new InvalidOperationException("EnumDisplaySettings failed");
		int bestScore = -1;
		for (int i = 0; Mode(i, out dm); i++) {
			if (dm.dmPelsWidth != width || dm.dmPelsHeight != height) continue;
			int score = (dm.dmBitsPerPel == now.dmBitsPerPel ? 2 : 0) + (dm.dmDisplayFrequency == now.dmDisplayFrequency ? 1 : 0);
			if (score > bestScore) { best = dm; bestScore = score; }
		}
		// DISP_CHANGE_BADMODE: no such mode.
		if (bestScore < 0) return -2;
		// DM_BITSPERPEL | DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY
		best.dmFields = 0x40000 | 0x80000 | 0x100000 | 0x400000;
		// CDS_UPDATEREGISTRY | CDS_GLOBAL
		return ChangeDisplaySettingsEx(null, ref best, IntPtr.Zero, 0x1 | 0x8, IntPtr.Zero);
	}
}

public static class CiVirtual {
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
	struct DISPLAY_DEVICE {
		public int cb;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
		public int StateFlags;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
	}
	[StructLayout(LayoutKind.Sequential)] struct LUID { public uint Low; public int High; }
	[StructLayout(LayoutKind.Sequential)] struct PATH_SOURCE { public LUID adapterId; public uint id; public uint modeInfoIdx; public uint statusFlags; }
	[StructLayout(LayoutKind.Sequential)] struct PATH_TARGET { public LUID adapterId; public uint id; public uint modeInfoIdx; public uint outputTechnology; public uint rotation; public uint scaling; public uint refreshNum; public uint refreshDen; public uint scanLineOrdering; public int targetAvailable; public uint statusFlags; }
	[StructLayout(LayoutKind.Sequential)] struct PATH { public PATH_SOURCE sourceInfo; public PATH_TARGET targetInfo; public uint flags; }
	[StructLayout(LayoutKind.Explicit, Size = 64)] struct MODE { [FieldOffset(0)] public uint infoType; }
	[StructLayout(LayoutKind.Sequential)] struct HEADER { public int type; public uint size; public LUID adapterId; public uint id; }
	[StructLayout(LayoutKind.Sequential)] struct GET_SCALE { public HEADER header; public int min; public int current; public int max; }
	[StructLayout(LayoutKind.Sequential)] struct SET_SCALE { public HEADER header; public int step; }
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern bool EnumDisplayDevices(string device, uint index, ref DISPLAY_DEVICE dd, uint flags);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern bool EnumDisplaySettings(string device, int mode, ref DEVMODE dm);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern int ChangeDisplaySettingsEx(string device, ref DEVMODE dm, IntPtr hwnd, int flags, IntPtr param);
	[DllImport("user32.dll")]
	static extern int GetDisplayConfigBufferSizes(uint flags, out uint paths, out uint modes);
	[DllImport("user32.dll")]
	static extern int QueryDisplayConfig(uint flags, ref uint paths, [Out] PATH[] p, ref uint modes, [Out] MODE[] m, IntPtr topology);
	[DllImport("user32.dll")]
	static extern int DisplayConfigGetDeviceInfo(ref GET_SCALE get);
	[DllImport("user32.dll")]
	static extern int DisplayConfigSetDeviceInfo(ref SET_SCALE set);
	[DllImport("user32.dll")]
	static extern IntPtr MonitorFromPoint(long point, uint flags);
	[DllImport("shcore.dll")]
	static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint x, out uint y);
	static List<DISPLAY_DEVICE> Adapters() {
		List<DISPLAY_DEVICE> all = new List<DISPLAY_DEVICE>();
		for (uint i = 0; ; i++) {
			DISPLAY_DEVICE d = new DISPLAY_DEVICE();
			d.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
			if (!EnumDisplayDevices(null, i, ref d, 0)) return all;
			all.Add(d);
		}
	}
	static bool Mode(string device, int index, out DEVMODE dm) {
		dm = new DEVMODE();
		dm.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
		return EnumDisplaySettings(device, index, ref dm);
	}
	public static CiSize Current(string device) {
		DEVMODE dm;
		return Mode(device, -1, out dm) ? new CiSize(dm) : null;
	}
	public static CiAdapter[] Devices() {
		List<CiAdapter> all = new List<CiAdapter>();
		foreach (DISPLAY_DEVICE d in Adapters())
			all.Add(new CiAdapter { name = d.DeviceName, description = d.DeviceString, flags = d.StateFlags, size = Current(d.DeviceName) });
		return all.ToArray();
	}
	// The virtual display's device name; null where there is none.
	public static string Virtual() {
		foreach (DISPLAY_DEVICE d in Adapters())
			if (d.DeviceString.IndexOf("Virtual Display", StringComparison.OrdinalIgnoreCase) >= 0) return d.DeviceName;
		return null;
	}
	public static CiSize[] Offered(string device) {
		List<CiSize> seen = new List<CiSize>();
		DEVMODE dm;
		for (int i = 0; Mode(device, i, out dm); i++) CiSize.Add(seen, dm);
		return seen.ToArray();
	}
	public static int Set(string device, int width, int height) {
		DEVMODE dm;
		if (!Mode(device, -1, out dm)) throw new InvalidOperationException("EnumDisplaySettings failed for " + device);
		dm.dmPelsWidth = width;
		dm.dmPelsHeight = height;
		// DM_PELSWIDTH | DM_PELSHEIGHT, CDS_UPDATEREGISTRY
		dm.dmFields = 0x80000 | 0x100000;
		return ChangeDisplaySettingsEx(device, ref dm, IntPtr.Zero, 0x1, IntPtr.Zero);
	}
	// QDC_ONLY_ACTIVE_PATHS
	static PATH[] Paths() {
		uint np, nm;
		int r = GetDisplayConfigBufferSizes(2, out np, out nm);
		if (r != 0) throw new InvalidOperationException("GetDisplayConfigBufferSizes returned " + r);
		PATH[] p = new PATH[np];
		MODE[] m = new MODE[nm];
		r = QueryDisplayConfig(2, ref np, p, ref nm, m, IntPtr.Zero);
		if (r != 0) throw new InvalidOperationException("QueryDisplayConfig returned " + r);
		Array.Resize(ref p, (int)np);
		return p;
	}
	public static int PathCount() { return Paths().Length; }
	static HEADER Header(int type, int size) {
		PATH[] p = Paths();
		if (p.Length != 1) throw new InvalidOperationException(p.Length + " active displays, not one");
		HEADER h = new HEADER();
		h.type = type;
		h.size = (uint)size;
		h.adapterId = p[0].sourceInfo.adapterId;
		h.id = p[0].sourceInfo.id;
		return h;
	}
	public static CiScale Scale() {
		GET_SCALE g = new GET_SCALE();
		g.header = Header(-3, Marshal.SizeOf(typeof(GET_SCALE)));
		int r = DisplayConfigGetDeviceInfo(ref g);
		if (r != 0) throw new InvalidOperationException("DisplayConfigGetDeviceInfo returned " + r);
		return new CiScale { min = g.min, current = g.current, max = g.max };
	}
	public static int SetScale(int step) {
		SET_SCALE s = new SET_SCALE();
		s.header = Header(-4, Marshal.SizeOf(typeof(SET_SCALE)));
		s.step = step;
		return DisplayConfigSetDeviceInfo(ref s);
	}
	// The monitor at 0,0 (MONITOR_DEFAULTTOPRIMARY), its effective DPI (MDT_EFFECTIVE_DPI).
	public static uint Dpi() {
		CiScreen.Aware();
		uint x, y;
		int r = GetDpiForMonitor(MonitorFromPoint(0, 1), 0, out x, out y);
		if (r != 0) throw new InvalidOperationException("GetDpiForMonitor returned " + r);
		return x;
	}
}
