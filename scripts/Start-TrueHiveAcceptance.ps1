param([switch]$VerifyOnly)

$ErrorActionPreference = 'Stop'
$candidate = (Resolve-Path (Join-Path $PSScriptRoot '..\..\ConnectHive1-integration-9')).Path
if ((git -C $candidate rev-parse HEAD) -ne '3fc880b5a75cd961b1d0e9472b300d2a208c33c2') {
    throw 'Unexpected acceptance candidate.'
}
$server = Join-Path $candidate 'server'
$client = Join-Path $candidate 'client'
foreach ($directory in $server, $client) {
    if (!(Test-Path (Join-Path $directory 'node_modules'))) { throw "Missing local dependencies in $directory." }
    if (Get-ChildItem $directory -Filter '.env*' -File | Where-Object Name -NotMatch '\.(example|sample|template)$') {
        throw "Unexpected environment file in $directory."
    }
}
$credentials = Join-Path $env:LOCALAPPDATA 'TrueHive-3fc880b-local-accounts.txt'
if (!(Test-Path -LiteralPath $credentials)) { throw 'The local synthetic accounts are missing.' }
$state = Join-Path $env:LOCALAPPDATA 'TrueHive\acceptance-3fc880b'
New-Item -ItemType Directory -Path $state -Force | Out-Null
function Test-Listener([int]$port) {
    [bool](Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
}
function Wait-Health([string]$url) {
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        try {
            $response = Invoke-RestMethod -Uri $url -TimeoutSec 5
            if ($response.status -eq 'ok') { return }
        } catch { }
        Start-Sleep -Milliseconds 450
    }
    throw "Health check failed at $url. See $state."
}
function Start-Node([string[]]$arguments, [string]$directory, [string]$name) {
    Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList $arguments -WorkingDirectory $directory `
        -WindowStyle Hidden -RedirectStandardOutput (Join-Path $state "$name.log") `
        -RedirectStandardError (Join-Path $state "$name-error.log") | Out-Null
}
$fixtureName = 'fixture-0859644836104d3d974db7c642df5be1'
$tools = Join-Path $env:TEMP 'truehive-security-db-tools'
if (!(Test-Listener 55475)) {
    if ($VerifyOnly) { throw 'The local PostgreSQL fixture is stopped.' }
    $data = Join-Path $tools $fixtureName
    $pgCtl = Join-Path $tools 'node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe'
    if (!(Test-Path $pgCtl) -or !(Test-Path (Join-Path $data 'PG_VERSION'))) { throw 'The local PostgreSQL fixture is missing.' }
    & $pgCtl start -D $data -l (Join-Path $state 'postgres.log') -o '-h 127.0.0.1 -p 55475' -w
    if ($LASTEXITCODE) { throw 'PostgreSQL startup failed.' }
}
$env:DATABASE_URL = 'postgresql://truehive73a@127.0.0.1:55475/truehive_73a_staging'
$env:PGOPTIONS = '-c search_path=owner_acceptance_3fc880b,public'
$env:P73A_LOCAL_POSTGRES = '1'
$env:NODE_ENV = 'development'
$env:CLIENT_URL = 'http://localhost:5199'
$env:PORT = '5000'
$env:BILLING_ENABLED = 'off'
$env:HIVE_LIVE_DEV = '0'
$env:VITE_HIVE_LIVE_DEV = '0'
$env:WAITLIST_ENABLED = 'off'
foreach ($key in 'RESEND_API_KEY','STRIPE_SECRET_KEY','LIVEKIT_URL','LIVEKIT_API_KEY','LIVEKIT_API_SECRET','CLOUDINARY_CLOUD_NAME','CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET','ANTHROPIC_API_KEY','SENTRY_DSN','SENTRY_AUTH_TOKEN','EXTRA_CLIENT_ORIGINS','VITE_API_URL') {
    [Environment]::SetEnvironmentVariable($key, '', 'Process')
}
Push-Location $server
try {
    @'
import assert from 'node:assert/strict';
import { pool } from './src/db/index.js';
import { checkSchema, getSchemaState } from './src/db/schemaGuard.js';
try {
  const {rows:[row]} = await pool.query("SELECT current_schema() AS schema, current_setting('data_directory') AS directory");
  assert.equal(row.schema, 'owner_acceptance_3fc880b');
  assert.ok(row.directory.replaceAll('\\','/').endsWith('/fixture-0859644836104d3d974db7c642df5be1'));
  assert.equal((await pool.query("SELECT 1 FROM hives WHERE hive_code='OWNER3FC'")).rowCount, 1);
  await checkSchema();
  assert.equal(getSchemaState().ok, true);
} finally { await pool.end(); }
'@ | node --input-type=module -
    if ($LASTEXITCODE) { throw 'Local fixture or active schema verification failed.' }
} finally { Pop-Location }
if (!(Test-Listener 5000)) {
    if ($VerifyOnly) { throw 'The local API is stopped.' }
    $env:JWT_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    Start-Node @('--import','./src/instrument.js','src/index.js') $server 'api'
}
Wait-Health 'http://127.0.0.1:5000/api/health'
if (!(Test-Listener 5199)) {
    if ($VerifyOnly) { throw 'The local frontend is stopped.' }
    Start-Node @('./node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5199','--strictPort') $client 'client'
}
Wait-Health 'http://127.0.0.1:5199/api/health'
Write-Host 'TrueHive acceptance: http://localhost:5199/login'
Write-Host "Local credentials: $credentials"
