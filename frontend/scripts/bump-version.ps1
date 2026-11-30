# Increments the patch number of the app version and prints the new version.
# Installers only upgrade in place when the version rises, so every packaged build calls this first.
# tauri.conf.json is the source of truth; Cargo.toml and package.json are kept equal to it.
$ErrorActionPreference = 'Stop'
$frontend = Split-Path -Parent $PSScriptRoot
$conf = Join-Path $frontend 'src-tauri\tauri.conf.json'
$cargo = Join-Path $frontend 'src-tauri\Cargo.toml'
$pkg = Join-Path $frontend 'package.json'

$confText = [IO.File]::ReadAllText($conf)
$m = [regex]::Match($confText, '(?m)^(\s*"version"\s*:\s*")(\d+)\.(\d+)\.(\d+)(")')
if (-not $m.Success) { throw 'version not found in tauri.conf.json' }
$new = "$($m.Groups[2].Value).$($m.Groups[3].Value).$([int]$m.Groups[4].Value + 1)"

function Set-Version($path, $pattern, $replacement) {
  $text = [IO.File]::ReadAllText($path)
  $re = [regex]::new($pattern, 'Multiline')
  if (-not $re.IsMatch($text)) { throw "version not found in $path" }
  [IO.File]::WriteAllText($path, $re.Replace($text, $replacement, 1))
}

Set-Version $conf '^(\s*"version"\s*:\s*")[\d.]+(")' "`${1}$new`${2}"
Set-Version $cargo '^(version\s*=\s*")[\d.]+(")' "`${1}$new`${2}"
Set-Version $pkg '^(\s*"version"\s*:\s*")[\d.]+(")' "`${1}$new`${2}"
Write-Host "Version bumped to $new"
