#!/usr/bin/env bash
# Run in the Replit Shell after pushing from your computer:  bash scripts/replit-pull.sh
# Makes Replit identical to the same branch on GitHub, installs anything new and builds the front end, so a build error shows here
# before you press Republish. Anything that existed only in Replit is kept in the branch backup-before-pull.
set -e
BRANCH=$(git rev-parse --abbrev-ref HEAD)
git fetch origin
git branch -f backup-before-pull 2>/dev/null || git branch -f backup-before-pull2
git reset --hard "origin/$BRANCH"
pnpm install
pnpm --filter @workspace/fabric-wms build
echo
git log --oneline -3
echo "Replit ($BRANCH) is now at: $(git rev-parse HEAD)"
echo "It must match the code printed by the push on your computer. If the build above failed, do not Republish."