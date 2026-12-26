# Little Tomato idle soak: sample CPU and memory once a minute for N minutes.
#
# Usage (ASCII-only; Windows PowerShell reads BOM-less UTF-8 as ANSI):
#   powershell -ExecutionPolicy Bypass -File scripts\soak-idle.ps1 -Minutes 45
#
# Evidence JSON is written to D:\Coding\Runtime\LittleTomato-measure-evidence.
param(
  [string]$ExePath = 'D:\Coding\Build\Cargo\debug\little-tomato.exe',
  [int]$Minutes = 45,
  [string]$RuntimeDir = 'D:\Coding\Runtime\LittleTomato-soak'
)

$ErrorActionPreference = 'Stop'
$evidenceDir = 'D:\Coding\Runtime\LittleTomato-measure-evidence'
New-Item -ItemType Directory -Force -Path $evidenceDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$reportPath = Join-Path $evidenceDir "soak-$stamp.json"

Get-Process little-tomato -ErrorAction SilentlyContinue | Stop-Process -Force
if (Test-Path $RuntimeDir) { Remove-Item -Recurse -Force $RuntimeDir }
New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null
$env:LITTLE_TOMATO_RUNTIME_DIR = $RuntimeDir
$app = Start-Process -FilePath $ExePath -ArgumentList '--runtime-dir', $RuntimeDir -PassThru
$samples = @()
$started = Get-Date
$lastCpu = 0.0
$sampleIndex = 0
while (((Get-Date) - $started).TotalMinutes -lt $Minutes) {
  Start-Sleep -Seconds 60
  if ($app.HasExited) { throw 'app exited during soak' }
  $app.Refresh()
  $cpu = $app.TotalProcessorTime.TotalSeconds
  $samples += [pscustomobject]@{
    minute = [Math]::Round(((Get-Date) - $started).TotalMinutes, 1)
    cpuPercent = [Math]::Round(($cpu - $lastCpu) / 60 * 100, 2)
    workingSetMB = [Math]::Round($app.WorkingSet64 / 1MB, 1)
    peakWorkingSetMB = [Math]::Round($app.PeakWorkingSet64 / 1MB, 1)
    handles = $app.HandleCount
  }
  $lastCpu = $cpu
  $sampleIndex++
}
$first = $samples | Select-Object -First 1
$last = $samples | Select-Object -Last 1
$mid = $samples | Sort-Object workingSetMB | Select-Object -Skip ([Math]::Floor($samples.Count / 2)) -First 1
$result = [pscustomobject]@{
  measuredAt = (Get-Date).ToString('o')
  exe = $ExePath
  minutes = $Minutes
  samples = $samples.Count
  firstWorkingSetMB = $first.workingSetMB
  medianWorkingSetMB = $mid.workingSetMB
  lastWorkingSetMB = $last.workingSetMB
  growthMB = [Math]::Round($last.workingSetMB - $first.workingSetMB, 1)
  peakWorkingSetMB = $last.peakWorkingSetMB
  averageCpuPercent = [Math]::Round(($samples | Measure-Object cpuPercent -Average).Average, 2)
  maxCpuPercent = ($samples | Measure-Object cpuPercent -Maximum).Maximum
  detail = $samples
  note = 'CPU percentage is per single core over each one-minute window.'
}
$result | ConvertTo-Json -Depth 4 | Set-Content -Path $reportPath -Encoding utf8
$result | ConvertTo-Json -Depth 2
Get-Process little-tomato -ErrorAction SilentlyContinue | Stop-Process -Force
Remove-Item Env:\LITTLE_TOMATO_RUNTIME_DIR -ErrorAction SilentlyContinue
"evidence: $reportPath"
