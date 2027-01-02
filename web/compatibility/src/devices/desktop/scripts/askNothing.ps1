# Keeps Windows from asking for its privacy settings (the policy DisablePrivacyExperience) and its firewall from asking
# about programs that listen (NotifyOnListen: they stay blocked from outside, unasked). Refuses anywhere but on a hosted
# runner by itself, whoever starts it: these are a person's own settings.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Only on a runner GitHub hosts' }
Import-Module Microsoft.PowerShell.Management, NetSecurity
$oobe = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\OOBE'
if (-not (Test-Path $oobe)) { New-Item -Path $oobe -Force | Out-Null }
Set-ItemProperty -Path $oobe -Name DisablePrivacyExperience -Value 1 -Type DWord
Set-NetFirewallProfile -All -NotifyOnListen False
