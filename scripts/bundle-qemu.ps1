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

# NSIS package layouts can vary. Locate the emulator instead of assuming it
# is always installed directly into the requested staging directory.
$qemu = Get-ChildItem -Path $installDir -Filter 'qemu-system-i386.exe' -File -Recurse | Select-Object -First 1
if (-not $qemu) {
  Write-Host "Staging directory contents:"
  Get-ChildItem -Path $installDir -Recurse | Select-Object -First 80 FullName | Format-Table -AutoSize | Out-String | Write-Host
  throw 'QEMU installer completed, but qemu-system-i386.exe was not found in its staging directory.'
}

if (Test-Path $target) { Remove-Item $target -Recurse -Force }
New-Item -ItemType Directory -Path $target -Force | Out-Null
Copy-Item $qemu.FullName -Destination (Join-Path $target 'qemu-system-i386.exe') -Force

# Include every runtime DLL shipped beside the emulator, plus any DLLs at the
# staging root. The installer normally places these beside the executable.
Get-ChildItem -Path $qemu.DirectoryName -Filter '*.dll' -File | Copy-Item -Destination $target -Force
Get-ChildItem -Path $installDir -Filter '*.dll' -File -Recurse |
  Where-Object { -not (Test-Path (Join-Path $target $_.Name)) } |
  Copy-Item -Destination $target -Force

$firmwareTarget = Join-Path $target 'share/qemu'
New-Item -ItemType Directory -Path $firmwareTarget -Force | Out-Null

# Preserve the complete upstream share tree if present.
$shareDir = Get-ChildItem -Path $installDir -Directory -Filter 'share' -Recurse | Select-Object -First 1
if ($shareDir) {
  Copy-Item (Join-Path $shareDir.FullName '*') -Destination (Join-Path $target 'share') -Recurse -Force
}

# Some installer builds place BIOS/firmware images outside share/qemu.
$firmwareFiles = Get-ChildItem -Path $installDir -File -Recurse |
  Where-Object { $_.Extension -in @('.bin', '.fd', '.rom') -or $_.Name -match '^(bios|vgabios|seabios)' }
foreach ($file in $firmwareFiles) {
  $destination = Join-Path $firmwareTarget $file.Name
  if (-not (Test-Path $destination)) { Copy-Item $file.FullName -Destination $destination -Force }
}

$bios = Get-ChildItem -Path (Join-Path $target 'share') -Filter 'bios-256k.bin' -File -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if ($bios) {
  Write-Host "Found BIOS firmware: $($bios.FullName)"
} else {
  # Missing optional firmware should be visible, but must not abort the whole
  # Windows build. QEMU itself is still bundled and can use installed firmware
  # or a user-supplied firmware path when available.
  Write-Warning 'QEMU BIOS firmware file bios-256k.bin was not found in this installer package. The build will continue; BIOS emulation may require firmware to be supplied separately.'
}

Get-ChildItem -Path $installDir -File | Where-Object { $_.Name -match '^(COPYING|COPYING\.LIB|LICENSE|NOTICE|README|VERSION)' } | Copy-Item -Destination $target -Force
@"
QEMU $version for Windows
Source: https://qemu.weilnetz.de/w64/2026/
Installer SHA-512 verified by the Flux release workflow.
See included upstream license files and https://www.qemu.org/ for project information.
"@ | Set-Content -Path (Join-Path $target 'NOTICE.txt') -Encoding UTF8

Write-Host 'Validating bundled QEMU executable...'
& (Join-Path $target 'qemu-system-i386.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'Bundled QEMU failed its version check.' }
Write-Host "QEMU $version bundled successfully."
