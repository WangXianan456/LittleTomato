# Little Tomato idle footprint measurement.
#
# Measures CPU and memory in two phases:
#   1. visible-idle  - the pet is visible and its idle breathing animation runs.
#   2. idle-settled  - after IDLE_SETTLE_MS the render plan pauses looping CSS animations.
#
# Usage (ASCII-only on purpose: Windows PowerShell reads BOM-less UTF-8 as ANSI):
#   npm run tauri build -- --debug --no-bundle
#   powershell -ExecutionPolicy Bypass -File scripts\measure-idle.ps1
#
# Evidence JSON is written to D:\Coding\Runtime\LittleTomato-measure-evidence.
param(
  [string]$ExePath = 'D:\Coding\Build\Cargo\debug\little-tomato.exe',
  [int]$WarmupSeconds = 12,
  [int]$SampleSeconds = 30,
  [int]$SettleAfterSeconds = 75
)

$ErrorActionPreference = 'Stop'
$runtimeDir = 'D:\Coding\Runtime\LittleTomato-measure'
$evidenceDir = 'D:\Coding\Runtime\LittleTomato-measure-evidence'
New-Item -ItemType Directory -Force -Path $evidenceDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$reportPath = Join-Path $evidenceDir "idle-$stamp.json"

function Measure-Phase($process, $seconds, $label) {
  $startCpu = $process.TotalProcessorTime.TotalSeconds
  $peakMem = $process.WorkingSet64
  $samples = 0
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 1
    $process.Refresh()
    if ($process.HasExited) { throw "process exited during $label" }
    if ($process.WorkingSet64 -gt $peakMem) { $peakMem = $process.WorkingSet64 }
    $samples++
  }
  $elapsed = [Math]::Max(1, $samples)
  $cpuSeconds = $process.TotalProcessorTime.TotalSeconds - $startCpu
  return [pscustomobject]@{
    label = $label
    seconds = $elapsed
    cpuSeconds = [Math]::Round($cpuSeconds, 3)
    cpuPercentOfOneCore = [Math]::Round(($cpuSeconds / $elapsed) * 100, 2)
    workingSetMB = [Math]::Round($process.WorkingSet64 / 1MB, 1)
    peakWorkingSetMB = [Math]::Round($peakMem / 1MB, 1)
  }
}

Get-Process little-tomato -ErrorAction SilentlyContinue | Stop-Process -Force
if (Test-Path $runtimeDir) { Remove-Item -Recurse -Force $runtimeDir }
New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null
$env:LITTLE_TOMATO_RUNTIME_DIR = $runtimeDir
$started = Get-Date
$app = Start-Process -FilePath $ExePath -ArgumentList '--runtime-dir', $runtimeDir -PassThru
$launchDeadline = (Get-Date).AddSeconds(30)
while ((Get-Date) -lt $launchDeadline) {
  Start-Sleep -Milliseconds 200
  $app.Refresh()
  if ($app.HasExited) { throw 'app exited before showing a window' }
  if ($app.MainWindowHandle -ne 0) { break }
}
$launchToWindowMs = [Math]::Round(((Get-Date) - $started).TotalMilliseconds)
Start-Sleep -Seconds $WarmupSeconds
if ($app.HasExited) { throw 'app exited during warmup' }
$app.Refresh()
$visible = Measure-Phase $app $SampleSeconds 'visible-idle'
$settleDelay = [Math]::Max(0, $SettleAfterSeconds - $WarmupSeconds - $SampleSeconds)
if ($settleDelay -gt 0) { Start-Sleep -Seconds $settleDelay }
$app.Refresh()
$settled = Measure-Phase $app $SampleSeconds 'idle-settled'
$result = [pscustomobject]@{
  measuredAt = (Get-Date).ToString('o')
  exe = $ExePath
  launchToWindowMs = $launchToWindowMs
  phases = @($visible, $settled)
  note = 'CPU percentage is per single core (cpuSeconds / sampled seconds). The idle-settled phase begins after the render plan pauses looping CSS animations.'
}
$result | ConvertTo-Json -Depth 4 | Set-Content -Path $reportPath -Encoding utf8
$result | ConvertTo-Json -Depth 4
Get-Process little-tomato -ErrorAction SilentlyContinue | Stop-Process -Force
Remove-Item Env:\LITTLE_TOMATO_RUNTIME_DIR -ErrorAction SilentlyContinue
"evidence: $reportPath"
