<#
.SYNOPSIS
  One entry point for the local Atomicly database, test accounts and E2E runs.

.DESCRIPTION
  Run with no arguments for an interactive menu, or pass a command:

    setup            Start Docker Postgres, apply migrations, ensure dev@atomicly.local
    reset            Drop the Docker volume and run setup again (empty database)
    clean            Delete every row in the local database (asks to confirm unless -Force)
    up | down | logs Docker Postgres lifecycle
    migrate-dev      Create a migration (-MigrationName <name>)
    migrate-deploy   Apply pending migrations
    seed             Ensure the dev account exists (non-destructive)
    random-data      Demo users demo<n>@atomicly.local   [Users HabitsPerUser Days]
    fake-history     History users history<n>@atomicly.local [Users HabitsPerUser Days]
    accounts         list | create <email> <password> [name] | reset-password <email|--all> [password]
    e2e-prepare      setup + wipe the dev user's data so Playwright starts clean
    e2e              e2e-prepare, then `playwright test` with any extra args
    serve            setup, then `next dev` on :3000 with rate limiting off

  Every seeded account uses the password Atomicly1!.
  All commands refuse to touch anything but a local "atomicly" database.

.EXAMPLE
  .\scripts\local-db.ps1 random-data 5 8 45 -CleanFirst -Force
  .\scripts\local-db.ps1 accounts reset-password --all
  .\scripts\local-db.ps1 e2e e2e/todos.spec.ts --project=chromium
#>
param(
  [Parameter(Position = 0)]
  [ValidateSet("menu", "help", "up", "down", "logs", "setup", "reset", "clean", "migrate-dev", "migrate-deploy", "seed", "random-data", "fake-history", "accounts", "e2e-prepare", "e2e", "serve")]
  [string]$Action = "menu",

  # Everything after the command: seeder counts, accounts sub-command, or Playwright args.
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$Rest = @(),

  [string]$MigrationName = "local-change",
  [int]$Users = 3,
  [int]$HabitsPerUser = 5,
  [int]$Days = 30,
  [switch]$CleanFirst,
  [switch]$Force
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$SeedPassword = "Atomicly1!"

# Run an external tool from the repo root and fail loudly on a non-zero exit.
function Invoke-RepoCommand([string]$Executable, [string[]]$Arguments = @()) {
  Push-Location $RepoRoot
  try {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) {
      throw "Command failed with exit code ${LASTEXITCODE}: $Executable $($Arguments -join ' ')"
    }
  } finally {
    Pop-Location
  }
}

function Invoke-Tsx([string]$Script, [string[]]$Arguments = @()) {
  Invoke-RepoCommand "npx" (@("tsx", $Script) + $Arguments)
}

# Safety boundary: only ever mutate a database on this machine named "atomicly".
# The port is not pinned because local setups may remap 55432 (e.g. to 15432).
function Assert-LocalDatabaseUrl {
  $envFile = Join-Path $RepoRoot ".env"
  if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
      if ($_ -match '^\s*DATABASE_URL\s*=\s*"?([^"#]+)"?\s*$') { $env:DATABASE_URL = $Matches[1] }
    }
  }
  if ($env:NODE_ENV -eq "production") { throw "Refusing to run local database script with NODE_ENV=production." }
  if (-not $env:DATABASE_URL) { throw "DATABASE_URL is not set. Create .env from .env.example first." }
  if ($env:DATABASE_URL -notmatch "(localhost|127\.0\.0\.1):\d+/atomicly\b") {
    throw "Refusing to modify a non-local Atomicly database: $env:DATABASE_URL"
  }
}

function Start-LocalDatabase { Invoke-RepoCommand "docker" @("compose", "up", "-d", "--wait", "postgres") }

function Invoke-Setup {
  Start-LocalDatabase
  Assert-LocalDatabaseUrl
  Invoke-RepoCommand "npx" @("prisma", "migrate", "deploy")
  Invoke-Tsx "prisma/seed.ts"
}

