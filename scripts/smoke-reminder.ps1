param(
    [string]$Executable = 'D:\Coding\Build\Cargo\debug\little-tomato.exe'
)
$ErrorActionPreference = 'Stop'
# Verifies the reminder delivery pipeline in the running application without any
# pointer input, so it also runs on remote sessions where GetCursorPos is denied.
# The phase completion is injected at the database boundary; everything after it
# (worker sync, channel choice, full-screen hold, notification, persistence) is
# the real application code.
if (Get-Process little-tomato -ErrorAction SilentlyContinue) { throw 'Close Little Tomato before this isolated smoke test.' }
. "$PSScriptRoot/dev-env.ps1"
$normalRuntime = $env:LITTLE_TOMATO_RUNTIME_DIR
$env:LITTLE_TOMATO_RUNTIME_DIR = Join-Path 'D:\Coding\Runtime' ('LittleTomato-reminder-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $env:LITTLE_TOMATO_RUNTIME_DIR | Out-Null
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class TomatoReminder {
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
 [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);
 [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint message, UIntPtr wparam, IntPtr lparam, uint flags, uint timeout, out UIntPtr result);
 public static bool Visible(IntPtr hwnd) { return hwnd != IntPtr.Zero && IsWindowVisible(hwnd); }
}
'@
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$script:passed = 0
function Assert-True($value, $description) {
    if (-not $value) { throw "FAILED: $description" }
    $script:passed++
    Write-Output "PASS: $description"
}
function Read-State {
    $json = @'
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
const db = new DatabaseSync(path.join(process.env.LITTLE_TOMATO_RUNTIME_DIR, 'data/little-tomato.sqlite3'), { readOnly: true });
db.exec('PRAGMA busy_timeout=5000');
const row = db.prepare('SELECT payload FROM reminder_state WHERE id=1').get();
const completed = db.prepare('SELECT COUNT(*) AS n FROM timer_history WHERE completed=1').get().n;
const version = db.prepare('SELECT user_version FROM pragma_user_version').get().user_version;
console.log(JSON.stringify({ reminder: row && row.payload ? JSON.parse(row.payload) : null, completed, version }));
db.close();
'@ | node --input-type=module
    if ($LASTEXITCODE -ne 0) { throw 'Could not read reminder state' }
    $json | ConvertFrom-Json
}
function Complete-Phase([string]$phase) {
    @"
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
const db = new DatabaseSync(path.join(process.env.LITTLE_TOMATO_RUNTIME_DIR, 'data/little-tomato.sqlite3'));
db.exec('PRAGMA busy_timeout=5000');
db.prepare("INSERT INTO timer_history(phase,planned_seconds,elapsed_seconds,completed) VALUES(?,?,?,1)").run('$phase', 60, 60);
db.close();
"@ | node --input-type=module
    if ($LASTEXITCODE -ne 0) { throw "Could not record a completed $phase phase" }
}
function Set-Policy([hashtable]$updates) {
    $env:LT_POLICY_UPDATES = ($updates | ConvertTo-Json -Compress)
    @'
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
const db = new DatabaseSync(path.join(process.env.LITTLE_TOMATO_RUNTIME_DIR, 'data/little-tomato.sqlite3'));
db.exec('PRAGMA busy_timeout=5000');
const row = db.prepare("SELECT value FROM settings WHERE key='app_settings'").get();
const current = row ? JSON.parse(row.value) : {};
const updates = JSON.parse(process.env.LT_POLICY_UPDATES);
const next = { ...current, ...updates };
db.prepare("INSERT INTO settings(key,value,updated_at) VALUES('app_settings',?,unixepoch()) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(JSON.stringify(next));
db.close();
'@ | node --input-type=module
    if ($LASTEXITCODE -ne 0) { throw 'Could not write reminder policy' }
}
function Wait-Channel([string]$channel, [int]$seconds) {
    $deadline = [DateTime]::UtcNow.AddSeconds($seconds)
    while ([DateTime]::UtcNow -lt $deadline) {
        $state = Read-State
        if ($null -ne $state.reminder -and $state.reminder.delivery -eq $channel) { return $state }
        Start-Sleep -Milliseconds 400
    }
    return $null
}
function Get-UiaCount {
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($script:window)
    if ($null -eq $root) { return 0 }
    $total = 0
    foreach ($type in @('Pane','Document','Group','Button','Text','Image')) {
        $condition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::$type)
        $total += $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition).Count
    }
    return $total
}
function Hide-Pet {
    $result = [UIntPtr]::Zero
    [TomatoReminder]::SendMessageTimeout($script:window, 0x10, [UIntPtr]::Zero, [IntPtr]::Zero, 2, 5000, [ref]$result) | Out-Null
    Start-Sleep -Milliseconds 800
}
function Send-Event([uint32]$message, [uint32]$value) {
    $result = [UIntPtr]::Zero
    [TomatoReminder]::SendMessageTimeout($script:window, $message, [UIntPtr]$value, [IntPtr]::Zero, 2, 5000, [ref]$result) | Out-Null
    Start-Sleep -Milliseconds 500
}
function Show-Pet {
    # A second launch is the ordinary user gesture for recalling the hidden pet.
    $duplicate = Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru
    $duplicate.WaitForExit(5000) | Out-Null
    Start-Sleep -Seconds 2
}
function Start-FullScreen {
    $helper = Join-Path $env:TEMP 'little-tomato-reminder-fullscreen.ps1'
    $stop = Join-Path $env:TEMP 'little-tomato-reminder-fullscreen.stop'
    $state = Join-Path $env:TEMP 'little-tomato-reminder-fullscreen.state'
    Remove-Item $stop,$state -ErrorAction SilentlyContinue
    @'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class TomatoProbe { [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state); }
"@
$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'; $form.WindowState = 'Maximized'; $form.TopMost = $true
$form.Show(); $form.Activate()
Start-Sleep -Milliseconds 800
$value = 0
[TomatoProbe]::SHQueryUserNotificationState([ref]$value) | Out-Null
Set-Content -Path (Join-Path $env:TEMP 'little-tomato-reminder-fullscreen.state') -Value $value
while (-not (Test-Path (Join-Path $env:TEMP 'little-tomato-reminder-fullscreen.stop'))) { Start-Sleep -Milliseconds 200 }
$form.Close()
'@ | Set-Content -Path $helper -Encoding UTF8
    return Start-Process -FilePath 'powershell.exe' -ArgumentList @('-STA','-NoProfile','-ExecutionPolicy','Bypass','-File',$helper) -PassThru
}
function Stop-FullScreen($process) {
    Set-Content -Path (Join-Path $env:TEMP 'little-tomato-reminder-fullscreen.stop') -Value 'stop'
    if ($null -ne $process) { $process.WaitForExit(5000) | Out-Null }
    Start-Sleep -Seconds 2
}
$pet = $null
$screenHost = $null
Start-Transcript -Path (Join-Path $env:LITTLE_TOMATO_RUNTIME_DIR 'reminder.log') | Out-Null
try {
    $pet = Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru
    Start-Sleep -Seconds 4
    $pet.Refresh()
    $script:window = $pet.MainWindowHandle
    Assert-True ($script:window -ne [IntPtr]::Zero -and $pet.Responding) 'Reminder host window is created and responsive'
    $initial = Read-State
    Assert-True ($initial.version -eq 3) 'Database migrates to reminder schema version 3'
    Assert-True ($null -eq $initial.reminder) 'No reminder is pending before any phase finishes'
    $compact = Get-UiaCount
    Write-Output "UIA nodes while collapsed: $compact"

    # Visible path: the pet is on screen when the phase finishes.
    Complete-Phase 'focus'
    $visible = Wait-Channel 'visible' 15
    Assert-True ($null -ne $visible) 'Finished focus reaches the visible pet'
    Assert-True ($visible.reminder.phase -eq 'focus') 'Reminder names the finished phase'
    Assert-True ($visible.reminder.status -eq 'pending') 'Reminder starts as pending'
    Assert-True ($visible.reminder.eventId -eq 'history-1') 'Reminder id comes from the completed history row'
    Assert-True ($visible.reminder.delivered -eq $true) 'Visible delivery is recorded as delivered'
    Assert-True (($visible.reminder.notified -eq $null) -or ($visible.reminder.notified -eq $false)) 'Visible delivery sends no Windows notification'
    Assert-True ($visible.reminder.attempts -eq 1) 'The first delivery counts as one attempt'
    $nagAt = [long]$visible.reminder.nextNagAtMs
    $nagIn = [int](($nagAt - [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) / 1000)
    Write-Output "Next gentler nudge in ${nagIn}s"
    Assert-True ($nagIn -gt 250 -and $nagIn -le 300) 'A follow-up nudge is booked five minutes out'
    $expanded = Get-UiaCount
    Write-Output "UIA nodes after the reminder was shown: $expanded"
    Assert-True ($expanded -gt $compact) 'The pet reveals the reminder in its own window'
    Assert-True ((Read-State).completed -eq 1) 'One completion is recorded once'

    # Repeated ticks must not announce the same completion twice.
    Start-Sleep -Seconds 4
    $steady = Read-State
    Assert-True ($steady.reminder.eventId -eq 'history-1' -and $steady.completed -eq 1) 'Repeated worker ticks keep one reminder and one record'

    # Hidden path: the pet is in the tray when the phase finishes.
    Hide-Pet
    Assert-True (-not [TomatoReminder]::Visible($script:window)) 'Pet hides to the tray before the hidden path'
    Complete-Phase 'short_break'
    $notified = Wait-Channel 'notification' 15
    Assert-True ($null -ne $notified) 'Finished break is delivered while the pet is hidden'
    Assert-True ($notified.reminder.eventId -eq 'history-2') 'The newest completion replaces the waiting reminder'
    Assert-True ($notified.reminder.phase -eq 'short_break') 'The replacement reminder names its own phase'
    if ($notified.reminder.delivered -eq $true) {
        Write-Output 'Windows accepted the notification.'
        Assert-True ($notified.reminder.attempts -eq 1) 'An accepted notification counts as one attempt'
    } else {
        Write-Output 'Windows rejected the notification; the window must take it instead.'
        Assert-True ($notified.reminder.notified -eq $true) 'A rejected notification is not retried in a loop'
        Show-Pet
        $taken = Wait-Channel 'visible' 15
        Assert-True ($null -ne $taken) 'The pet takes over an undelivered reminder when it is shown'
    }

    # Full screen holds the reminder back, then releases it once the screen is free.
    Hide-Pet
    $screenHost = Start-FullScreen
    $statePath = Join-Path $env:TEMP 'little-tomato-reminder-fullscreen.state'
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    while (-not (Test-Path $statePath) -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 400 }
    $fullScreen = Get-Content $statePath -ErrorAction SilentlyContinue
    Write-Output "SHQueryUserNotificationState with a full screen owner: $fullScreen"
    Assert-True ($fullScreen -in @(2,3,4)) 'Windows reports a full screen owner'
    Complete-Phase 'focus'
    $cached = Wait-Channel 'cached' 15
    Assert-True ($null -ne $cached) 'Finished focus is held while a full screen app owns the screen'
    Assert-True ($cached.reminder.notified -ne $true) 'Full screen suppresses the Windows notification'
    Stop-FullScreen $screenHost
    $released = Wait-Channel 'notification' 20
    Assert-True ($null -ne $released) 'Leaving full screen delivers the held reminder'
    Assert-True (-not [TomatoReminder]::Visible($script:window)) 'The hidden pet is not forced back on screen'
    # A locked session holds reminders exactly like a full-screen app: the user
    # cannot read a toast they are not there for.
    Send-Event 0x2b1 7
    Complete-Phase 'short_break'
    Start-Sleep -Seconds 3
    $locked = Read-State
    Assert-True ($null -ne $locked.reminder) 'Finished phase is still recorded while locked'
    Assert-True ($locked.reminder.delivery -eq 'cached') 'Locked session holds the reminder instead of notifying'
    Assert-True ($locked.reminder.attempts -eq 0) 'A held reminder is not counted as a delivery yet'
    Send-Event 0x2b1 8
    $afterUnlock = Wait-Channel 'notification' 20
    Assert-True ($null -ne $afterUnlock) 'Unlocking delivers the reminder that waited'

    # Quiet hours hold the reminder like a full-screen app, and the chosen style
    # decides the follow-up cadence once quiet hours end.
    $now = Get-Date
    $nowMinute = $now.Hour * 60 + $now.Minute
    $quietStart = ($nowMinute + 1439) % 1440
    $quietEnd = ($nowMinute + 3) % 1440
    Set-Policy @{ quietHours = $true; quietStartMinutes = $quietStart; quietEndMinutes = $quietEnd; reminderStyle = 'strict' }
    Complete-Phase 'focus'
    Start-Sleep -Seconds 3
    $quietState = Read-State
    Assert-True ($null -ne $quietState.reminder) 'Finished phase is still recorded during quiet hours'
    Assert-True ($quietState.reminder.delivery -eq 'cached') 'Quiet hours hold the reminder instead of notifying'
    Assert-True ($quietState.reminder.attempts -eq 0) 'A reminder held by quiet hours is not counted as a delivery yet'
    Set-Policy @{ quietHours = $false }
    $afterQuiet = Wait-Channel 'notification' 20
    Assert-True ($null -ne $afterQuiet) 'Leaving quiet hours delivers the held reminder'
    $strictNag = [int](($afterQuiet.reminder.nextNagAtMs - [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) / 1000)
    Write-Output "Strict-style follow-up in ${strictNag}s"
    Assert-True ($strictNag -gt 150 -and $strictNag -le 180) 'The strict reminder style books a three-minute follow-up'

    Assert-True (@(Get-Process little-tomato).Count -eq 1 -and $pet.Responding) 'Reminder delivery leaves one responsive process'
    Write-Output "Evidence: $env:LITTLE_TOMATO_RUNTIME_DIR"
    Write-Output "Reminder pipeline assertions passed: $script:passed"
} finally {
    if ($null -ne $screenHost -and -not $screenHost.HasExited) { Set-Content -Path (Join-Path $env:TEMP 'little-tomato-reminder-fullscreen.stop') -Value 'stop'; Stop-Process -Id $screenHost.Id -Force }
    if ($null -ne $pet -and -not $pet.HasExited) { Stop-Process -Id $pet.Id -Force }
    Stop-Transcript | Out-Null
    $env:LITTLE_TOMATO_RUNTIME_DIR = $normalRuntime
}
