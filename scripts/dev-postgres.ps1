#Requires -Version 5.1
[CmdletBinding()]
param(
  [ValidateSet('init', 'start', 'stop', 'status')]
  [string]$Action = 'status',
  [string]$DataDir = '',
  [int]$Port = 5432,
  [string]$PgBin = 'C:\Program Files\PostgreSQL\17\bin'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($DataDir)) {
  $scriptDir = if (-not [string]::IsNullOrWhiteSpace($PSScriptRoot)) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
  $DataDir = Join-Path (Split-Path -Parent $scriptDir) '.local-pgdata'
}

# Hard guardrail: NEVER touch postgresql-x64-17-yopips-local on port 55433!
if ($Port -eq 55433) {
  throw 'Refusing to operate on port 55433 (reserved for postgresql-x64-17-yopips-local).'
}

if ($DataDir -match '(?i)yopips') {
  throw "Refusing to operate on DataDir '$DataDir' (matches yopips)."
}

$InitDb    = Join-Path $PgBin 'initdb.exe'
$PgCtl     = Join-Path $PgBin 'pg_ctl.exe'
$PgIsReady = Join-Path $PgBin 'pg_isready.exe'
$Psql      = Join-Path $PgBin 'psql.exe'
# Keep log file OUTSIDE $DataDir so Windows crash recovery fsync never hits a sharing violation on ./postgres.log!
$LogDir    = Join-Path (Split-Path -Parent $DataDir) 'tmp'
$LogFile   = Join-Path $LogDir 'local-postgres.log'
$PidFile   = Join-Path $DataDir 'postmaster.pid'
$PgVersion = Join-Path $DataDir 'PG_VERSION'

foreach ($bin in @($InitDb, $PgCtl, $PgIsReady, $Psql)) {
  if (-not (Test-Path -LiteralPath $bin)) {
    throw "Required PostgreSQL binary not found: $bin"
  }
}

function Test-ClusterRunning {
  if (-not (Test-Path -LiteralPath $PgVersion)) { return $false }
  & $PgCtl -D $DataDir status *> $null
  return ($LASTEXITCODE -eq 0)
}

function Get-ClusterPid {
  if (Test-Path -LiteralPath $PidFile) {
    $firstLine = Get-Content -LiteralPath $PidFile -TotalCount 1 -ErrorAction SilentlyContinue
    if ($firstLine -match '^\d+$') { return [int]$firstLine }
  }
  return $null
}

switch ($Action) {
  'init' {
    if (Test-Path -LiteralPath $PgVersion) {
      Write-Host "PostgreSQL cluster already initialized at '$DataDir'."
      exit 0
    }

    if (-not (Test-Path -LiteralPath $DataDir)) {
      New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
    }

    Write-Host "Initializing isolated PostgreSQL 17 cluster at '$DataDir' (port $Port, loopback only)..."
    & $InitDb -D $DataDir -U postgres -A trust --encoding=UTF8 --locale=C
    if ($LASTEXITCODE -ne 0) {
      throw "initdb.exe failed with exit code $LASTEXITCODE"
    }

    $PgConf = Join-Path $DataDir 'postgresql.conf'
    $ConfOverrides = @"

# --- Vantora Local Dev Overrides (Isolated Loopback Only) ---
listen_addresses = '127.0.0.1'
port = $Port
max_connections = 100
shared_buffers = 256MB
password_encryption = scram-sha-256
timezone = 'UTC'
log_timezone = 'UTC'
logging_collector = off
"@
    Add-Content -LiteralPath $PgConf -Value $ConfOverrides -Encoding ASCII

    # Restrict strictly to loopback: postgres superuser trust on 127.0.0.1/::1 for local bootstrap;
    # all application/migrator/recon roles require SCRAM-SHA-256 passwords from .env.local.
    $PgHba = Join-Path $DataDir 'pg_hba.conf'
    $HbaContent = @"
# TYPE  DATABASE        USER            ADDRESS                 METHOD
host    all             postgres        127.0.0.1/32            trust
host    all             postgres        ::1/128                 trust
host    all             all             127.0.0.1/32            scram-sha-256
host    all             all             ::1/128                 scram-sha-256
"@
    Set-Content -LiteralPath $PgHba -Value $HbaContent -Encoding ASCII

    Write-Host "Initialized PostgreSQL 17 cluster cleanly at '$DataDir'."
    exit 0
  }

  'start' {
    if (-not (Test-Path -LiteralPath $PgVersion)) {
      throw "Cluster not initialized at '$DataDir'. Run scripts/dev-postgres.ps1 -Action init first."
    }

    if (Test-ClusterRunning) {
      $clusterPid = Get-ClusterPid
      Write-Host "PostgreSQL cluster already running at '$DataDir' (PID: $clusterPid, 127.0.0.1:$Port)."
      exit 0
    }

    $portInUse = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if ($portInUse) {
      $owners = ($portInUse | Select-Object -ExpandProperty OwningProcess -Unique) -join ', '
      throw "Port $Port is already bound by another process (PID: $owners). Aborting start."
    }

    if (-not (Test-Path -LiteralPath $LogDir)) {
      New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
    }
    Write-Host "Starting isolated PostgreSQL 17 cluster on 127.0.0.1:$Port..."
    # Launch without -Wait because Windows Start-Process -Wait waits on detached postgres.exe children.
    $null = Start-Process -FilePath $PgCtl `
      -ArgumentList @('-D', "`"$DataDir`"", '-l', "`"$LogFile`"", '-s', 'start') `
      -WindowStyle Hidden

    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
      & $PgIsReady -h 127.0.0.1 -p $Port -U postgres *> $null
      if ($LASTEXITCODE -eq 0 -and (Test-ClusterRunning)) {
        $ready = $true
        break
      }
      Start-Sleep -Milliseconds 500
    }

    if (-not $ready) {
      $tail = if (Test-Path -LiteralPath $LogFile) { (Get-Content -LiteralPath $LogFile -Tail 20) -join "`n" } else { '(no log yet)' }
      throw "PostgreSQL did not become ready on 127.0.0.1:$Port within 15s. Recent log:`n$tail"
    }

    $clusterPid = Get-ClusterPid
    Write-Host "PostgreSQL 17 started cleanly (PID: $clusterPid, 127.0.0.1:$Port, log: $LogFile)."
    exit 0
  }

  'stop' {
    if (-not (Test-ClusterRunning)) {
      Write-Host "PostgreSQL cluster at '$DataDir' is already stopped."
      exit 0
    }

    Write-Host "Stopping isolated PostgreSQL 17 cluster at '$DataDir'..."
    & $PgCtl -D $DataDir -m fast -w -t 30 stop
    if ($LASTEXITCODE -ne 0) {
      throw "pg_ctl stop failed with exit code $LASTEXITCODE"
    }
    Write-Host "PostgreSQL 17 cluster stopped cleanly."
    exit 0
  }

  'status' {
    if (-not (Test-Path -LiteralPath $PgVersion)) {
      Write-Host "Status: NOT INITIALIZED ($DataDir)"
      exit 3
    }
    & $PgCtl -D $DataDir status
    $ctlExit = $LASTEXITCODE
    $clusterPid = Get-ClusterPid
    if ($ctlExit -eq 0) {
      Write-Host "PID: $clusterPid | Endpoint: 127.0.0.1:$Port"
      & $PgIsReady -h 127.0.0.1 -p $Port -U postgres
      exit $LASTEXITCODE
    }
    exit $ctlExit
  }
}
