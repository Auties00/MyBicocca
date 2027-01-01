# The modes the primary display offers, its resolution and what the taskbar leaves of it, as JSON. Given a size, it first
# sets the offered mode of that size, keeping the colour depth and refresh rate where it can, and says
# ChangeDisplaySettingsEx's result (`set`). user32 through P/Invoke, which client Windows has too (Set-DisplayResolution
# is Windows Server's alone, and windows-11-arm is a client system).
param([int]$Width, [int]$Height)
$ErrorActionPreference = 'Stop'
Import-Module Microsoft.PowerShell.Utility
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -Path "$PSScriptRoot\displays.cs"
$said = @{ offered = [CiDisplay]::Offered() }
if ($Width) { $said.set = [CiDisplay]::Set($Width, $Height) }
$said.current = [CiDisplay]::Current()
$said.work = [CiScreen]::Work()
ConvertTo-Json -Compress -Depth 3 -InputObject $said
