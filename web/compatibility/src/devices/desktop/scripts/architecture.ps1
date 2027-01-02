# The machine's own architecture, as JSON: a process may run emulated (x64 on ARM64), and sees another in its environment.
$ErrorActionPreference = 'Stop'
Import-Module Microsoft.PowerShell.Utility, Microsoft.PowerShell.Management
ConvertTo-Json -InputObject (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment').PROCESSOR_ARCHITECTURE
