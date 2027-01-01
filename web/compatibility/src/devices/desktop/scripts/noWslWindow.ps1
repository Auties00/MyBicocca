# Keeps WSL's window from existing on the Windows 11 runners. Their `wsl.exe` is only the stub that offers to install
# it, and GitHub's own agent calls it every 30 s: each call opened a window over the browser (GitHub run 52021216215),
# and the installation it offers fails on the Arm runners (52027666313). Windows starts, in its place, a program of its
# own that has no window and ends at once. Nothing on a server, whose `wsl.exe` opens none, nor where WSL is installed.
# Says, as JSON, whether anything was changed.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Only on a runner GitHub hosts' }
Import-Module Microsoft.PowerShell.Utility, Microsoft.PowerShell.Management, CimCmdlets
if ((Get-CimInstance Win32_OperatingSystem).ProductType -ne 1) { return 'false' }
if (Test-Path "$env:ProgramFiles\WSL\wsl.exe") { return 'false' }
$nothing = "$env:windir\System32\systray.exe"
if (-not (Test-Path $nothing)) { throw "$nothing is not there" }
$options = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options\wsl.exe'
New-Item -Path $options -Force | Out-Null
Set-ItemProperty -Path $options -Name Debugger -Value $nothing
'true'
