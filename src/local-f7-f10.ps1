[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateSet('Reuse', 'Isolated', 'HandbookDemo')]
    [string]$Mode,

    [Parameter(Mandatory)]
    [ValidateSet('Configure', 'Bootstrap', 'Start', 'Stop', 'Status', 'Verify', 'Server', 'Client')]
    [string]$Action,

    [string]$ConfigurationSource
)

$ErrorActionPreference = 'Stop'
$handbookDemo = $Mode -eq 'HandbookDemo'
$project = 'myhcmus-f7-f10-local'
$port = '15432'
$backendPort = '18080'
$clientPort = '13000'
$dbEnvName = 'db/.env.db01-bootstrap'
if ($handbookDemo) {
    $project = 'myhcmus-f7-f10-d35-demo'
    $port = '15436'
    $backendPort = '18086'
    $clientPort = '13006'
    $dbEnvName = 'db/.env.d35-handbook'
} elseif ($Mode -eq 'Isolated') {
    $project = 'myhcmus-f7-f10-db01-bootstrap'
    $port = '15433'
}
$container = "$project-db-1"
$volume = "${project}_postgres"
$dbEnv = Join-Path $PSScriptRoot $dbEnvName
$serverEnv = Join-Path $PSScriptRoot 'server/.env'
if ($handbookDemo) { $serverEnv = Join-Path $PSScriptRoot 'server/.env.d35-handbook' }
elseif ($Mode -eq 'Isolated') { $serverEnv = Join-Path $PSScriptRoot 'server/.env.db01-bootstrap' }
$clientEnv = Join-Path $PSScriptRoot 'client/.env.local'

$serverSettings = [ordered]@{
    DB_HOST = '127.0.0.1'; DB_PORT = $port; DB_NAME = 'myHCMUS'; DB_USER = 'app_runtime'; DB_SSL = 'false'
    AI_DB_HOST = '127.0.0.1'; AI_DB_PORT = $port; AI_DB_NAME = 'myHCMUS'; AI_DB_USER = 'ai_gateway'; AI_DB_SSL = 'false'
    PORT = $backendPort
}
$clientSettings = [ordered]@{
    NEXT_PUBLIC_API_MODE = 'real'; NEXT_PUBLIC_API_BASE_URL = '/api/backend'
    BACKEND_API_URL = 'http://127.0.0.1:18080/api/v1'; ALLOW_DEV_BACKEND_TOKEN = 'false'
}

function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with code $LASTEXITCODE" }
}

function New-Secret {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
}

function Read-LocalEnv([string]$Path) {
    $values = @{}
    foreach ($line in Get-Content -LiteralPath $Path) {
        if ($line -match '^\s*(?:#.*)?$') { continue }
        if ($line -cnotmatch '^([A-Z][A-Z0-9_]*)=(.*)$' -or $values.ContainsKey($Matches[1])) {
            throw "Expected unique, unquoted KEY=value entries in $Path"
        }
        $values[$Matches[1]] = $Matches[2]
    }
    return $values
}

