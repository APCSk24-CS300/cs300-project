<#
  Times the manager reports and exports against the real server (spec 007, FR-053, SC-005, SC-011).
  Reports must answer in under 3 seconds and exports in under 5 seconds on the seed data. Not run by any test suite.

  Usage (server on :8080, seed data loaded):
    powershell -File src/specs/007-activity-management/samples/manager-report-timing.ps1
    powershell -File ... -BaseUrl http://localhost:8080/api/v1 -Email manager@example.com -Password 'DemoPassword123!' -From 2026-01-01 -To 2026-12-31
#>
param(
  [string]$BaseUrl = 'http://localhost:8080/api/v1',
  [string]$Email = 'manager@example.com',
  [string]$Password = 'DemoPassword123!',
  [string]$From = '2026-01-01',
  [string]$To = '2026-12-31'
)

$ErrorActionPreference = 'Stop'
$failed = $false

$login = Invoke-RestMethod -Method Post -Uri "$BaseUrl/auth/login" -ContentType 'application/json' -Body (@{ email = $Email; password = $Password } | ConvertTo-Json)
$token = $login.data.accessToken
if (-not $token) { throw 'Sign-in did not return an access token. Check the email and password, and that the server is running.' }
$headers = @{ Authorization = "Bearer $token" }

$orgs = (Invoke-RestMethod -Uri "$BaseUrl/manager/organizations" -Headers $headers).data.items
if (-not $orgs -or $orgs.Count -eq 0) { throw 'This manager belongs to no organization.' }
$org = $orgs[0].organizationId
Write-Host "Department $org ($($orgs[0].name)), $From to $To"

function Measure-Call([string]$label, [string]$path, [double]$limitSeconds) {
  $watch = [System.Diagnostics.Stopwatch]::StartNew()
  $response = Invoke-WebRequest -Uri "$BaseUrl$path" -Headers $headers -UseBasicParsing
  $watch.Stop()
  $seconds = [math]::Round($watch.Elapsed.TotalSeconds, 3)
  $ok = ($response.StatusCode -eq 200) -and ($seconds -lt $limitSeconds)
  $mark = if ($ok) { 'PASS' } else { 'FAIL' }
  Write-Host ("{0}  {1,-34} {2,7} s  (limit {3} s, {4} bytes)" -f $mark, $label, $seconds, $limitSeconds, $response.RawContentLength)
  if (-not $ok) { $script:failed = $true }
}

$query = "scope=department&organizationId=$org&from=$From&to=$To"
foreach ($area in 'activities', 'registrations', 'training-scores') {
  Measure-Call "report $area" "/manager/reports/${area}?$query" 3
}
foreach ($area in 'activities', 'registrations', 'training-scores') {
  foreach ($format in 'csv', 'pdf') {
    Measure-Call "export $area $format" "/manager/reports/${area}/export?${query}&format=$format" 5
  }
}

if ($failed) { Write-Host 'At least one call was too slow or failed.'; exit 1 }
Write-Host 'All calls within their limits.'
