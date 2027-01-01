# Ends programs (pids, a comma between); one that is gone already is no error.
param([string]$Pids)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Only on a runner GitHub hosts' }
foreach ($id in [int[]]($Pids -split ',')) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
