# tools/set-gh-dispatch.ps1 – שומר ב-Vercel את הטוקן שמאפשר לשרת להפעיל את העדכון הלילי בשעה קבועה (רק אלעד מריץ).
# למה: ה-schedule של GitHub מאחר כל לילה ב-7–10 שעות. השרת (cron 02:xx UTC, calendar-server/api/_kick.js) מפעיל את update.yml בעצמו.
# לפני ההרצה: ליצור ב-GitHub טוקן (Fine-grained), רק למאגר tv-guide, הרשאה אחת: Actions = Read and write. להעתיק אותו (Ctrl+C).
# הסקריפט קורא את הטוקן מהלוח (לא מודפס, לא נשמר בקובץ), מוכיח אותו בהפעלה אמיתית אחת של העדכון, שומר ב-Vercel ומנקה את הלוח.
# הרצה: powershell -ExecutionPolicy Bypass -File C:\Users\eladw\tv-guide\tools\set-gh-dispatch.ps1   ואחריו deploy-server.ps1
$ErrorActionPreference = "Stop"
function Fail($m) { Write-Host "FAILED: $m" -ForegroundColor Red; exit 1 }
$t = ("" + (Get-Clipboard -Raw)).Trim()
if ($t -notmatch '^(github_pat_|ghp_)[A-Za-z0-9_]{30,}$') { Fail "בלוח אין טוקן של GitHub. להעתיק את הטוקן (מתחיל ב-github_pat_) ולהריץ שוב" }
$h = @{ Authorization = "Bearer $t"; Accept = "application/vnd.github+json"; "X-GitHub-Api-Version" = "2022-11-28"; "User-Agent" = "tv-guide-setup" }
try {
  Invoke-RestMethod -Method Post -Uri "https://api.github.com/repos/eladweiss-ops/tv-guide/actions/workflows/update.yml/dispatches" -Headers $h -Body '{"ref":"main"}' -ContentType "application/json" | Out-Null
} catch {
  $c = 0; try { $c = [int]$_.Exception.Response.StatusCode } catch {}
  if ($c -eq 401) { Fail "GitHub לא מכיר את הטוקן (401). אולי הועתק חלקית או שפג" }
  if ($c -eq 403 -or $c -eq 404) { Fail "לטוקן אין הרשאה ($c): צריך גישה למאגר tv-guide עם Actions = Read and write" }
  Fail "GitHub: $($_.Exception.Message)"
}
Write-Host "הטוקן עובד: עדכון של הלוח הופעל עכשיו (אפשר לראות ב-Actions)" -ForegroundColor Green
$repo = Split-Path -Parent $PSScriptRoot
Set-Location (Join-Path $repo "calendar-server")
# הערך כפרמטר ולא בצינור: PowerShell מוסיף ירידת שורה בסוף, ו-Vercel דוחה אותה
$o = cmd /c "npx vercel env add GH_DISPATCH_TOKEN production --sensitive --force --value $t 2>&1"
if ($LASTEXITCODE -ne 0) { Write-Host (($o -join "`n") -replace [regex]::Escape($t), "***"); Fail "Vercel env add" }
Set-Clipboard -Value " "
Write-Host "GH_DISPATCH_TOKEN OK (Vercel). הלוח נוקה. עכשיו להריץ deploy-server.ps1" -ForegroundColor Green
