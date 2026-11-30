# Builds both production MSIs (all users and current user) from the current tree, then launches
# one installer. Run via "Build and Install.cmd" at the repo root (double-click).
# -Install picks the one to launch: user (default, no admin prompt), system, or none.
param(
  [ValidateSet('user', 'system', 'none')][string]$Install = 'user'
)
$ErrorActionPreference = 'Stop'
$frontend = Split-Path -Parent $PSScriptRoot
$msiDir = Join-Path $frontend 'src-tauri\target\release\bundle\msi'

try {
  & (Join-Path $PSScriptRoot 'build-msi.ps1') -Scope both

  if ($Install -ne 'none') {
    $msi = Get-ChildItem $msiDir -Filter "*_x64_$Install.msi" | Select-Object -First 1
    if (-not $msi) { throw "No $Install MSI found in $msiDir" }

    # An open viewer holds its exe locked, which makes the installer ask for a restart.
    Get-Process -Name 'PDF-Viewer' -ErrorAction SilentlyContinue | Stop-Process -Force

    Write-Host "Launching installer: $($msi.FullName)"
    Start-Process -FilePath $msi.FullName -Wait
  }
  Write-Host 'Done.'
} catch {
  Write-Host "FAILED: $($_.Exception.Message)" -ForegroundColor Red
  Read-Host 'Press Enter to close'
  exit 1
}
