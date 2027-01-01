# Unpacks a zip into a folder. Expand-Archive rather than `tar`: Git Bash's GNU tar comes first on the runner's PATH and
# reads no zip.
param([string]$Archive, [string]$Folder)
$ErrorActionPreference = 'Stop'
Import-Module Microsoft.PowerShell.Utility, Microsoft.PowerShell.Management, Microsoft.PowerShell.Archive
$ProgressPreference = 'SilentlyContinue'
Expand-Archive -LiteralPath $Archive -DestinationPath $Folder -Force