# Truncate every application table (whatever the schema currently has) but keep
# the migration history, so the database stays migrated and ready to seed.
function Clear-LocalData {
  Assert-LocalDatabaseUrl
  if (-not $Force) {
    $answer = Read-Host "This deletes ALL local Atomicly data. Type CLEAN to continue"
    if ($answer -ne "CLEAN") { Write-Host "Cancelled."; return $false }
  }
  $sql = @"
DO `$`$ DECLARE tables text;
BEGIN
  SELECT string_agg(format('%I', tablename), ', ') INTO tables
  FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';
  IF tables IS NOT NULL THEN EXECUTE 'TRUNCATE ' || tables || ' RESTART IDENTITY CASCADE'; END IF;
END `$`$;
"@
  Push-Location $RepoRoot
  try {
    $sql | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d atomicly | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Failed to clean local database." }
  } finally {
    Pop-Location
  }
  return $true
}

# Shared runner for the two demo-data seeders; counts come from positional
# args (npm-friendly) or -Users/-HabitsPerUser/-Days.
function New-SeedData([string]$Script, [string]$EnvPrefix, [string[]]$Counts) {
  if ($Counts.Count -ge 1) { $script:Users = [int]$Counts[0] }
  if ($Counts.Count -ge 2) { $script:HabitsPerUser = [int]$Counts[1] }
  if ($Counts.Count -ge 3) { $script:Days = [int]$Counts[2] }

  Start-LocalDatabase
  Assert-LocalDatabaseUrl
  if ($CleanFirst) {
    if (-not (Clear-LocalData)) { return }
    Invoke-Tsx "prisma/seed.ts"
  }

  $vars = @{ "${EnvPrefix}_USERS" = $Users; "${EnvPrefix}_HABITS" = $HabitsPerUser; "${EnvPrefix}_DAYS" = $Days }
  try {
    $vars.GetEnumerator() | ForEach-Object { Set-Item "Env:$($_.Key)" ([string]$_.Value) }
    Invoke-Tsx $Script
  } finally {
    $vars.Keys | ForEach-Object { Remove-Item "Env:$_" -ErrorAction SilentlyContinue }
  }
}

function Invoke-Accounts([string[]]$Arguments) {
  Assert-LocalDatabaseUrl
  if ($Arguments.Count -eq 0) { $Arguments = @("list") }
  Invoke-Tsx "scripts/local/accounts.ts" $Arguments
}

# Fresh DB schema + a dev user with no leftover data from earlier runs.
function Invoke-E2ePrepare {
  Invoke-Setup
  Invoke-Tsx "prisma/reset-dev-data.ts"
}

# Runs a long-lived dev command with the in-memory rate limiter off, so repeated
# sign-ins during testing don't hit HTTP 429. Never used outside local dev.
function Invoke-WithoutRateLimit([string]$Executable, [string[]]$Arguments) {
  $listening = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
  if ($listening) {
    Write-Warning "Port 3000 is already in use (PID $($listening[0].OwningProcess)). Playwright reuses it, 'serve' cannot start; stop it if it is stale."
  }
  $env:RATE_LIMIT_DISABLED = "true"
  try {
    Invoke-RepoCommand $Executable $Arguments
  } finally {
    Remove-Item Env:\RATE_LIMIT_DISABLED -ErrorAction SilentlyContinue
  }
}

function Invoke-Serve {
  Invoke-Setup
  Invoke-Accounts @("list")
  Write-Host "Starting http://localhost:3000 (Ctrl+C to stop)..."
  Invoke-WithoutRateLimit "npx" @("next", "dev", "--port", "3000")
}

function Show-Help { Get-Help $PSCommandPath -Detailed | Out-Host }

function Read-Default([string]$Prompt, [string]$Default) {
  $value = Read-Host "$Prompt [$Default]"
  if ([string]::IsNullOrWhiteSpace($value)) { return $Default }
  return $value.Trim()
}

