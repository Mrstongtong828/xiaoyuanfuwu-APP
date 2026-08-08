param(
  [string]$EnvId = 'cloudbase-d8gtw42z6fee2ec90',
  [string]$RouteDomain = 'cloudbase-d8gtw42z6fee2ec90-1457758018.tcloudbaseapp.com',
  [switch]$IngestOnly
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$functionRoot = './校园小程序前端/cloudfunctions'
$temporaryConfig = Join-Path $projectRoot '.tcb-cli\pickup-sync-deploy.temp.json'
$expectedTemporaryConfig = [IO.Path]::GetFullPath((Join-Path $projectRoot '.tcb-cli\pickup-sync-deploy.temp.json'))

if ([IO.Path]::GetFullPath($temporaryConfig) -ne $expectedTemporaryConfig) {
  throw '临时部署配置路径校验失败'
}
if ($RouteDomain -notmatch '^[A-Za-z0-9.-]+$') {
  throw '同步接口路由域名不合法'
}

function Invoke-NpxText([string[]]$Arguments) {
  $previousErrorActionPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    $output = (& npx.cmd @Arguments 2>&1 | Out-String)
    $exitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }
  return [pscustomobject]@{ Output = $output; ExitCode = $exitCode }
}

$detailCall = Invoke-NpxText @('--yes', '--package', '@cloudbase/cli', 'tcb', '--env-id', $EnvId, 'fn', 'detail', 'pickup', '--json')
$detailOutput = $detailCall.Output
if ($detailCall.ExitCode -ne 0) {
  throw '无法读取 pickup 函数现有配置，为避免误转主密钥，部署已停止'
}
$jsonStart = $detailOutput.IndexOf([char]123)
if ($jsonStart -lt 0) {
  throw 'pickup 函数配置未返回有效 JSON，为避免误转主密钥，部署已停止'
}
$detail = $detailOutput.Substring($jsonStart) | ConvertFrom-Json
$masterKey = [string]($detail.data.Environment.Variables | Where-Object { $_.Key -eq 'PICKUP_SYNC_MASTER_KEY' } | Select-Object -First 1 -ExpandProperty Value)
$keyBytes = $null
if ($masterKey.Length -lt 32) {
  $keyBytes = New-Object byte[] 48
  [Security.Cryptography.RandomNumberGenerator]::Fill($keyBytes)
  $masterKey = [Convert]::ToBase64String($keyBytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}
$config = @{
  envId = $EnvId
  functionRoot = $functionRoot
  functions = @(
    @{
      name = 'pickup'
      timeout = 10
      memorySize = 256
      runtime = 'Nodejs18.15'
      installDependency = $true
      envVariables = @{
        PICKUP_ADMIN_IDS = '2084105853846872065'
        PICKUP_SYNC_MASTER_KEY = $masterKey
      }
    },
    @{
      name = 'pickupSyncIngest'
      timeout = 60
      memorySize = 512
      runtime = 'Nodejs18.15'
      isHTTP = $true
      installDependency = $false
      envVariables = @{
        PICKUP_SYNC_MASTER_KEY = $masterKey
      }
    }
  )
}

function Invoke-TcbDeploy([string[]]$CommandArgs, [string]$Label) {
  $call = Invoke-NpxText (@('--yes', '--package', '@cloudbase/cli', 'tcb', '--config-file', $temporaryConfig, '--env-id', $EnvId) + $CommandArgs)
  if ($call.ExitCode -ne 0) {
    throw (($call.Output.Replace($masterKey, '[REDACTED]')) + "`n$Label failed")
  }
  Write-Output "$Label deployed"
}

try {
  [IO.File]::WriteAllText($temporaryConfig, ($config | ConvertTo-Json -Depth 8), [Text.UTF8Encoding]::new($false))
  if (-not $IngestOnly) {
    Invoke-TcbDeploy @('fn', 'deploy', 'pickup', '--force', '--install-dependency', 'true') 'pickup'
  }
  Invoke-TcbDeploy @('fn', 'deploy', 'pickupSyncIngest', '--force', '--httpFn', '--runtime', 'Nodejs18.15', '--install-dependency', 'false') 'pickupSyncIngest'

  $routeData = @{
    domain = $RouteDomain
    routes = @(@{
      path = '/api/pickup-sync'
      upstreamResourceType = 'WEB_SCF'
      upstreamResourceName = 'pickupSyncIngest'
      enable = $true
      enableAuth = $false
      enableSafeDomain = $false
      enablePathTransmission = $true
    })
  } | ConvertTo-Json -Depth 5 -Compress
  $routeDataArgument = if ($PSVersionTable.PSVersion.Major -le 5) { $routeData.Replace('"', '\"') } else { $routeData }
  $routeListCall = Invoke-NpxText @('--yes', '--package', '@cloudbase/cli', 'tcb', '--env-id', $EnvId, 'routes', 'list', '--json')
  if ($routeListCall.ExitCode -ne 0) {
    throw '无法读取同步接口路由，部署已停止'
  }
  $routeJsonStart = $routeListCall.Output.IndexOf([char]123)
  if ($routeJsonStart -lt 0) { throw '同步接口路由列表未返回有效 JSON' }
  $routeList = $routeListCall.Output.Substring($routeJsonStart) | ConvertFrom-Json
  $routeExists = @($routeList.data | Where-Object { $_.domain -eq $RouteDomain -and $_.path -eq '/api/pickup-sync' }).Count -gt 0
  $routeAction = if ($routeExists) { 'edit' } else { 'add' }
  $routeCall = Invoke-NpxText @('--yes', '--package', '@cloudbase/cli', 'tcb', '--yes', '--env-id', $EnvId, 'routes', $routeAction, '--data', $routeDataArgument, '--json')
  if ($routeCall.ExitCode -ne 0) {
    throw $routeCall.Output
  }
  Write-Output 'pickup sync route configured'
} finally {
  if (Test-Path -LiteralPath $expectedTemporaryConfig) {
    Remove-Item -LiteralPath $expectedTemporaryConfig -Force
  }
  $masterKey = $null
  if ($keyBytes) {
    [Array]::Clear($keyBytes, 0, $keyBytes.Length)
  }
}