function Write-LocalEnv([string]$Path, $Settings) {
    $stream = [IO.File]::Open($Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
    try {
        $writer = New-Object IO.StreamWriter($stream)
        try { foreach ($key in $Settings.Keys) { $writer.WriteLine("$key=$($Settings[$key])") } }
        finally { $writer.Dispose() }
    } finally { $stream.Dispose() }
}

function Confirm-Settings($Values, $Expected) {
    foreach ($key in $Expected.Keys) {
        if ($Values[$key] -cne $Expected[$key]) { throw "Unexpected local setting $key" }
    }
}

function Confirm-ServerSettings($Values) {
    Confirm-Settings $Values $serverSettings
    if ($Values.D3_SCORING_SCOPE_KEY -cnotmatch '^[a-fA-F0-9]{64}$') { throw 'Missing or invalid D3_SCORING_SCOPE_KEY; use the key already provisioned for this database.' }
    foreach ($key in @('DB_PASSWORD', 'AI_DB_PASSWORD', 'JWT_SECRET', 'AI_HISTORY_SECRET')) {
        if ($Values[$key] -cnotmatch '^[A-Za-z0-9._~+/-]+={0,2}$') { throw "Missing or unsupported local setting $key" }
    }
}

function Initialize-ClientEnv {
    if (Test-Path -LiteralPath $clientEnv) { Confirm-Settings (Read-LocalEnv $clientEnv) $clientSettings }
    else { Write-LocalEnv $clientEnv $clientSettings }
}

function Confirm-LocalDocker {
    if ($env:DOCKER_HOST -or $env:DOCKER_CONTEXT) { throw 'Use a selected local Docker context without DOCKER_HOST or DOCKER_CONTEXT overrides.' }
    $endpoint = Invoke-Checked docker @('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}')
    if ($endpoint -notmatch '^(npipe:////\./pipe/[^/?]+|unix:///[^?]+\.sock)$') {
        throw 'The selected Docker endpoint is not a local socket.'
    }
}

function Confirm-Container {
    $owner = Invoke-Checked docker @('inspect', '--type', 'container', '--format', '{{json .Config.Labels}}', $container) | ConvertFrom-Json
    $mount = @(Invoke-Checked docker @('inspect', '--type', 'container', '--format', '{{json .Mounts}}', $container) |
        ConvertFrom-Json | ForEach-Object { $_ } | Where-Object Destination -eq '/var/lib/postgresql')
    $bindings = Invoke-Checked docker @('inspect', '--type', 'container', '--format', '{{json .HostConfig.PortBindings}}', $container) | ConvertFrom-Json
    $binding = @($bindings.'5432/tcp')
    $volumeOwner = Invoke-Checked docker @('volume', 'inspect', '--format', '{{json .Labels}}', $volume) | ConvertFrom-Json
    if ($owner.'com.docker.compose.project' -cne $project -or $owner.'com.docker.compose.service' -cne 'db' -or
        $mount.Count -ne 1 -or $mount[0].Type -cne 'volume' -or $mount[0].Name -cne $volume -or
        @($bindings.PSObject.Properties).Count -ne 1 -or $binding.Count -ne 1 -or
        $binding[0].HostIp -cne '127.0.0.1' -or $binding[0].HostPort -cne $port -or
        $volumeOwner.'com.docker.compose.project' -cne $project -or $volumeOwner.'com.docker.compose.volume' -cne 'postgres') {
        throw 'Unexpected local container ownership, PostgreSQL volume, or port binding.'
    }
    $users = @(Invoke-Checked docker @('ps', '-a', '--filter', "volume=$volume", '--format', '{{.Names}}'))
    if ($users.Count -ne 1 -or $users[0] -cne $container) { throw 'The volume does not have exactly one owning container.' }
}

function Confirm-Ledger {
    $planFiles = @(1..19 | ForEach-Object { Join-Path $PSScriptRoot "db/migration-plan-v$_.tsv" })
    $plan = @(Get-Content -LiteralPath $planFiles | ForEach-Object {
        if ($_ -cnotmatch '^([0-9]{3}_[a-z0-9_]+)\|(base|core|ai|superseded|profile|extension)\|(both|f7|dev|new)\|([0-9a-f]{64})$') {
            throw 'Invalid numbered migration artifact in the worktree.'
        }
        [pscustomobject]@{ Name = $Matches[1]; Phase = $Matches[2]; Origin = $Matches[3]; Hash = $Matches[4] }
    })
    $folder = Join-Path $PSScriptRoot 'db/migrations'
    $files = @(Get-ChildItem -LiteralPath $folder -File -Filter '*.sql' | Select-Object -ExpandProperty BaseName)
    if (!$plan.Count -or (Compare-Object -CaseSensitive $plan.Name $files)) {
        throw 'The numbered artifact inventory differs from the release plan.'
    }
    $hash = [Security.Cryptography.SHA256]::Create()
    try {
        foreach ($item in $plan) {
            $sql = [IO.File]::ReadAllText((Join-Path $folder ($item.Name + '.sql'))).Replace("`r`n", "`n")
            $actualHash = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($sql))).Replace('-', '').ToLowerInvariant()
            if ($actualHash -cne $item.Hash) { throw "Numbered artifact checksum mismatch for $($item.Name)." }
        }
    } finally { $hash.Dispose() }

    $query = @'
