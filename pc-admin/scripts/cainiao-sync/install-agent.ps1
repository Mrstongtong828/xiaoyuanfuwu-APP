$ErrorActionPreference = 'Stop'

$appName = 'CampusCainiaoSync'
$taskName = 'Campus Cainiao Sync Agent'
$installDir = Join-Path $env:LOCALAPPDATA $appName
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$currentSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value

function Find-Executable([string]$name, [string[]]$fallbacks) {
  $command = Get-Command $name -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  foreach ($candidate in $fallbacks) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
  }
  return $null
}

function Install-WithWinget([string]$id, [string]$label) {
  $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
  if (-not $winget) {
    throw "$label is required, and Windows Package Manager (winget) is unavailable. Install $label, then run this installer again."
  }
  Write-Host "Installing $label..."
  & $winget.Source install --id $id --exact --silent --accept-package-agreements --accept-source-agreements
  if ($LASTEXITCODE -ne 0) { throw "Failed to install $label (winget exit code $LASTEXITCODE)." }
}

Write-Host 'Checking Node.js...'
$nodePath = Find-Executable 'node.exe' @(
  (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe')
)
if (-not $nodePath) {
  Install-WithWinget 'OpenJS.NodeJS.LTS' 'Node.js LTS'
  $nodePath = Find-Executable 'node.exe' @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe')
  )
}
if (-not $nodePath) { throw 'Node.js was installed but node.exe could not be located.' }

Write-Host 'Checking Google Chrome...'
$chromePath = Find-Executable 'chrome.exe' @(
  (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
  (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
  (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
)
if (-not $chromePath) {
  Install-WithWinget 'Google.Chrome' 'Google Chrome'
}

Write-Host "Installing the sync agent to $installDir..."
New-Item -ItemType Directory -Force -Path $installDir | Out-Null
& icacls.exe $installDir /grant "*${currentSid}:F" '*S-1-5-18:F' /T /C | Out-Null
$packageFiles = @(
  'sync.mjs',
  'parcel-query.mjs',
  'parcel-enrichment.mjs',
  'agent-config.mjs',
  'request-signing.mjs',
  'configure-schedule.ps1',
  'pickupImport.js',
  'package.json',
  'package-lock.json',
  'config.json',
  'start-agent.bat',
  'uninstall-agent.cmd',
  'uninstall-agent.ps1',
  'README.md'
)
foreach ($file in $packageFiles) {
  $source = Join-Path $PSScriptRoot $file
  if (-not (Test-Path -LiteralPath $source)) { throw "Installer package is incomplete: $file is missing." }
  Copy-Item -LiteralPath $source -Destination (Join-Path $installDir $file) -Force
}

Remove-Item -LiteralPath (Join-Path $installDir 'start-server-hidden.vbs') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $installDir 'node-path.txt') -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path (Join-Path $installDir 'downloads') | Out-Null

$npmPath = Join-Path (Split-Path -Parent $nodePath) 'npm.cmd'
if (-not (Test-Path -LiteralPath $npmPath)) { $npmPath = (Get-Command npm.cmd -ErrorAction Stop).Source }
Push-Location $installDir
try {
  & $npmPath ci --omit=dev --registry=https://registry.npmmirror.com
  if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed (npm exit code $LASTEXITCODE)." }
} finally {
  Pop-Location
}

$agentProcesses = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -like '*cainiao-sync*sync.mjs*server*' -or $_.CommandLine -like "*$appName*sync.mjs*server*" }
foreach ($process in $agentProcesses) {
  Invoke-CimMethod -InputObject $process -MethodName Terminate | Out-Null
}

$agentScript = Join-Path $installDir 'sync.mjs'
$taskRegistered = $false
try {
  $action = New-ScheduledTaskAction -Execute $nodePath -Argument "`"$agentScript`" server" -WorkingDirectory $installDir
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $currentUser
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Description 'Starts the local Cainiao parcel sync agent after user logon.' -User $currentUser -RunLevel Limited -Force | Out-Null
  $taskRegistered = $true
  Remove-ItemProperty -Path $runKey -Name $appName -ErrorAction SilentlyContinue
  Write-Host 'Automatic startup registered with Windows Task Scheduler.'
} catch {
  New-Item -Path $runKey -Force | Out-Null
  Set-ItemProperty -Path $runKey -Name $appName -Value "`"$nodePath`" `"$agentScript`" server"
  Write-Host 'Task Scheduler registration was unavailable; automatic startup was registered in the current-user startup list.'
}

$settingsPath = Join-Path $installDir 'settings.json'
if (Test-Path -LiteralPath $settingsPath) {
  try {
    $settings = Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json
    if ($settings.schedule.enabled) {
      & (Join-Path $installDir 'configure-schedule.ps1') -NodePath $nodePath -AgentScript $agentScript -Time $settings.schedule.time -Enabled 'true'
    }
  } catch {
    Write-Warning "The existing daily schedule could not be restored: $($_.Exception.Message)"
  }
}

& icacls.exe $installDir /inheritance:r /T /C | Out-Null
& icacls.exe $installDir /grant:r "*${currentSid}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
& icacls.exe $installDir /grant "*${currentSid}:F" '*S-1-5-18:F' /T /C | Out-Null

Start-Process -FilePath $nodePath -ArgumentList @($agentScript, 'server') -WorkingDirectory $installDir -WindowStyle Hidden
$ready = $false
for ($attempt = 0; $attempt -lt 20; $attempt++) {
  Start-Sleep -Milliseconds 500
  try {
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8787/api/health' -TimeoutSec 2
    if ($health.success -and $health.protocolVersion -eq 5) { $ready = $true; break }
  } catch {}
}
if (-not $ready) {
  throw "The agent was installed but did not start. Check $installDir\sync-server.log."
}

Write-Host 'Cainiao sync agent is running at http://127.0.0.1:8787.'
Write-Host 'It will start automatically after this Windows user signs in.'