# Numbered menu for people who don't want to remember sub-commands. Each entry
# calls the same functions as the matching command.
function Show-Menu {
  $items = [ordered]@{
    "1"  = "Set up database + dev account"
    "2"  = "List accounts and passwords"
    "3"  = "Create an account"
    "4"  = "Reset a password"
    "5"  = "Add demo data (demo<n>@atomicly.local)"
    "6"  = "Add fake history (history<n>@atomicly.local)"
    "7"  = "Prepare for E2E (reset dev user)"
    "8"  = "Run Playwright E2E"
    "9"  = "Start app for manual testing"
    "10" = "Delete all local data"
    "11" = "Reset database (drop Docker volume)"
    "0"  = "Exit"
  }
  while ($true) {
    Write-Host "`nAtomicly local dev"
    $items.GetEnumerator() | ForEach-Object { Write-Host ("  {0,2}) {1}" -f $_.Key, $_.Value) }
    $choice = Read-Host "Choose"
    try {
      switch ($choice) {
        "0" { return }
        "1" { Invoke-Setup }
        "2" { Invoke-Accounts @("list") }
        "3" {
          $email = Read-Host "Email"
          Invoke-Accounts @("create", $email, (Read-Default "Password" $SeedPassword), (Read-Default "Name" "Local Tester"))
        }
        "4" { Invoke-Accounts @("reset-password", (Read-Default "Email or --all" "--all"), (Read-Default "New password" $SeedPassword)) }
        "5" { New-SeedData "scripts/local/seed-random-data.ts" "ATOMICLY_RANDOM" @((Read-Default "Users" "3"), (Read-Default "Habits per user" "5"), (Read-Default "Days" "30")) }
        "6" { New-SeedData "scripts/local/seed-fake-history.ts" "ATOMICLY_HISTORY" @((Read-Default "Users" "2"), (Read-Default "Habits per user" "7"), (Read-Default "Days" "90")) }
        "7" { Invoke-E2ePrepare }
        "8" {
          $extra = Read-Default "Playwright args (blank = whole suite)" ""
          Invoke-E2ePrepare
          Invoke-WithoutRateLimit "npx" (@("playwright", "test") + @($extra -split '\s+' | Where-Object { $_ }))
        }
        "9" { Invoke-Serve }
        "10" { [void](Clear-LocalData) }
        "11" { Invoke-RepoCommand "docker" @("compose", "down", "-v"); Invoke-Setup }
        default { Write-Host "Unknown option '$choice'." }
      }
    } catch {
      Write-Host "Error: $($_.Exception.Message)" -ForegroundColor Red
    }
  }
}

switch ($Action) {
  "menu" {
    if ([Console]::IsInputRedirected) { Show-Help } else { Show-Menu }
  }
  "help" { Show-Help }
  "up" { Start-LocalDatabase }
  "down" { Invoke-RepoCommand "docker" @("compose", "down") }
  "logs" { Invoke-RepoCommand "docker" @("compose", "logs", "-f", "postgres") }
  "setup" { Invoke-Setup }
  "reset" {
    Invoke-RepoCommand "docker" @("compose", "down", "-v")
    Invoke-Setup
  }
  "clean" { [void](Clear-LocalData) }
  "migrate-dev" {
    Start-LocalDatabase
    Assert-LocalDatabaseUrl
    Invoke-RepoCommand "npx" @("prisma", "migrate", "dev", "--name", $MigrationName)
  }
  "migrate-deploy" {
    Start-LocalDatabase
    Assert-LocalDatabaseUrl
    Invoke-RepoCommand "npx" @("prisma", "migrate", "deploy")
  }
  "seed" {
    Assert-LocalDatabaseUrl
    Invoke-Tsx "prisma/seed.ts"
  }
  "random-data" { New-SeedData "scripts/local/seed-random-data.ts" "ATOMICLY_RANDOM" $Rest }
  "fake-history" { New-SeedData "scripts/local/seed-fake-history.ts" "ATOMICLY_HISTORY" $Rest }
  "accounts" { Invoke-Accounts $Rest }
  "e2e-prepare" { Invoke-E2ePrepare }
  "e2e" {
    Invoke-E2ePrepare
    Invoke-WithoutRateLimit "npx" (@("playwright", "test") + $Rest)
  }
  "serve" { Invoke-Serve }
}
