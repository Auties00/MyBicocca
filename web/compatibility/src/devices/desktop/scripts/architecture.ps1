# The machine's own architecture, as JSON: a process may run emulated (x64 on ARM64), and sees another in its environment.
$ErrorActionPreference = 'Stop'
ConvertTo-Json -InputObject (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment').PROCESSOR_ARCHITECTURE
