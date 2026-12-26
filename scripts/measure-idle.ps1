# 小番茄空闲占用测量：可见待机与 idle-settle 两种状态下的 CPU / 内存。
#
# 用法（先构建 debug 产物）：
#   npm run tauri build -- --debug --no-bundle
#   powershell -ExecutionPolicy Bypass -File scripts\measure-idle.ps1
#
# 证据写入 $env:LITTLE_TOMATO_MEASURE_DIR（默认 D:\Coding\Runtime\LittleTomato-measure）。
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

function Get-CpuPercent($process, $seconds, $label) {
  $startCpu = $process.TotalProcessorTime.TotalSeconds
  $startMem = $process.WorkingSet64
  $peakMem = $startMem
  $samples = 0
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 1
    $process.Refresh()
    if ($process.HasExited) { throw "进程在采样期间退出（$label）" }
    $peakMem = [Math]::Max($peakMem, $process.WorkingSet64)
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
Start-Sleep -Seconds $WarmupSeconds
if ($app.HasExited) { throw "应用在预热阶段退出" }
$app.Refresh()
$launchMs = [Math]::Round(((Get-Date) - $started).TotalMilliseconds)
$visible = Get-CpuPercent $app $SampleSeconds 'visible-idle'
$settleDelay = [Math]::Max(0, $SettleAfterSeconds - $WarmupSeconds - $SampleSeconds)
if ($settleDelay -gt 0) { Start-Sleep -Seconds $settleDelay }
$app.Refresh()
$settled = Get-CpuPercent $app $SampleSeconds 'idle-settled'
$result = [pscustomobject]@{
  measuredAt = (Get-Date).ToString('o')
  exe = $ExePath
  launchToReadyMs = $launchMs
  phases = @($visible, $settled)
  note = 'CPU 百分比按单核计（cpuSeconds / 采样秒数）；idle-settled 阶段桌宠循环动画已被 render plan 暂停。'
}
$result | ConvertTo-Json -Depth 4 | Set-Content -Path $reportPath -Encoding utf8
$result | ConvertTo-Json -Depth 4
Get-Process little-tomato -ErrorAction SilentlyContinue | Stop-Process -Force
Remove-Item Env:\LITTLE_TOMATO_RUNTIME_DIR -ErrorAction SilentlyContinue
"evidence: $reportPath"
