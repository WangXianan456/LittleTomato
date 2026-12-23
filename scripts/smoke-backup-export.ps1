param(
    [string]$Executable = 'D:\Coding\Build\Cargo\debug\little-tomato.exe'
)
$ErrorActionPreference='Stop'
. "$PSScriptRoot/dev-env.ps1"
Get-Process little-tomato -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2
$runtime='D:\Coding\Runtime\LittleTomato-export-ui-' + [guid]::NewGuid().ToString('N')
New-Item -ItemType Directory -Path $runtime | Out-Null
$env:LITTLE_TOMATO_RUNTIME_DIR=$runtime
$env:LITTLE_TOMATO_OPEN_SETTINGS_FOR_TEST='1'
$exportPath=Join-Path $runtime 'chosen-export.sqlite3'
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class WinProbe4 {
  public delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, string l);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  public static IntPtr Find(uint pid, string title) {
    IntPtr found=IntPtr.Zero;
    IntPtr fallback=IntPtr.Zero;
    EnumWindows((h,p)=>{ uint owner; GetWindowThreadProcessId(h,out owner); if(owner==pid){ var sb=new StringBuilder(256); GetWindowText(h,sb,256); if(sb.ToString()==title){ if(IsWindowVisible(h)){ found=h; return false; } if(fallback==IntPtr.Zero){ fallback=h; } } } return true; }, IntPtr.Zero);
    return found==IntPtr.Zero ? fallback : found;
  }
  public static IntPtr FindDialog(uint pid, string titlePart) {
    IntPtr found=IntPtr.Zero;
    EnumWindows((h,p)=>{ uint owner; GetWindowThreadProcessId(h,out owner); if(owner==pid){ var cls=new StringBuilder(256); GetClassName(h,cls,256); if(cls.ToString()=="#32770"){ var sb=new StringBuilder(256); GetWindowText(h,sb,256); if(sb.ToString().Contains(titlePart)){ found=h; return false; } } } return true; }, IntPtr.Zero);
    return found;
  }
  public static List<string> Children(IntPtr parent) {
    var result=new List<string>();
    EnumChildWindows(parent,(h,p)=>{ var cls=new StringBuilder(128); GetClassName(h,cls,128); var sb=new StringBuilder(512); GetWindowText(h,sb,512); result.Add(h.ToInt64()+"|"+cls.ToString()+"|"+sb.ToString()); return true; }, IntPtr.Zero);
    return result;
  }
  public static IntPtr FindChild(IntPtr parent, string clsName, string textPart) {
    IntPtr found=IntPtr.Zero;
    EnumChildWindows(parent,(h,p)=>{ var cls=new StringBuilder(128); GetClassName(h,cls,128); var sb=new StringBuilder(512); GetWindowText(h,sb,512); if(cls.ToString()==clsName && (textPart.Length==0 || sb.ToString().Contains(textPart))){ found=h; return false; } return true; }, IntPtr.Zero);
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
function Wait-Element($root, $name, $typeName, [int]$seconds = 20) {
  $deadline=[DateTime]::UtcNow.AddSeconds($seconds)
  while([DateTime]::UtcNow -lt $deadline){ $e=Find-Element $root $name $typeName; if($e){ return $e }; Start-Sleep -Milliseconds 200 }
  return $null
}
function Invoke-Button($root, $name) {
  $button=Wait-Element $root $name 'Button'
  if(-not $button){
    $all=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
    $names=@($all | ForEach-Object { $_.Current.ControlType.ProgrammaticName + ':' + $_.Current.Name })
    Write-Output "Available UIA elements: $($names -join ' | ')"
    Save-WindowCapture $root 'missing-button.png'
    Write-Output "STDERR=$env:LITTLE_TOMATO_RUNTIME_DIR\stderr.log"
    throw "Missing button: $name"
  }
  $pattern=$null
  if(-not $button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){ throw "Button not invokable: $name" }
  $pattern.Invoke(); Start-Sleep -Milliseconds 800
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
function Save-WindowCapture($root, [string]$name) {
  Add-Type -AssemblyName System.Drawing
  $rect=$root.Current.BoundingRectangle
  if($rect.Width -le 0 -or $rect.Height -le 0){ return }
  $bitmap=New-Object System.Drawing.Bitmap ([int]$rect.Width),([int]$rect.Height)
  $graphics=[System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.CopyFromScreen([int]$rect.X,[int]$rect.Y,0,0,$bitmap.Size)
  $path=Join-Path $env:LITTLE_TOMATO_RUNTIME_DIR $name
  $bitmap.Save($path,[System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose(); $bitmap.Dispose()
  Write-Output "CAPTURE=$path"
}
$pet=$null
try {
  $stdout=Join-Path $runtime 'stdout.log'
  $stderr=Join-Path $runtime 'stderr.log'
  $pet=Start-Process -FilePath $Executable -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
  Start-Sleep -Seconds 6
  Write-Output "Test process exited before probe: $($pet.HasExited)"
  $h=[WinProbe4]::Find([uint32]$pet.Id, '小番茄 · 设置')
  if($h -eq [IntPtr]::Zero){ throw 'Settings window not found' }
  Start-Sleep -Seconds 2
  Write-Output "Settings window visible: $([WinProbe4]::IsWindowVisible($h))"
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  Invoke-Button $root '数据'
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  Invoke-Button $root '导出备份…'
  Start-Sleep -Seconds 2
  $dialog=[WinProbe4]::FindDialog([uint32]$pet.Id, '导出')
  if($dialog -eq [IntPtr]::Zero){ throw 'Save dialog not found' }
  $children=[WinProbe4]::Children($dialog)
  $children | ForEach-Object { Write-Output "CHILD: $_" }
  $edit=[WinProbe4]::FindChild($dialog, 'Edit', 'LittleTomato-backup')
  if($edit -eq [IntPtr]::Zero){ $edit=[WinProbe4]::FindChild($dialog, 'Edit', '') }
  if($edit -eq [IntPtr]::Zero){ throw 'File name edit not found' }
  [WinProbe4]::SendMessage($edit, 0x000C, [IntPtr]::Zero, $exportPath) | Out-Null
  Start-Sleep -Milliseconds 400
  $save=[WinProbe4]::FindChild($dialog, 'Button', '保存')
  if($save -eq [IntPtr]::Zero){ $save=[WinProbe4]::FindChild($dialog, 'Button', 'Save') }
  if($save -eq [IntPtr]::Zero){ throw 'Save button not found' }
  [WinProbe4]::SendMessage($save, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
  Start-Sleep -Seconds 3
  if(-not (Test-Path $exportPath)){ throw "Export file not created: $exportPath" }
  $manifest=[System.IO.Path]::ChangeExtension($exportPath,'.json')
  if(-not (Test-Path $manifest)){ throw 'Export manifest not created' }
  $m=Get-Content $manifest -Raw | ConvertFrom-Json
  if($m.sha256 -ne (Get-FileHash $exportPath -Algorithm SHA256).Hash.ToLowerInvariant()){ throw 'Export SHA-256 mismatch' }
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  $notice=$null
  $all=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
  foreach($e in $all){ if($e.Current.Name -like '已导出到*'){ $notice=$e.Current.Name } }
  if(-not $notice){ throw 'Export success notice not found' }
  Write-Output "Export notice: $notice"
  Write-Output "Export file: $exportPath"
  Write-Output "Manifest sha256: $($m.sha256)"

  # A portable backup does not depend on its original file name or location.
  $portableDir=Join-Path $runtime 'portable'
  New-Item -ItemType Directory -Path $portableDir | Out-Null
  $importPath=Join-Path $portableDir 'renamed-backup.sqlite3'
  Move-Item $exportPath $importPath
  Move-Item $manifest ([System.IO.Path]::ChangeExtension($importPath,'.json'))
  if(-not (Test-Path $importPath)){ throw 'Renamed import file not found' }
  Write-Output "Renamed portable import: $importPath"

  # Change the live setting after export so the restore is observable.
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  Invoke-Button $root '专注与休息'
  $spinner=Wait-Element $root '专注时长 分钟 1–180 分钟' 'Spinner'
  if(-not $spinner){ throw 'Focus spinner not found' }
  $spinner.GetCurrentPattern([System.Windows.Automation.RangeValuePattern]::Pattern).SetValue(40)
  Start-Sleep -Milliseconds 300
  Invoke-Button $root '保存设置'
  Start-Sleep -Seconds 1
  $saved=Read-Setting 'app_settings'
  if($saved -notmatch '"focusMinutes":40'){ throw "Expected focusMinutes 40, got: $saved" }
  Write-Output 'Saved focusMinutes 40 after export.'

  # Pick the renamed file through the real native open dialog.
  Invoke-Button $root '数据'
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  Invoke-Button $root '从文件恢复…'
  Start-Sleep -Seconds 2
  $dialog=[WinProbe4]::FindDialog([uint32]$pet.Id, '选择小番茄备份')
  if($dialog -eq [IntPtr]::Zero){ throw 'Open dialog not found' }
  $cancel=[WinProbe4]::FindChild($dialog, 'Button', '取消')
  if($cancel -eq [IntPtr]::Zero){ $cancel=[WinProbe4]::FindChild($dialog, 'Button', 'Cancel') }
  if($cancel -eq [IntPtr]::Zero){ throw 'Open dialog cancel button not found' }
  [WinProbe4]::SendMessage($cancel, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
  Start-Sleep -Seconds 1
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  if(Find-Element $root '恢复这个备份？' 'Text'){ throw 'Cancel unexpectedly opened restore confirmation' }
  if((Read-Setting 'app_settings') -notmatch '"focusMinutes":40'){ throw 'Cancel changed the live setting' }
  Write-Output 'Native open dialog cancellation kept data unchanged.'

  Invoke-Button $root '从文件恢复…'
  Start-Sleep -Seconds 2
  $dialog=[WinProbe4]::FindDialog([uint32]$pet.Id, '选择小番茄备份')
  if($dialog -eq [IntPtr]::Zero){ throw 'Open dialog not found after cancellation check' }
  $edit=[WinProbe4]::FindChild($dialog, 'Edit', '')
  if($edit -eq [IntPtr]::Zero){ throw 'Open dialog file name edit not found' }
  [WinProbe4]::SendMessage($edit, 0x000C, [IntPtr]::Zero, $importPath) | Out-Null
  Start-Sleep -Milliseconds 400
  $open=[WinProbe4]::FindChild($dialog, 'Button', '打开')
  if($open -eq [IntPtr]::Zero){ $open=[WinProbe4]::FindChild($dialog, 'Button', 'Open') }
  if($open -eq [IntPtr]::Zero){ throw 'Open button not found' }
  [WinProbe4]::SendMessage($open, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null

  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  if(-not (Wait-Element $root '恢复这个备份？' 'Text')){ throw 'External restore preview not found' }
  Save-WindowCapture $root 'portable-restore-preview.png'
  Invoke-Button $root '继续'
  if(-not (Wait-Element $root '最后确认' 'Text')){ throw 'External restore final confirmation not found' }
  Invoke-Button $root '确认恢复'
  Start-Sleep -Seconds 3
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($h)
  $restoreNotice=$null
  $all=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
  foreach($e in $all){ if($e.Current.Name -like '已恢复到*'){ $restoreNotice=$e.Current.Name } }
  if(-not $restoreNotice){ throw 'External restore success notice not found' }
  $restored=Read-Setting 'app_settings'
  if($restored -match '"focusMinutes":40'){ throw 'Live setting was not restored from the external file' }
  $safety=@(Get-ChildItem (Join-Path $runtime 'data\backups') -Filter 'little-tomato-*-before-restore-*.sqlite3')
  if($safety.Count -lt 1){ throw 'External restore did not create a safety backup' }
  Write-Output "External restore notice: $restoreNotice"
  Write-Output "Safety backup: $($safety[0].Name)"
  Write-Output "EVIDENCE=$runtime"
  Write-Output 'EXPORT UI PROBE PASSED'
  Write-Output 'PORTABLE RESTORE UI PROBE PASSED'
} finally {
  if($null -ne $pet -and -not $pet.HasExited){ Stop-Process -Id $pet.Id -Force }
  $env:LITTLE_TOMATO_RUNTIME_DIR=$null
  $env:LITTLE_TOMATO_OPEN_SETTINGS_FOR_TEST=$null
  $env:LT_KEY=$null
}
