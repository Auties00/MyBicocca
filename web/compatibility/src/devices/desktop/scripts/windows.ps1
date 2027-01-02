# The windows a person sees on a place of the screen, as JSON, by how much of it they take: Windows is asked at a grid of
# points (Points along each side), since its list of windows (EnumWindows) leaves out its own full-screen pages and
# questions, the very ones that lay over the browser (GitHub run 52013769575).
param([int]$Left, [int]$Top, [int]$Width, [int]$Height, [int]$Points)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Only on a runner GitHub hosts' }
Import-Module Microsoft.PowerShell.Utility
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -Path "$PSScriptRoot\windows.cs"
ConvertTo-Json -Compress -InputObject @([CiWindows]::At($Left, $Top, $Width, $Height, $Points))