SELECT to_regclass('public.numbered_migration_plans') IS NOT NULL AS has_plan \gset
\if :has_plan
SELECT jsonb_build_object('origin', origin, 'completed', completed_at IS NOT NULL, 'ai', ai_enabled,
  'dispositions', dispositions, 'applied', (SELECT jsonb_agg(name ORDER BY name) FROM public.schema_migrations),
  'restricted', current_database() = 'myHCMUS' AND current_user = 'postgres' AND inet_server_addr() IS NULL
    AND EXISTS (SELECT FROM pg_roles r WHERE rolname = 'app_runtime' AND rolcanlogin
      AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE roleid = r.oid OR member = r.oid))
    AND NOT has_table_privilege('app_runtime', 'public.schema_migrations', 'SELECT')
    AND NOT has_table_privilege('app_runtime', 'public.numbered_migration_plans', 'SELECT'),
  'private_rls', (SELECT count(*)=2 FROM pg_class WHERE relnamespace = 'public'::regnamespace
    AND relname IN ('TrainingPolicyEvidence','TrainingAssessmentContext') AND relrowsecurity))
FROM public.numbered_migration_plans WHERE version = 'd3.2-v19';
\endif
'@
    $result = @($query | docker exec -i $container psql -XAt -v ON_ERROR_STOP=1 -U postgres -d myHCMUS)
    if ($LASTEXITCODE -ne 0 -or $result.Count -ne 1) {
        throw 'No completed numbered d3.2-v19 plan was found on the selected database.'
    }
    $receipt = $result[0] | ConvertFrom-Json
    if (!$receipt.completed -or !$receipt.restricted -or !$receipt.ai -or
        $receipt.origin -cnotin @('fresh', 'f7', 'dev') -or ($Mode -ne 'Reuse' -and $receipt.origin -cne 'fresh')) {
        throw 'Unexpected numbered plan, database or restricted runtime role.'
    }
    $required = @($plan | Where-Object {
        $_.Phase -in @('base', 'core', 'ai', 'extension') -or ($receipt.origin -eq 'dev' -and $_.Origin -eq 'dev')
    } | Select-Object -ExpandProperty Name)
    if (Compare-Object -CaseSensitive $required $receipt.applied) { throw 'The applied ledger has missing or unexpected entries.' }
    $skipped = @($plan | Where-Object { $_.Name -cnotin $required })
    if (@($receipt.dispositions.PSObject.Properties).Count -ne $skipped.Count) {
        throw 'The migration dispositions do not match the plan.'
    }
    foreach ($item in $skipped) {
        $status = if ($item.Phase -eq 'superseded') { 'superseded' } else { 'profile_excluded' }
        if ($receipt.dispositions.PSObject.Properties[$item.Name].Value -cne $status) {
            throw "Unexpected migration disposition for $($item.Name)."
        }
    }
    Write-Output "myHCMUS at 127.0.0.1:$port has $($required.Count) applied entries under the $($receipt.origin) d3.2-v19 plan and a restricted app_runtime role."
    if (!$receipt.private_rls) { throw 'Private scoring RLS is required by v19.' }
}

