param(
    [string]$Executable = 'D:\Coding\Build\Cargo\debug\little-tomato.exe'
)
$ErrorActionPreference = 'Stop'
Get-Process little-tomato -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2
. "$PSScriptRoot/dev-env.ps1"
$normalRuntime = $env:LITTLE_TOMATO_RUNTIME_DIR
$env:LITTLE_TOMATO_RUNTIME_DIR = Join-Path 'D:\Coding\Runtime' ('LittleTomato-stats-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $env:LITTLE_TOMATO_RUNTIME_DIR | Out-Null
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class TomatoStatsProbe {
  public delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  public static IntPtr Find(uint pid, string title) {
    IntPtr found=IntPtr.Zero;
    EnumWindows((h,p)=>{ uint owner; GetWindowThreadProcessId(h,out owner); if(owner==pid){ var sb=new StringBuilder(256); GetWindowText(h,sb,256); if(sb.ToString()==title){ found=h; return false; } } return true; }, IntPtr.Zero);
    return found;
  }
}
'@
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
function Find-Element($root, $name, $typeName) {
  $all=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
  foreach($e in $all){ if($e.Current.Name -eq $name -and $e.Current.ControlType.ProgrammaticName -eq "ControlType.$typeName"){ return $e } }
  return $null
}
function Wait-Element($root, $name, $typeName, [int]$seconds = 10) {
  $deadline=[DateTime]::UtcNow.AddSeconds($seconds)
  while([DateTime]::UtcNow -lt $deadline){ $e=Find-Element $root $name $typeName; if($e){ return $e }; Start-Sleep -Milliseconds 200 }
  return $null
}
function Invoke-Button($root, $name) {
  $button=Wait-Element $root $name 'Button'
  if(-not $button){ throw "Missing button: $name" }
  $pattern=$null
  if(-not $button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){ throw "Button not invokable: $name" }
  $pattern.Invoke(); Start-Sleep -Milliseconds 800
}
$passed=0
function Assert-True($value, $description) {
  if(-not $value){ throw "FAILED: $description" }
  $script:passed++
  Write-Output "PASS: $description"
}
$pet=$null
try {
  $pet=Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru
  Start-Sleep -Seconds 6
  $env:LT_NOW = [string][DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  @'
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
const db=new DatabaseSync(path.join(process.env.LITTLE_TOMATO_RUNTIME_DIR,'data/little-tomato.sqlite3'));
db.exec('PRAGMA busy_timeout=5000');
const now=Number(process.env.LT_NOW);
const insert=db.prepare("INSERT INTO timer_history(phase,planned_seconds,elapsed_seconds,completed,ended_at) VALUES(?,?,?,1,?)");
insert.run('focus',1500,1500,now-30);
insert.run('short_break',300,300,now-20);
insert.run('focus',600,600,now-86400-30);
db.close();
'@ | node --input-type=module
  if($LASTEXITCODE -ne 0){ throw 'Could not seed statistics records' }

  $h=[TomatoStatsProbe]::Find([uint32]$pet.Id, '小番茄 · 设置')
  if($h -eq [IntPtr]::Zero){ throw 'Settings window not found' }
  [TomatoStatsProbe]::ShowWindow($h,5) | Out-Null
  Start-Sleep -Seconds 2
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  Invoke-Button $root '统计'
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  Start-Sleep -Milliseconds 800
  Assert-True ($null -ne (Wait-Element $root '专注足迹' 'Text')) 'Statistics tab shows the focus footprint heading'
  Assert-True ($null -ne (Find-Element $root '今天专注' 'Text')) 'Statistics shows today focus card'
  Assert-True ($null -ne (Find-Element $root '本周专注' 'Text')) 'Statistics shows week focus card'
  Assert-True ($null -ne (Find-Element $root '本周休息' 'Text')) 'Statistics shows week break card'
  Assert-True ($null -ne (Wait-Element $root '25 分钟' 'Text')) 'Today focus is 25 minutes from the seeded records'
  Assert-True ($null -ne (Find-Element $root '35 分钟' 'Text')) 'Week focus is 35 minutes across today and yesterday'
  Assert-True ($null -ne (Find-Element $root '5 分钟' 'Text')) 'Week break is 5 minutes'
  Assert-True ($null -ne (Find-Element $root '最近 7 天' 'Text')) 'Statistics shows the seven-day chart heading'
  Assert-True ($null -ne (Find-Element $root '完成 2 轮' 'Text')) 'Week focus count is two completed rounds'
  Assert-True ($null -ne (Find-Element $root '短休息 1 次 · 长休息 0 次' 'Text')) 'Week break counts are shown'
  Write-Output "EVIDENCE=$env:LITTLE_TOMATO_RUNTIME_DIR"
  Write-Output "Statistics assertions passed: $script:passed"
} finally {
  if($null -ne $pet -and -not $pet.HasExited){ Stop-Process -Id $pet.Id -Force }
  $env:LITTLE_TOMATO_RUNTIME_DIR = $normalRuntime
  $env:LT_NOW = $null
}
