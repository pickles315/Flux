$ErrorActionPreference = 'Stop'
$version = '11.1.0'
$url = 'https://qemu.weilnetz.de/w64/2026/qemu-w64-setup-20260811.exe'
$expectedSha512 = '5bcf9eed634e8575a37b74f445af41a2fe4106da512d0c30c368301d4c105037fdfab40a5287367a28a957624cddebbc8c07e16c88ab6634f554cdf3d16bf543'
$installer = Join-Path $env:RUNNER_TEMP "qemu-$version-setup.exe"
$installDir = Join-Path $env:RUNNER_TEMP "qemu-$version-installed"
$target = Join-Path $env:GITHUB_WORKSPACE 'toolchain/qemu'

Write-Host "Downloading QEMU $version..."
Invoke-WebRequest -Uri $url -OutFile $installer
$actualSha512 = (Get-FileHash -Path $installer -Algorithm SHA512).Hash.ToLowerInvariant()
if ($actualSha512 -ne $expectedSha512) { throw "QEMU SHA-512 verification failed: $actualSha512" }

Write-Host 'Installing QEMU into a temporary staging directory...'
if (Test-Path $installDir) { Remove-Item $installDir -Recurse -Force }
$process = Start-Process -FilePath $installer -ArgumentList @('/S', "/D=$installDir") -Wait -PassThru
if ($process.ExitCode -ne 0) { throw "QEMU staging installer exited with code $($process.ExitCode)." }

$qemuExe = Join-Path $installDir 'qemu-system-i386.exe'
$firmware = Join-Path $installDir 'share/qemu'
if (-not (Test-Path $qemuExe)) { throw "QEMU executable not found: $qemuExe" }
if (-not (Test-Path (Join-Path $firmware 'bios-256k.bin'))) { throw 'QEMU BIOS firmware was not found.' }

if (Test-Path $target) { Remove-Item $target -Recurse -Force }
New-Item -ItemType Directory -Path $target -Force | Out-Null
Copy-Item $qemuExe -Destination $target -Force
Get-ChildItem -Path $installDir -Filter '*.dll' -File | Copy-Item -Destination $target -Force
New-Item -ItemType Directory -Path (Join-Path $target 'share') -Force | Out-Null
Copy-Item $firmware -Destination (Join-Path $target 'share/qemu') -Recurse -Force
Get-ChildItem -Path $installDir -File | Where-Object { $_.Name -match '^(COPYING|LICENSE|NOTICE)' } | Copy-Item -Destination $target -Force
@"
QEMU $version for Windows
Source: https://qemu.weilnetz.de/w64/2026/
Installer SHA-512 verified by the Flux release workflow.
See included upstream license files and https://www.qemu.org/ for project information.
"@ | Set-Content -Path (Join-Path $target 'NOTICE.txt') -Encoding UTF8

& (Join-Path $target 'qemu-system-i386.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'Bundled QEMU failed its version check.' }
Write-Host "QEMU $version bundled successfully."
