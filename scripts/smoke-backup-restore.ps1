param(
    [string]$Executable = 'D:\Coding\Build\Cargo\debug\little-tomato.exe'
)
$ErrorActionPreference='Stop'
. "$PSScriptRoot/dev-env.ps1"
Get-Process little-tomato -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2
$runtime='D:\Coding\Runtime\LittleTomato-restore-ui-' + [guid]::NewGuid().ToString('N')
New-Item -ItemType Directory -Path $runtime | Out-Null
$env:LITTLE_TOMATO_RUNTIME_DIR=$runtime
$env:LITTLE_TOMATO_OPEN_SETTINGS_FOR_TEST='1'
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class WinProbe2 {
  public delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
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
  foreach($e in $all){
    if($e.Current.Name -eq $name -and $e.Current.ControlType.ProgrammaticName -eq "ControlType.$typeName"){ return $e }
  }
  return $null
}
function Wait-Element($root, $name, $typeName, [int]$seconds = 10) {
  $deadline=[DateTime]::UtcNow.AddSeconds($seconds)
  while([DateTime]::UtcNow -lt $deadline){
    $e=Find-Element $root $name $typeName
    if($e){ return $e }
    Start-Sleep -Milliseconds 200
  }
  return $null
}
function Invoke-Button($root, $name) {
  $button=Wait-Element $root $name 'Button'
  if(-not $button){ throw "Missing button: $name" }
  $pattern=$null
  if(-not $button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){ throw "Button not invokable: $name" }
  $pattern.Invoke()
  Start-Sleep -Milliseconds 800
}
function Read-Setting([string]$key) {
  $env:LT_KEY=$key
  @'
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
const db=new DatabaseSync(path.join(process.env.LITTLE_TOMATO_RUNTIME_DIR,'data/little-tomato.sqlite3'),{readOnly:true});
db.exec('PRAGMA busy_timeout=5000');
const row=db.prepare("SELECT value FROM settings WHERE key=?").get(process.env.LT_KEY);
console.log(row ? row.value : '');
db.close();
'@ | node --input-type=module
}
$pet=$null
try {
  $pet=Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru
  Start-Sleep -Seconds 6
  $h=[WinProbe2]::Find([uint32]$pet.Id, '小番茄 · 设置')
  if($h -eq [IntPtr]::Zero){ throw 'Settings window not found' }
  Start-Sleep -Seconds 2
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  $tab=Wait-Element $root '数据' 'Button'
  if(-not $tab){ throw 'Data tab not found' }
  $tab.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  Start-Sleep -Milliseconds 900
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  if(-not (Wait-Element $root '数据与备份' 'Text')){ throw 'Backup panel heading not found' }
  if(-not (Find-Element $root '导出备份…' 'Button')){ throw 'Export button not found' }
  $restoreButtons=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -eq '恢复' -and $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' }
  if(@($restoreButtons).Count -lt 1){ throw 'Restore button not found' }
  Write-Output 'UI data tab rendered with export and restore buttons.'

  # Change focus duration to 40 and save.
  Invoke-Button $root '专注与休息'
  $spinner=Wait-Element $root '专注时长 分钟 1–180 分钟' 'Spinner'
  if(-not $spinner){ throw 'Focus spinner not found' }
  $spinner.GetCurrentPattern([System.Windows.Automation.RangeValuePattern]::Pattern).SetValue(40)
  Start-Sleep -Milliseconds 300
  Invoke-Button $root '保存设置'
  Start-Sleep -Seconds 1
  $saved=Read-Setting 'app_settings'
  if($saved -notmatch '"focusMinutes":40'){ throw "Expected focusMinutes 40, got: $saved" }
  Write-Output 'Saved focusMinutes 40 through the settings UI.'

  # Restore the startup backup.
  Invoke-Button $root '数据'
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  $restoreButtons=@($root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -eq '恢复' -and $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' })
  if($restoreButtons.Count -lt 1){ throw 'Restore button missing after tab switch' }
  $restoreButtons[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  Start-Sleep -Milliseconds 800
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  if(-not (Wait-Element $root '恢复这个备份？' 'Text')){ throw 'First restore confirmation not found' }
  Invoke-Button $root '继续'
  if(-not (Wait-Element $root '最后确认' 'Text')){ throw 'Second restore confirmation not found' }
  Invoke-Button $root '确认恢复'
  Start-Sleep -Seconds 3
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  $notice=''
  $all=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
  foreach($e in $all){ if($e.Current.Name -like '已恢复到*'){ $notice=$e.Current.Name } }
  if(-not $notice){ throw 'Restore success notice not found' }
  Write-Output "Restore notice: $notice"
  $restored=Read-Setting 'app_settings'
  if($restored -match '"focusMinutes":40'){ throw 'Settings still 40 after restore' }
  Write-Output "After restore app_settings: $restored"
  $backups=@(Get-ChildItem (Join-Path $runtime 'data\backups') -Filter 'little-tomato-*.sqlite3')
  if($backups.Count -lt 2){ throw "Expected a before-restore backup, found $($backups.Count)" }
  Write-Output "Backup count after restore: $($backups.Count)"
  Write-Output "EVIDENCE=$runtime"
  Write-Output 'RESTORE UI PROBE PASSED'
} finally {
  if($null -ne $pet -and -not $pet.HasExited){ Stop-Process -Id $pet.Id -Force }
  $env:LITTLE_TOMATO_RUNTIME_DIR=$null
  $env:LITTLE_TOMATO_OPEN_SETTINGS_FOR_TEST=$null
  $env:LT_KEY=$null
}
