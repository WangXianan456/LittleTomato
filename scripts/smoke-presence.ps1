param(
    [string]$Executable = 'D:\Coding\Build\Cargo\debug\little-tomato.exe'
)
$ErrorActionPreference = 'Stop'
Get-Process little-tomato -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2
. "$PSScriptRoot/dev-env.ps1"
$normalRuntime = $env:LITTLE_TOMATO_RUNTIME_DIR
$normalNap = $env:LITTLE_TOMATO_IDLE_NAP_SECONDS
$env:LITTLE_TOMATO_RUNTIME_DIR = Join-Path 'D:\Coding\Runtime' ('LittleTomato-presence-' + [guid]::NewGuid().ToString('N'))
$env:LITTLE_TOMATO_IDLE_NAP_SECONDS = '2'
New-Item -ItemType Directory -Path $env:LITTLE_TOMATO_RUNTIME_DIR | Out-Null
$stderr = Join-Path $env:LITTLE_TOMATO_RUNTIME_DIR 'presence-stderr.log'
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class TomatoPresenceProbe {
  public delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  public static IntPtr Find(uint pid, string title) {
    IntPtr found=IntPtr.Zero;
    EnumWindows((h,p)=>{ uint owner; GetWindowThreadProcessId(h,out owner); if(owner==pid){ var sb=new StringBuilder(256); GetWindowText(h,sb,256); if(sb.ToString()==title){ found=h; return false; } } return true; }, IntPtr.Zero);
    return found;
  }
  public static void Nudge() {
    SetCursorPos(400, 400);
    mouse_event(0x0001, 2, 2, 0, UIntPtr.Zero);
  }
}
'@
$passed=0
function Assert-True($value, $description) {
  if(-not $value){ throw "FAILED: $description" }
  $script:passed++
  Write-Output "PASS: $description"
}
function Wait-Log([string]$pattern, [int]$seconds) {
  $deadline=[DateTime]::UtcNow.AddSeconds($seconds)
  while([DateTime]::UtcNow -lt $deadline){
    if((Test-Path $stderr) -and ((Get-Content $stderr -Raw -ErrorAction SilentlyContinue) -match $pattern)){ return $true }
    Start-Sleep -Milliseconds 300
  }
  return $false
}
$pet=$null
$screenHost=$null
try {
  $pet=Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru -RedirectStandardError $stderr
  Start-Sleep -Seconds 3
  $pet.Refresh()
  $main=[TomatoPresenceProbe]::Find([uint32]$pet.Id, '小番茄')
  if($main -eq [IntPtr]::Zero){ throw 'Main pet window not found' }
  Assert-True ([TomatoPresenceProbe]::IsWindowVisible($main)) 'Pet starts visible'

  # Shortened nap threshold: no input for >2s should enter sleep, a mouse move wakes it.
  Assert-True (Wait-Log '\[presence\] sleeping=true' 8) 'Idle input puts the pet to sleep'
  [TomatoPresenceProbe]::Nudge()
  Assert-True (Wait-Log '\[presence\] sleeping=false' 8) 'Mouse input wakes the pet'

  # A full-screen window hides the pet; closing it restores the pet without focus stealing.
  $helper=Join-Path $env:TEMP 'little-tomato-presence-fullscreen.ps1'
  $stopFile=Join-Path $env:TEMP 'little-tomato-presence-fullscreen.stop'
  Remove-Item $stopFile -ErrorAction SilentlyContinue
  @'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class TomatoProbe { [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state); }
"@
$form=New-Object System.Windows.Forms.Form
$form.FormBorderStyle='None'; $form.WindowState='Maximized'; $form.TopMost=$true
$form.Show(); $form.Activate()
Start-Sleep -Milliseconds 800
$value=0
[TomatoProbe]::SHQueryUserNotificationState([ref]$value) | Out-Null
Set-Content -Path (Join-Path $env:TEMP 'little-tomato-presence-fullscreen.state') -Value $value
while (-not (Test-Path (Join-Path $env:TEMP 'little-tomato-presence-fullscreen.stop'))) { Start-Sleep -Milliseconds 200 }
$form.Close()
'@ | Set-Content -Path $helper -Encoding UTF8
  $screenHost=Start-Process -FilePath 'powershell.exe' -ArgumentList @('-STA','-NoProfile','-ExecutionPolicy','Bypass','-File',$helper) -PassThru
  Start-Sleep -Seconds 3
  Assert-True (-not [TomatoPresenceProbe]::IsWindowVisible($main)) 'Full-screen app hides the pet window'
  Assert-True (Wait-Log '\[presence\].*fullscreen=true auto_hidden=true' 8) 'Presence reports the full-screen auto-hide'
  Set-Content -Path $stopFile -Value 'stop'
  $screenHost.WaitForExit(5000) | Out-Null
  Start-Sleep -Seconds 3
  Assert-True ([TomatoPresenceProbe]::IsWindowVisible($main)) 'Leaving full screen restores the pet'
  Assert-True (Wait-Log '\[presence\].*fullscreen=false auto_hidden=false' 8) 'Presence reports the restored pet'
  Write-Output "EVIDENCE=$env:LITTLE_TOMATO_RUNTIME_DIR"
  Write-Output "Presence assertions passed: $script:passed"
} finally {
  if($null -ne $screenHost -and -not $screenHost.HasExited){ Stop-Process -Id $screenHost.Id -Force }
  if($null -ne $pet -and -not $pet.HasExited){ Stop-Process -Id $pet.Id -Force }
  $env:LITTLE_TOMATO_RUNTIME_DIR = $normalRuntime
  $env:LITTLE_TOMATO_IDLE_NAP_SECONDS = $normalNap
}
