$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
  node scripts/export-web.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Build the web client with npm run build, then retry.' }
} finally { Pop-Location }
