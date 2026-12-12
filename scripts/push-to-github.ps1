# Run in PowerShell inside the project folder:  .\scripts\push-to-github.ps1
# Sends the branch you are on to the branch Replit takes from (demo-update for the BMA demo) and checks GitHub and your computer match.
param([string]$To = "demo-update")
$ErrorActionPreference = "Stop"
$branch = (git rev-parse --abbrev-ref HEAD).Trim()
$dirty = git status --porcelain --untracked-files=no
if ($dirty) {
  Write-Host "There are changes that are not committed yet. Commit them first:" -ForegroundColor Yellow
  $dirty
  exit 1
}
Write-Host "Pushing $branch to GitHub $To ..."
git push origin "${branch}:${To}"
git fetch origin
$mine = (git rev-parse HEAD).Trim()
$theirs = (git rev-parse "origin/$To").Trim()
if ($mine -eq $theirs) {
  Write-Host ""
  Write-Host "GitHub $To matches your computer: $mine" -ForegroundColor Green
  Write-Host "Next, in the Replit Shell run:  bash scripts/replit-pull.sh"
  Write-Host "Then press Republish."
} else {
  Write-Host "GitHub $To is NOT the same as your computer. Stop and send the lines above." -ForegroundColor Red
  Write-Host "Your computer: $mine"
  Write-Host "GitHub ${To}:   $theirs"
  exit 1
}