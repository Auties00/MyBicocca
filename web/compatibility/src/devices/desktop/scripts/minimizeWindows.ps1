# Minimizes the windows of these programs (pids, a comma between).
param([string]$Pids)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Only on a runner GitHub hosts' }
Import-Module Microsoft.PowerShell.Utility
Add-Type -Path "$PSScriptRoot\windows.cs"
[CiWindows]::Minimize([int[]]($Pids -split ','))
