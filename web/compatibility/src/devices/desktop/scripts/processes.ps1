# Every process running, as JSON: its pid, its parent's, when it began (ms since 1970, 0 where Windows does not say) and
# its command line, or its name where Windows does not give that. The output is UTF-8: PowerShell writes in the console's
# code page unless told otherwise, and a profile folder with an accent in its path would not be found in what it says.
$ErrorActionPreference = 'Stop'
Import-Module Microsoft.PowerShell.Utility, CimCmdlets
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$all = Get-CimInstance Win32_Process | ForEach-Object {
	@{
		pid = $_.ProcessId
		ppid = $_.ParentProcessId
		started = if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { 0 }
		command = if ($_.CommandLine) { $_.CommandLine } else { $_.Name }
	}
}
ConvertTo-Json -Compress -InputObject @($all)
