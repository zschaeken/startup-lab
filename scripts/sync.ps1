# Commit alles en push naar GitHub in een stap.
# Gebruik: .\scripts\sync.ps1 "docs: add first ideas"
param(
    [Parameter(Mandatory = $true)]
    [string]$Message
)

# Vanuit de repo-root werken, zodat het script overal vandaan werkt
Set-Location (Join-Path $PSScriptRoot "..")

# Eerst de laatste versie ophalen, anders faalt de push als je op een andere pc werkte.
# --autostash zet je openstaande wijzigingen tijdelijk opzij, anders weigert git de pull.
git pull --rebase --autostash
if ($LASTEXITCODE -ne 0) { Write-Host "Pull failed. Fix conflicts first."; exit 1 }

git add -A
git commit -m $Message
if ($LASTEXITCODE -ne 0) { Write-Host "Nothing committed (no changes, or REPORT.md not updated)."; exit 1 }

git push
if ($LASTEXITCODE -ne 0) { Write-Host "Push failed. Check your internet or GitHub login."; exit 1 }

Write-Host "Synced to GitHub."
