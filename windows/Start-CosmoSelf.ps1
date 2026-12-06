[CmdletBinding()]
param([string]$Vault, [switch]$ChooseVault, [switch]$AtLogin, [switch]$NoWindow, [ValidateSet("en","zh")][string]$DemoLanguage = "en")
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
if ($ChooseVault) {
    Add-Type -AssemblyName System.Windows.Forms
    $picker = New-Object System.Windows.Forms.FolderBrowserDialog
    $picker.Description = 'Choose your Markdown / Obsidian vault'
    if ($picker.ShowDialog() -ne 'OK') { return }
    $Vault = $picker.SelectedPath
    $picker.Dispose()
}
$python = Join-Path $root 'runtime\python.exe'
if (!(Test-Path -LiteralPath $python)) {
    $python = (Get-Command python -CommandType Application -ErrorAction Stop).Source
    & $python -c 'import sys; sys.exit(sys.version_info < (3,11))'
    if ($LASTEXITCODE -ne 0) { throw 'Install Python 3.11+ or use the Windows x64 release ZIP.' }
}
$script = Join-Path $root 'quickstart.py'
$port = if ($DemoLanguage -eq "zh") { 8771 } else { 8770 }
$arguments = "-X utf8 `"$script`" --demo --demo-language $DemoLanguage"
if ($Vault) {
    $Vault = (Get-Item -LiteralPath $Vault).FullName
    if (!(Test-Path -LiteralPath $Vault -PathType Container)) { throw 'Choose a directory.' }
    $port = 8769
    $arguments = "-X utf8 `"$script`" --vault `"$Vault`""
}
if ($AtLogin -and !$Vault) { throw '-AtLogin requires a personal vault.' }
$url = "http://127.0.0.1:$port"
function Read-Workspace {
    try { return Invoke-RestMethod -Uri "$url/api/setup" -TimeoutSec 2 } catch { return $null }
}
$info = Read-Workspace
if (!$info) {
    $logs = Join-Path $env:LOCALAPPDATA 'CosmoSelf\Logs'
    New-Item -ItemType Directory -Force -Path $logs | Out-Null
    $log = Join-Path $logs "server-$port-$PID"
    $service = Start-Process -FilePath $python -ArgumentList $arguments -WindowStyle Hidden -PassThru -RedirectStandardError "$log.err" -RedirectStandardOutput "$log.out"
    for ($i=0; $i -lt 60; $i++) {
        Start-Sleep -Milliseconds 250
        $info = Read-Workspace
        if ($info -or $service.HasExited) { break }
    }
    if (!$info) { throw "Could not start CosmoSelf. See $log.err" }
}
if ($info.product -ne 'CosmoSelf' -or ($Vault -and $info.vault -ne $Vault) -or (!$Vault -and (!$info.demo -or $info.demo_language -ne $DemoLanguage))) {
    throw "Port $port belongs to a different workspace. Close its service before opening this one."
}
if ($AtLogin) {
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'CosmoSelf.lnk'))
    $shortcut.TargetPath = (Get-Command powershell.exe).Source
    $shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`" -Vault `"$Vault`" -NoWindow"
    $shortcut.WorkingDirectory = $root
    $shortcut.Save()
}
if (!$NoWindow) {
    $edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if ($edge) { Start-Process -FilePath $edge -ArgumentList "--app=$url" }
    else { Start-Process $url }
}
Write-Output "CosmoSelf  $url"
