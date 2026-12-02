# Builds the PDF Viewer MSIs into src-tauri\target\release\bundle\msi:
#   PDF-Viewer_<version>_x64_system.msi  all users, Program Files, asks for admin
#   PDF-Viewer_<version>_x64_user.msi    current user only, no admin prompt
# Both hold the same app. Tauri's WiX bundler only emits the per-machine one, so the
# per-user one is made by patching the main.wxs it generated and re-running candle + light.
# -Scope builds just one of them; -NoBump keeps the current version.
param(
  [ValidateSet('both', 'system', 'user')][string]$Scope = 'both',
  [switch]$NoBump
)
$ErrorActionPreference = 'Stop'
$frontend = Split-Path -Parent $PSScriptRoot
. (Join-Path (Split-Path -Parent $frontend) 'dev-env.ps1')
Push-Location $frontend
try {
  if (-not $NoBump) { & (Join-Path $PSScriptRoot 'bump-version.ps1') }
  $conf = [IO.File]::ReadAllText((Join-Path $frontend 'src-tauri\tauri.conf.json'))
  $version = [regex]::Match($conf, '(?m)^\s*"version"\s*:\s*"([\d.]+)"').Groups[1].Value

  $msiDir = Join-Path $frontend 'src-tauri\target\release\bundle\msi'
  if (Test-Path $msiDir) { Get-ChildItem $msiDir -Include '*.msi', '*.wixpdb' -Recurse | Remove-Item -Force }

  # wix/thumbnail-handler.wxs packs the Explorer thumbnail provider, a separate crate.
  Push-Location (Join-Path $frontend 'src-tauri\thumbnail-handler')
  try { cargo build --release; if ($LASTEXITCODE -ne 0) { throw 'thumbnail handler build failed' } } finally { Pop-Location }
  npx tauri build --bundles msi
  if ($LASTEXITCODE -ne 0) { throw 'tauri build failed' }

  $stock = (Get-ChildItem $msiDir -Filter '*.msi' | Select-Object -First 1).FullName
  $systemMsi = Join-Path $msiDir "PDF-Viewer_${version}_x64_system.msi"
  $userMsi = Join-Path $msiDir "PDF-Viewer_${version}_x64_user.msi"
  Move-Item $stock $systemMsi -Force
  Get-ChildItem $msiDir -Filter '*.wixpdb' | Remove-Item -Force
  Write-Host "System MSI: $systemMsi"

  if ($Scope -ne 'system') {
    $wixDir = Join-Path $frontend 'src-tauri\target\release\wix\x64'
    $wxs = Join-Path $wixDir 'main.wxs'
    $tools = Join-Path $env:LOCALAPPDATA 'tauri\WixTools314'

    $text = Get-Content $wxs -Raw
    $text = $text.Replace('InstallScope="perMachine"', 'InstallScope="perUser"')
    $pattern = '(?s)<Directory Id="\$\(var\.PlatformProgramFilesFolder\)" Name="PFiles">\s*<Directory Id="INSTALLDIR" Name="PDF Viewer"/>\s*</Directory>'
    $text = [regex]::Replace($text, $pattern, '<Directory Id="LocalAppDataFolder"><Directory Id="PerUserPrograms" Name="Programs"><Directory Id="INSTALLDIR" Name="PDF Viewer"/></Directory></Directory>')
    if ($text -notmatch 'PerUserPrograms') { throw 'directory patch did not apply' }

    # The stock "Launch" action starts the exe from inside the installer process, and the finish
    # dialog only fires it on a first install. Start it through Explorer instead, so it gets a clean
    # shell environment and the install folder as working directory, on upgrades as well.
    $launchOld = '<CustomAction Id="LaunchApplication" Impersonate="yes" FileKey="Path" ExeCommand="[LAUNCHAPPARGS]" Return="asyncNoWait" />'
    $launchNew = '<CustomAction Id="LaunchApplication" Directory="INSTALLDIR" ExeCommand="&quot;[WindowsFolder]explorer.exe&quot; &quot;[INSTALLDIR]PDF-Viewer.exe&quot;" Impersonate="yes" Return="asyncNoWait" />'
    $checkboxOld = 'WIXUI_EXITDIALOGOPTIONALCHECKBOX = 1 and NOT Installed'
    if (-not $text.Contains($launchOld) -or -not $text.Contains($checkboxOld)) { throw 'launch-app patch did not apply' }
    $text = $text.Replace($launchOld, $launchNew).Replace($checkboxOld, 'WIXUI_EXITDIALOGOPTIONALCHECKBOX = 1')
    Set-Content $wxs $text -Encoding UTF8

    $wixobj = Join-Path $wixDir 'main.wixobj'
    & "$tools\candle.exe" -nologo -arch x64 -ext WixUIExtension -ext WixUtilExtension -out $wixobj $wxs
    if ($LASTEXITCODE -ne 0) { throw 'candle failed' }
    & "$tools\light.exe" -nologo -sval -ext WixUIExtension -ext WixUtilExtension -loc (Join-Path $wixDir 'locale.wxl') -out $userMsi $wixobj (Join-Path $wixDir 'thumbnail-handler.wixobj')
    if ($LASTEXITCODE -ne 0) { throw 'light failed' }
    Get-ChildItem $msiDir -Filter '*.wixpdb' | Remove-Item -Force
    Write-Host "User MSI: $userMsi"
  }

  if ($Scope -eq 'user') { Remove-Item $systemMsi -Force }
} finally { Pop-Location }
