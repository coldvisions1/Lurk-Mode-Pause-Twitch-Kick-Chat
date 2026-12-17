#Requires -Version 5.1
<#
  Packages the Lurk Mode extension into dist/lurk-mode-v<version>.zip.

  The archive contains only the runtime files listed below, with manifest.json
  at its root and forward-slash entry names, so the unpacked folder can be
  loaded directly via chrome://extensions -> Load unpacked.
#>
[CmdletBinding()]
param(
  [string]$OutputDir = ''
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression

$root = $PSScriptRoot
if (-not $root) {
  $root = Split-Path -Parent $MyInvocation.MyCommand.Path
}
if (-not $OutputDir) {
  $OutputDir = Join-Path $root 'dist'
}
$manifestPath = Join-Path $root 'manifest.json'
if (-not (Test-Path -LiteralPath $manifestPath)) {
  throw "manifest.json not found in $root"
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$version = [string]$manifest.version
if (-not $version) {
  throw 'manifest.json does not define a version'
}

# Files shipped in the extension package (everything else in the repository is
# documentation, tooling or build output).
$files = New-Object System.Collections.Generic.List[string]
foreach ($name in @(
  'manifest.json',
  'i18n.js',
  'background.js',
  'content.js',
  'inject.js',
  'kick-content.js',
  'kick-inject.js',
  'popup.html',
  'popup.css',
  'popup.js'
)) {
  $files.Add($name)
}
$iconsDir = Join-Path $root 'icons'
if (-not (Test-Path -LiteralPath $iconsDir)) {
  throw 'icons/ directory is missing'
}
Get-ChildItem -LiteralPath $iconsDir -File | Sort-Object Name | ForEach-Object {
  $files.Add('icons/' + $_.Name)
}

# Every file referenced by the manifest must be part of the package.
$required = New-Object System.Collections.Generic.List[string]
$required.Add([string]$manifest.background.service_worker)
$required.Add([string]$manifest.action.default_popup)
foreach ($prop in $manifest.icons.PSObject.Properties) { $required.Add([string]$prop.Value) }
foreach ($prop in $manifest.action.default_icon.PSObject.Properties) { $required.Add([string]$prop.Value) }
foreach ($cs in $manifest.content_scripts) {
  foreach ($script in $cs.js) { $required.Add([string]$script) }
}
foreach ($war in $manifest.web_accessible_resources) {
  foreach ($res in $war.resources) { $required.Add([string]$res) }
}
foreach ($rel in ($required | Sort-Object -Unique)) {
  if (-not $files.Contains($rel)) {
    throw "manifest.json references '$rel', but it is not in the package file list"
  }
}

$missing = @($files | Where-Object { -not (Test-Path -LiteralPath (Join-Path $root ($_ -replace '/', '\'))) })
if ($missing.Count -gt 0) {
  throw ('Missing package files: ' + ($missing -join ', '))
}

if (-not (Test-Path -LiteralPath $OutputDir)) {
  New-Item -ItemType Directory -Path $OutputDir | Out-Null
}
$zipName = 'lurk-mode-v' + $version + '.zip'
$zipPath = Join-Path $OutputDir $zipName
if (Test-Path -LiteralPath $zipPath) {
  Remove-Item -LiteralPath $zipPath -Force
}

$stream = [IO.File]::Open($zipPath, [IO.FileMode]::CreateNew)
try {
  $archive = New-Object System.IO.Compression.ZipArchive($stream, [System.IO.Compression.ZipArchiveMode]::Create, $false)
  try {
    foreach ($rel in $files) {
      $src = Join-Path $root ($rel -replace '/', '\')
      $entry = $archive.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Optimal)
      $entry.LastWriteTime = (Get-Item -LiteralPath $src).LastWriteTime
      $input = [IO.File]::OpenRead($src)
      try {
        $output = $entry.Open()
        try {
          $input.CopyTo($output)
        } finally {
          $output.Dispose()
        }
      } finally {
        $input.Dispose()
      }
    }
  } finally {
    $archive.Dispose()
  }
} finally {
  $stream.Dispose()
}

$size = (Get-Item -LiteralPath $zipPath).Length
$hash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash
Write-Host ("Built {0} ({1} bytes, {2} files)" -f $zipPath, $size, $files.Count)
Write-Host ("SHA256 {0}" -f $hash)
