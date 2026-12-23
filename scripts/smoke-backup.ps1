param(
    [string]$Executable = 'D:\Coding\Build\Cargo\debug\little-tomato.exe'
)
$ErrorActionPreference = 'Stop'
if (Get-Process little-tomato -ErrorAction SilentlyContinue) { throw 'Close Little Tomato before this isolated smoke test.' }
. "$PSScriptRoot/dev-env.ps1"
$normalRuntime = $env:LITTLE_TOMATO_RUNTIME_DIR
$env:LITTLE_TOMATO_RUNTIME_DIR = Join-Path 'D:\Coding\Runtime' ('LittleTomato-backup-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $env:LITTLE_TOMATO_RUNTIME_DIR | Out-Null
$passed = 0
function Assert-True($value, $description) {
    if (-not $value) { throw "FAILED: $description" }
    $script:passed++
    Write-Output "PASS: $description"
}
$pet = $null
try {
    $pet = Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru
    Start-Sleep -Seconds 5
    $pet.Refresh()
    Assert-True ($pet.Responding) 'Application starts'
    $backupDir = Join-Path $env:LITTLE_TOMATO_RUNTIME_DIR 'data\backups'
    Assert-True (Test-Path $backupDir) 'Backup directory is created'
    $backups = @(Get-ChildItem $backupDir -Filter 'little-tomato-*.sqlite3' | Sort-Object Name)
    Assert-True ($backups.Count -eq 1) 'First run creates exactly one daily backup'
    $backup = $backups[0]
    $manifestPath = [System.IO.Path]::ChangeExtension($backup.FullName, '.json')
    Assert-True (Test-Path $manifestPath) 'Backup has a JSON manifest'
    $manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
    Assert-True ($manifest.schemaVersion -eq 3) 'Manifest records the schema version'
    Assert-True ($manifest.appVersion -match '^\d+\.\d+\.\d+') 'Manifest records the app version'
    Assert-True ($manifest.source -eq 'auto') 'Manifest records the automatic source'
    Assert-True ($manifest.note -eq 'daily first data change') 'Manifest records the note'
    $hash = (Get-FileHash $backup.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    Assert-True ($hash -eq $manifest.sha256) 'Manifest SHA-256 matches the backup file'
    $env:LITTLE_TOMATO_BACKUP_FILE = $backup.FullName
    $json = @'
import { DatabaseSync } from 'node:sqlite';
const file = process.env.LITTLE_TOMATO_BACKUP_FILE;
const db = new DatabaseSync(file, { readOnly: true });
const integrity = db.prepare('PRAGMA integrity_check').get();
const version = db.prepare('PRAGMA user_version').get();
console.log(JSON.stringify({ integrity: Object.values(integrity)[0], version: Object.values(version)[0] }));
db.close();
'@ | node --input-type=module
    if ($LASTEXITCODE -ne 0) { throw 'Could not inspect the backup database' }
    $check = $json | ConvertFrom-Json
    Assert-True ($check.integrity -eq 'ok') 'Backup passes SQLite integrity_check'
    Assert-True ($check.version -eq 3) 'Backup carries the current schema version'
    Stop-Process -Id $pet.Id; $pet.WaitForExit()
    $pet = Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru
    Start-Sleep -Seconds 4
    $backupsAfterRestart = @(Get-ChildItem $backupDir -Filter 'little-tomato-*.sqlite3')
    Assert-True ($backupsAfterRestart.Count -eq 1) 'Restart on the same day does not create another backup'
    Assert-True ($pet.Responding) 'Application still runs after the backup'
    Write-Output "Evidence: $env:LITTLE_TOMATO_RUNTIME_DIR"
    Write-Output "Backup assertions passed: $script:passed"
} finally {
    if ($null -ne $pet -and -not $pet.HasExited) { Stop-Process -Id $pet.Id -Force }
    $env:LITTLE_TOMATO_RUNTIME_DIR = $normalRuntime
    $env:LITTLE_TOMATO_BACKUP_FILE = $null
}