function Invoke-Application([string]$Directory, $Settings, [string[]]$Arguments) {
    $original = @{}
    Push-Location -LiteralPath (Join-Path $PSScriptRoot $Directory)
    try {
        foreach ($key in $Settings.Keys) {
            $original[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
            [Environment]::SetEnvironmentVariable($key, $Settings[$key], 'Process')
        }
        $npm = if ([IO.Path]::DirectorySeparatorChar -eq '\') { 'npm.cmd' } else { 'npm' }
        Invoke-Checked $npm $Arguments
    } finally {
        foreach ($key in $original.Keys) { [Environment]::SetEnvironmentVariable($key, $original[$key], 'Process') }
        Pop-Location
    }
}

function Confirm-HandbookDemoBinding {
    $query = @'
SELECT count(*) = 1 FROM public."SemesterTrainingPolicy" p JOIN public."Semester" s USING (semester_id)
WHERE semester_id=20261 AND policy_key='hcmus-1028-2020-handbook-v1'
  AND interpretation_revision='training-policy-config-v1' AND initialized_current
  AND (statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN s.starts_at AND s.ends_at;
'@
    $binding = @($query | docker exec -i $container psql -XAt -v ON_ERROR_STOP=1 -U postgres -d myHCMUS)
    if ($LASTEXITCODE -ne 0 -or $binding.Count -ne 1 -or $binding[0] -cne 't') {
        throw 'The handbook demo requires an approved current binding for semester 20261.'
    }
    Write-Output 'Semester 20261 has the approved handbook binding.'
}

function Initialize-HandbookDemoServer {
    $credentials = Read-LocalEnv $dbEnv
    $settings = @{} + $serverSettings
    $settings.DB_PASSWORD = $credentials.F7_F10_RUNTIME_PASSWORD
    $settings.AI_DB_PASSWORD = $credentials.F7_F10_AI_PASSWORD
    $settings.PHASE_C_PUBLISHER_ENABLED = 'true'
    $settings.PHASE_C_REQUESTS_ENABLED = 'true'
    $settings.D3_SCORING_SCOPE_KEY = $credentials.D3_SCORING_SCOPE_KEY
    foreach ($key in @('DB_PASSWORD','AI_DB_PASSWORD','D3_SCORING_SCOPE_KEY')) {
        if ($settings[$key] -cnotmatch '^[a-f0-9]{64}$') { throw "Invalid handbook demo setting $key." }
    }
    $query = @'
SELECT organization_id FROM public."Organization" WHERE type='student_affairs_office' AND is_active;
'@
    $office = @($query | docker exec -i $container psql -XAt -v ON_ERROR_STOP=1 -U postgres -d myHCMUS)
    if ($LASTEXITCODE -ne 0 -or $office.Count -ne 1 -or $office[0] -cnotmatch '^[1-9][0-9]*$') {
        throw 'Expected one active Student Affairs Office.'
    }
    $settings.STUDENT_AFFAIRS_OFFICE_ID = $office[0]
    if (Test-Path -LiteralPath $serverEnv) {
        $existingSettings = Read-LocalEnv $serverEnv
        Confirm-ServerSettings $existingSettings
        Confirm-Settings $existingSettings $settings
    } else {
        $settings.JWT_SECRET = New-Secret
        $settings.AI_HISTORY_SECRET = New-Secret
        Write-LocalEnv $serverEnv $settings
    }
}

if ($Action -eq 'Configure') {
    if ($handbookDemo) {
        if ($ConfigurationSource) { throw 'Use the handbook demo credentials created by Bootstrap.' }
        Confirm-LocalDocker
        Confirm-Container
        Confirm-Ledger
        Initialize-HandbookDemoServer
        Initialize-ClientEnv
        return
    }
    if ($Mode -ne 'Reuse') { throw 'Isolated mode creates its configuration during Bootstrap.' }
    if ($ConfigurationSource) {
        $source = Read-LocalEnv $ConfigurationSource
        Confirm-ServerSettings $source
        $settings = @{} + $serverSettings
        foreach ($key in @('DB_PASSWORD', 'AI_DB_PASSWORD', 'JWT_SECRET', 'AI_HISTORY_SECRET', 'D3_SCORING_SCOPE_KEY')) { $settings[$key] = $source[$key] }
        foreach ($key in @('STUDENT_AFFAIRS_OFFICE_ID','PHASE_C_PUBLISHER_ENABLED','PHASE_C_REQUESTS_ENABLED','PHASE_C_APPROVED_POLICIES')) {
            if ($source.ContainsKey($key)) { $settings[$key] = $source[$key] }
        }
        Write-LocalEnv $serverEnv $settings
    } else { Confirm-ServerSettings (Read-LocalEnv $serverEnv) }
    Initialize-ClientEnv
    return
}
if ($ConfigurationSource) { throw 'ConfigurationSource is only used by Reuse Configure.' }

if ($Action -eq 'Server') {
    $settings = Read-LocalEnv $serverEnv
    Confirm-ServerSettings $settings
    $settings.DOTENV_CONFIG_PATH = $serverEnv
    $arguments = if ($handbookDemo) { @('run', 'start:handbook-demo') } else { @('start') }
    Invoke-Application 'server' $settings $arguments
    return
}
if ($Action -eq 'Client') {
    $settings = Read-LocalEnv $clientEnv
    Confirm-Settings $settings $clientSettings
    if ($handbookDemo) { $settings.BACKEND_API_URL = "http://127.0.0.1:$backendPort/api/v1" }
    Invoke-Application 'client' $settings @('run', 'dev', '--', '--hostname', '127.0.0.1', '--port', $clientPort)
    return
}

Confirm-LocalDocker
if ($Action -eq 'Bootstrap') {
    if ($Mode -eq 'Reuse') { throw 'Bootstrap requires Isolated or HandbookDemo mode.' }
    $volumes = @(Invoke-Checked docker @('volume', 'ls', '--format', '{{.Name}}'))
    $projects = @(Invoke-Checked docker @('ps', '-a', '--filter', "label=com.docker.compose.project=$project", '--format', '{{.Names}}'))
    if ($volume -in $volumes -or $projects.Count) { throw 'The isolated project already exists. Use Start or Verify for that mode.' }
    Initialize-ClientEnv
    if (!(Test-Path -LiteralPath $dbEnv)) {
        $newCredentials = [ordered]@{
            POSTGRES_USER = 'postgres'; POSTGRES_PASSWORD = New-Secret
            F7_F10_RUNTIME_PASSWORD = New-Secret; F7_F10_AI_PASSWORD = New-Secret
            D3_SCORING_SCOPE_KEY = New-Secret
        }
        Write-LocalEnv $dbEnv $newCredentials
    }
    $credentials = Read-LocalEnv $dbEnv
    Confirm-Settings $credentials @{ POSTGRES_USER = 'postgres' }
    $passwordKeys = @('POSTGRES_PASSWORD', 'F7_F10_RUNTIME_PASSWORD', 'F7_F10_AI_PASSWORD', 'D3_SCORING_SCOPE_KEY')
    foreach ($key in $passwordKeys) {
        if ($credentials[$key] -cnotmatch '^[a-f0-9]{64}$') { throw "Invalid isolated setting $key" }
    }
    $settings = @{} + $serverSettings
    $settings.DB_PASSWORD = $credentials.F7_F10_RUNTIME_PASSWORD
    $settings.AI_DB_PASSWORD = $credentials.F7_F10_AI_PASSWORD
    $settings.D3_SCORING_SCOPE_KEY = $credentials.D3_SCORING_SCOPE_KEY
    $composeEnvironment = @{
        F7_F10_DB_ENV_FILE = $dbEnvName
        F7_F10_DB_PORT = $port
        F7_F10_WITHOUT_LEGACY_SCORE_FIXTURES = ([string]$handbookDemo).ToLowerInvariant()
    }
    $previousComposeEnvironment = @{}
    try {
        foreach ($key in $composeEnvironment.Keys) {
            $previousComposeEnvironment[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
            [Environment]::SetEnvironmentVariable($key, $composeEnvironment[$key], 'Process')
        }
        Invoke-Checked docker @('compose', '--project-name', $project, '--project-directory', $PSScriptRoot,
            '--env-file', $dbEnv, '-f', (Join-Path $PSScriptRoot 'docker-compose.f7-f10-local.yml'), 'up', '-d', '--no-recreate', '--wait', 'db')
    } finally {
        foreach ($key in $previousComposeEnvironment.Keys) {
            [Environment]::SetEnvironmentVariable($key, $previousComposeEnvironment[$key], 'Process')
        }
    }
    Confirm-Container
    Confirm-Ledger
    # Fresh owned volume only. Never rotate an existing database key.
    Invoke-Checked docker @('exec','-e',"D3_SCORING_SCOPE_KEY=$($credentials.D3_SCORING_SCOPE_KEY)",$container,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d','myHCMUS','-f','/myhcmus-db/configure-scoring-scope.sql')
    if ($handbookDemo) {
        Initialize-HandbookDemoServer
        return
    }
    if (Test-Path -LiteralPath $serverEnv) {
        $existingSettings = Read-LocalEnv $serverEnv
        Confirm-ServerSettings $existingSettings
        Confirm-Settings $existingSettings $settings
    } else {
        $settings.JWT_SECRET = New-Secret
        $settings.AI_HISTORY_SECRET = New-Secret
        Write-LocalEnv $serverEnv $settings
    }
    return
}

Confirm-Container
switch ($Action) {
    'Start' { Invoke-Checked docker @('start', $container) }
    'Stop' { Invoke-Checked docker @('stop', $container) }
    'Status' { Invoke-Checked docker @('ps', '-a', '--filter', "name=^/$container$", '--format', '{{.Names}} {{.Status}} {{.Ports}}') }
    'Verify' {
        Confirm-Ledger
        if ($handbookDemo) { Confirm-HandbookDemoBinding }
    }
}
