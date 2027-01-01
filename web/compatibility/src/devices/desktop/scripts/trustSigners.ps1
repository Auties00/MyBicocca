# Trusts the certificates a driver's catalogue is signed with as publishers, so that Windows installs the driver without
# asking. Says their subjects, as JSON. `Folder` takes the certificates on their way in.
param([string]$Catalogue, [string]$Folder)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$certs = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2Collection
$certs.Import([IO.File]::ReadAllBytes($Catalogue))
foreach ($c in $certs) {
	$f = Join-Path $Folder "$($c.Thumbprint).cer"
	[IO.File]::WriteAllBytes($f, $c.Export('Cert'))
	Import-Certificate -FilePath $f -CertStoreLocation Cert:\LocalMachine\TrustedPublisher | Out-Null
}
ConvertTo-Json -Compress -InputObject @($certs | ForEach-Object { $_.Subject })
