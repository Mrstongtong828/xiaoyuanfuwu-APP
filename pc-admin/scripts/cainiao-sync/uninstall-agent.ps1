$ErrorActionPreference = 'Stop'

$appName = 'CampusCainiaoSync'
$taskName = 'Campus Cainiao Sync Agent'
$dailyTaskName = 'Campus Cainiao Daily Sync'
$installDir = Join-Path $env:LOCALAPPDATA $appName
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'

Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -like "*$appName*sync.mjs*server*" } |
  ForEach-Object { Invoke-CimMethod -InputObject $_ -MethodName Terminate | Out-Null }

Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $dailyTaskName -Confirm:$false -ErrorAction SilentlyContinue
Remove-ItemProperty -Path $runKey -Name $appName -ErrorAction SilentlyContinue

if (Test-Path -LiteralPath $installDir) {
  Remove-Item -LiteralPath $installDir -Recurse -Force
}

Write-Host 'The Cainiao sync agent and its automatic-start entry were removed.'
