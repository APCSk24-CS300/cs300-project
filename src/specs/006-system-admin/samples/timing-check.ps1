# Repeatable timing check for specs/006-system-admin (SC-003, SC-007). NOT RUN yet: it needs the Docker stack.
#
# Usage (PowerShell, from the repository root, with `docker compose up --build` running in src/):
#   $env:ADMIN_TOKEN = (cd src/server; node scripts/mint-dev-token.ts SEED-ADMIN)
#   ./src/specs/006-system-admin/samples/timing-check.ps1 [-BaseUrl http://localhost:8080/api/v1]
#
# It creates 500 NEW student accounts (emails timing.NNN@example.invalid) in the target database. Use a scratch database or
# delete those accounts afterwards; the script never deletes or truncates anything itself.
#
# Pass criteria: upload + review + confirm of 500 rows finish in seconds (SC-007: the whole administrator task < 5 minutes),
# and each of the four report operations answers in under 3 seconds (SC-003). Record the printed numbers in pr-notes.md.
param([string]$BaseUrl = "http://localhost:8080/api/v1", [int]$Rows = 500, [int]$Repeat = 10)

if (-not $env:ADMIN_TOKEN) { throw "Set ADMIN_TOKEN first (see the usage above)." }
$auth = @{ Authorization = "Bearer $($env:ADMIN_TOKEN)" }
$run = Get-Date -Format "yyMMddHHmmss"
$csv = Join-Path ([System.IO.Path]::GetTempPath()) "timing-users-$run.csv"

$lines = @("email,fullName,role,studentNumber,facultyId,phoneNumber")
for ($i = 1; $i -le $Rows; $i++) {
  $lines += ("timing.{0}.{1:D4}@example.invalid,Timing Student {1},student,{2},SEED-FAC-IT," -f $run, $i, (24000000 + $i))
}
Set-Content -Path $csv -Value $lines -Encoding utf8

function Measure-Ms([scriptblock]$Block) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $result = & $Block
  $sw.Stop()
  [pscustomobject]@{ Ms = [math]::Round($sw.Elapsed.TotalMilliseconds); Result = $result }
}

Write-Host "== Import of $Rows users =="
$upload = Measure-Ms { curl.exe -s -H "Authorization: Bearer $($env:ADMIN_TOKEN)" -F "resource=users" -F "file=@$csv;type=text/csv" "$BaseUrl/admin/imports" | ConvertFrom-Json }
$session = $upload.Result.data
Write-Host ("upload + validate : {0} ms ({1} valid, {2} invalid)" -f $upload.Ms, $session.validRows, $session.invalidRows)
$review = Measure-Ms { Invoke-RestMethod -Headers $auth -Uri "$BaseUrl/admin/imports/$($session.id)" }
Write-Host ("review (GET)      : {0} ms" -f $review.Ms)
$confirm = Measure-Ms { Invoke-RestMethod -Method Post -Headers $auth -Uri "$BaseUrl/admin/imports/$($session.id)/confirm" }
Write-Host ("confirm           : {0} ms" -f $confirm.Ms)

Write-Host "== Reports ($Repeat calls each, seeded data) =="
$worst = 0
foreach ($area in "overview", "activities", "registrations", "training-scores") {
  $times = 1..$Repeat | ForEach-Object { (Measure-Ms { Invoke-RestMethod -Headers $auth -Uri "$BaseUrl/admin/reports/$area" }).Ms }
  $max = ($times | Measure-Object -Maximum).Maximum
  $avg = [math]::Round(($times | Measure-Object -Average).Average)
  if ($max -gt $worst) { $worst = $max }
  Write-Host ("{0,-16}: avg {1} ms, max {2} ms" -f $area, $avg, $max)
}

Remove-Item $csv -ErrorAction SilentlyContinue
if ($worst -ge 3000) { Write-Host "FAIL: a report took 3 seconds or more (SC-003)"; exit 1 }
Write-Host "OK: every report answered in under 3 seconds"
