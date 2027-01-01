# The displays as provisioning a virtual display needs them, as JSON: every adapter, the virtual one's name (`virtual`),
# the active display paths, the virtual one's modes and resolution, and, with a single active path, its scaling (steps
# from the recommended), the primary monitor's DPI as a per-monitor aware thread reads it and the work area. Given a
# size, it first sets it on the virtual display (`set`, ChangeDisplaySettingsEx's result); given a step, the scaling of
# the one active display (`scaled`, DisplayConfigSetDeviceInfo's). The calls are the ones hosted windows-2025 and
# windows-11-arm runners took in an experiment: the mode by device name with CDS_UPDATEREGISTRY alone, the scaling
# through the undocumented DPI types -3 and -4, which take effect at once, without signing out.
param([int]$Width, [int]$Height, [int]$Step)
$ErrorActionPreference = 'Stop'
Import-Module Microsoft.PowerShell.Utility
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -Path "$PSScriptRoot\displays.cs"
$virtual = [CiVirtual]::Virtual()
$said = @{ adapters = [CiVirtual]::Devices(); virtual = $virtual }
if ($Width -or $PSBoundParameters.ContainsKey('Step')) {
	if (-not $virtual) { throw 'No virtual display' }
	if ($Width) { $said.set = [CiVirtual]::Set($virtual, $Width, $Height) } else { $said.scaled = [CiVirtual]::SetScale($Step) }
}
$said.paths = [CiVirtual]::PathCount()
if ($virtual) {
	$said.offered = [CiVirtual]::Offered($virtual)
	$said.current = [CiVirtual]::Current($virtual)
}
if ($said.paths -eq 1) { $said.scale = [CiVirtual]::Scale() }
$said.dpi = [CiVirtual]::Dpi()
$said.work = [CiScreen]::Work()
ConvertTo-Json -Compress -Depth 3 -InputObject $said
