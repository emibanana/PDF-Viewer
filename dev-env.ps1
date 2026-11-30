# Dev/build environment for the Windows desktop app. Dot-source it:  . .\dev-env.ps1
# Affects only the current PowerShell process (no registry or persistent PATH changes).
# Uses system-wide Visual Studio Build Tools when present, otherwise the per-user
# portable MSVC in %USERPROFILE%\tools\msvc (no admin needed). Works on both setups.
$ErrorActionPreference = 'Stop'

function Import-BatEnv([string]$bat) {
  cmd /c "`"$bat`" >nul && set" | ForEach-Object {
    if ($_ -match '^([^=]+)=(.*)$') { Set-Item "env:$($Matches[1])" $Matches[2] }
  }
}

$vsw = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$vs = $null
if (Test-Path $vsw) {
  $vs = & $vsw -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
}
if ($vs) {
  Import-BatEnv (Join-Path $vs 'VC\Auxiliary\Build\vcvars64.bat')
  Write-Host "MSVC: system install ($vs)"
} else {
  $root = Join-Path $env:USERPROFILE 'tools\msvc'
  $setup = Join-Path $root 'setup_x64.bat'
  if (-not (Test-Path $setup)) {
    Write-Host "No MSVC found; installing a per-user copy to $root (one-off download from Microsoft, about 1 GB)..."
    $installer = Join-Path $PSScriptRoot 'scripts\windows\install-msvc.py'
    $python = (Get-Command python, py -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if (-not $python) { throw "Python is needed once to install MSVC: https://www.python.org/downloads/ (or install Visual Studio Build Tools as admin)" }
    & $python -I $installer $root
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $setup)) { throw "MSVC install failed; see output above" }
  }
  Import-BatEnv $setup
  Write-Host "MSVC: portable ($root)"
}

if (-not $env:VCINSTALLDIR -and $env:VCToolsInstallDir) {
  # cc-rs only trusts the cl.exe on PATH when VCINSTALLDIR is set; older portable setups omit it.
  $env:VCINSTALLDIR = (Split-Path (Split-Path (Split-Path $env:VCToolsInstallDir.TrimEnd('\')))) + '\'
}

$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if ($env:Path -notlike "*$cargoBin*") { $env:Path = "$cargoBin;$env:Path" }

$link = (Get-Command link.exe -ErrorAction SilentlyContinue).Source
if ($link -match '\\Git\\') { Write-Warning "GNU link ($link) shadows the MSVC linker. Use PowerShell, not Git Bash." }
foreach ($t in 'node', 'cargo', 'link') {
  if (-not (Get-Command $t -ErrorAction SilentlyContinue)) { Write-Warning "$t not found on PATH" }
}
