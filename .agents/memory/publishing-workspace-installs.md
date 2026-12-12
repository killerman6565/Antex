---
name: Publishing workspace installs
description: Why a working artifact preview may still fail during publishing dependency installation
---

Publishing installs the full pnpm workspace before building artifacts, even when the user primarily publishes one product. A successful filtered install of the web and API packages is not evidence that publishing can install every dependency.

**Why:** The WMS preview ran after a filtered install, but its publish build failed while fetching a code-generation-only dependency in another workspace package through the package firewall.

**How to apply:** When diagnosing publish-install failures, inspect the failed build log and verify `pnpm install --frozen-lockfile` at the workspace root. Resolve blocked dependencies with safe upgrades rather than bypassing the firewall.