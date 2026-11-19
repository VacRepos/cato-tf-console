# Downloads Terraform into .\bin and verifies it against HashiCorp's published SHA256 checksums.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$v = if ($env:TF_VERSION) { $env:TF_VERSION } else { '1.6.6' }
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$bin = Join-Path $root 'bin'
New-Item -ItemType Directory -Force -Path $bin | Out-Null
$exe = Join-Path $bin 'terraform.exe'
if (Test-Path $exe) { Write-Host "Terraform is already in $bin"; & $exe version; exit 0 }
$name = "terraform_${v}_windows_amd64.zip"
$base = "https://releases.hashicorp.com/terraform/$v"
$zip = Join-Path $env:TEMP $name
$sums = Join-Path $env:TEMP "terraform_${v}_SHA256SUMS"
Write-Host "Downloading Terraform $v ..."
Invoke-WebRequest -Uri "$base/$name" -OutFile $zip -UseBasicParsing
Invoke-WebRequest -Uri "$base/terraform_${v}_SHA256SUMS" -OutFile $sums -UseBasicParsing
$expected = ((Get-Content $sums | Where-Object { $_ -match [regex]::Escape($name) }) -split '\s+')[0]
$actual = (Get-FileHash -Algorithm SHA256 $zip).Hash.ToLower()
if (-not $expected -or $expected.ToLower() -ne $actual) { Remove-Item $zip -Force; throw "Checksum mismatch for $name. Not installing." }
Write-Host "Checksum OK"
Expand-Archive -Path $zip -DestinationPath $bin -Force
Remove-Item $zip, $sums -Force
& $exe version
Write-Host "Done. Terraform is in $bin"
