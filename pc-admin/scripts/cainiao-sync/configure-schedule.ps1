param(
  [Parameter(Mandatory = $true)][string]$NodePath,
  [Parameter(Mandatory = $true)][string]$AgentScript,
  [Parameter(Mandatory = $true)][string]$Time,
  [Parameter(Mandatory = $true)][string]$Enabled
)

$ErrorActionPreference = 'Stop'
$taskName = 'Campus Cainiao Daily Sync'

if ($Enabled -ne 'true') {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host 'Daily unattended sync is disabled.'
  exit 0
}

if (-not (Test-Path -LiteralPath $NodePath)) { throw 'Node.js executable does not exist.' }
if (-not (Test-Path -LiteralPath $AgentScript)) { throw 'Sync agent script does not exist.' }
if ($Time -notmatch '^([01]\d|2[0-3]):[0-5]\d$') { throw 'Schedule time must use HH:mm format.' }

$currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$workingDirectory = Split-Path -Parent $AgentScript
$today = Get-Date -Format 'yyyy-MM-dd'
$triggerAt = [datetime]::ParseExact("$today $Time", 'yyyy-MM-dd HH:mm', [System.Globalization.CultureInfo]::InvariantCulture)
$action = New-ScheduledTaskAction -Execute $NodePath -Argument "`"$AgentScript`" scheduled" -WorkingDirectory $workingDirectory
$trigger = New-ScheduledTaskTrigger -Daily -At $triggerAt
$taskSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $taskSettings -Description 'Runs all enabled Cainiao accounts and imports pickup data without the admin page.' -User $currentUser -RunLevel Limited -Force | Out-Null
Write-Host "Daily unattended sync is scheduled at $Time."
