# מריץ את המשימה הביתית רק אם הקוד שהיא מריצה מאושר.
# הקובץ הזה ו-closure.ps1 מותקנים מחוץ לפרויקט (%LOCALAPPDATA%\tv-guide-runner) ו-Task Scheduler מריץ אותם משם,
# כך שקוד חדש מהמאגר לא יכול לשנות את הבדיקה עצמה. אישור קוד חדש: tools\home\trust.ps1 (ידני בלבד).
# כשהקוד לא מאושר: לא מריצים כלום, ודוחפים home-status.json כדי שהבקרה תתריע בטלגרם.
param([string]$Repo = "C:\Users\eladw\tv-guide")
$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$dir = Join-Path $env:LOCALAPPDATA "tv-guide-runner"
$trustFile = Join-Path $dir "trusted.json"
$log = Join-Path $dir "runner.log"
function Log($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm') $m" | Out-File $log -Append -Encoding utf8 }
. (Join-Path $dir "closure.ps1")

function Report($status, $files) {
  $p = Join-Path $Repo "home-status.json"
  $old = if (Test-Path $p) { Get-Content $p -Raw -Encoding utf8 } else { "" }
  $new = [ordered]@{ status = $status; files = @($files); commit = (& git rev-parse --short HEAD); at = (Get-Date).ToUniversalTime().ToString("s") + "Z" } | ConvertTo-Json -Compress
  if ($old -and ($old | ConvertFrom-Json).status -eq $status -and $status -eq "ok") { return }
  [IO.File]::WriteAllText($p, $new)
  & git add home-status.json 2>&1 | Out-Null
  & git commit -q -m "home: $status" 2>&1 | Out-Null
  & git pull -q --rebase 2>&1 | Out-Null
  & git push -q 2>&1 | Out-Null
  # דחיפה שנכשלה (30.11: אין רשת) השאירה קומיט מקומי, וכל בוקר אחריו נכשל ב-merge --ff-only. לא משאירים כלום: הריצה הבאה תדווח שוב
  if ($LASTEXITCODE -ne 0) {
    Log "push of home-status failed; realigned to origin/main"
    & git rebase --abort 2>&1 | Out-Null
    & git reset -q --hard origin/main 2>&1 | Out-Null
  }
}

Set-Location $Repo
# המחשב רק התעורר/התחבר: הרשת לפעמים עוד לא מוכנה (23.11, 26.11, 29.11: Could not resolve host). מחכים עד 5 דקות
$fetched = $false
for ($i = 0; $i -lt 10; $i++) {
  & git fetch -q origin main 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) { $fetched = $true; break }
  Start-Sleep -Seconds 30
}
if (-not $fetched) { Log "git fetch failed (no network?); not running"; exit 1 }
& git merge --ff-only -q origin/main 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  # התיקייה הזו רק למשימה (לא מפתחים בה): התפצלות = קומיט אוטומטי שלא נדחף. חוזרים ל-GitHub; בדיקת האישור למטה עדיין חלה על הקוד
  & git rebase --abort 2>&1 | Out-Null
  & git reset -q --hard origin/main 2>&1 | Out-Null
  if ((& git rev-parse HEAD) -ne (& git rev-parse origin/main)) { Log "git realign to origin/main failed; not running"; exit 1 }
  Log ("diverged from origin/main; realigned @ " + (& git rev-parse --short HEAD))
}

$files = Get-HomeFiles $Repo
$trusted = if (Test-Path $trustFile) { (Get-Content $trustFile -Raw -Encoding utf8 | ConvertFrom-Json).files } else { $null }
$bad = @()
foreach ($f in $files) {
  $p = Join-Path $Repo $f
  $h = if (Test-Path $p) { (Get-FileHash -Algorithm SHA256 $p).Hash } else { "missing" }
  $t = if ($trusted) { $trusted.$f } else { $null }
  if (-not $t -or $t -ne $h) { $bad += $f }
}
if ($bad.Count) {
  Log ("BLOCKED: needs approval: " + ($bad -join ", ") + " @ " + (& git rev-parse --short HEAD))
  Report "needs-approval" $bad
  exit 3
}
Log ("ok @ " + (& git rev-parse --short HEAD))
Report "ok" @()
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Repo "hot-local.ps1")
