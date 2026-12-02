#!/usr/bin/env bash
# Promote an already unpacked Moyu release on this systemd installation.
# Run as the host operator: bash activate-release.sh RELEASE_DIR_NAME PREVIOUS_DIR_NAME
set -euo pipefail
umask 077
base=/opt/moyu
next=${1:?new release required}
old=${2:?expected previous release required}
for name in "$next" "$old"; do [[ "$name" =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9a-f]{12}$ ]]; done
[[ "$next" != "$old" ]]
grep -Fxq 'moyu.public.114.215.255.8.v1' "$base/.public-moyu-deploy"
exec 9>"$base/.upgrade.lock"
flock -n 9
[[ "$(readlink "$base/current")" == "releases/$old" ]]
[[ -s "$base/releases/$next/start.mjs" && -s "$base/releases/$next/dist/index.html" ]]
sha=$(cat "$base/releases/$next/.release-sha256")
[[ "$sha" =~ ^[0-9a-f]{64}$ && "${sha:0:12}" == "${next##*-}" ]]
systemctl is-active --quiet moyu.service
backup="$base/deploy-backups/$next/office-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
install -d -m 0700 "$(dirname "$backup")"
python3 - "$backup" <<'PY'
import sqlite3,sys
from pathlib import Path
dst=Path(sys.argv[1])
assert not dst.exists()
src=sqlite3.connect('file:/var/lib/moyu/office.sqlite?mode=ro',uri=True)
out=sqlite3.connect(dst)
try:
    src.backup(out)
    assert out.execute('pragma quick_check').fetchone()[0]=='ok'
finally:
    out.close(); src.close()
PY
tmp="$base/.current-moyu-$$"
trap 'rm -f -- "$tmp"' EXIT
switch_to() { ln -s "releases/$1" "$tmp"; mv -Tf -- "$tmp" "$base/current"; }
health() {
  for n in $(seq 1 40); do
    if systemctl is-active --quiet moyu.service &&
       curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:18474/api/health 2>/dev/null | grep -Fq '"ok":true'; then return 0; fi
    sleep .25
  done
  return 1
}
switch_to "$next"
if systemctl restart moyu.service && health; then
  printf 'Active release %s; persistent SQLite backup %s\n' "$next" "$backup"
else
  switch_to "$old"
  systemctl restart moyu.service
  health
  echo "Activation failed; restored $old without overwriting live player data." >&2
  exit 1
fi
