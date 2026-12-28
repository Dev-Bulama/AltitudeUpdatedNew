#!/bin/bash
# Automatic updates on cPanel. A cron job runs this every five minutes. When
# GitHub has something new it is downloaded, its packages installed if they
# changed, and started once on a spare port. Only then is the shop restarted.
# An update that will not start is put back, and not tried again.
# What happened is written to altitude-update.log in the home folder.
main() {
  cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1
  local app name log git_dir bin old new
  app=$(pwd -P); name=$(basename "$app"); log="$HOME/altitude-update.log"; git_dir=$(git rev-parse --absolute-git-dir) || exit 1
  say() { echo "$(date -u '+%Y-%m-%d %H:%M UTC') $*" >> "$log"; }
  # One at a time. A lock left by a killed run is ignored after 30 minutes.
  find "$git_dir/updating" -maxdepth 0 -mmin +30 -exec rmdir {} \; 2>/dev/null
  mkdir "$git_dir/updating" 2>/dev/null || exit 0
  trap "rmdir '$git_dir/updating'" EXIT

  bin=$(ls -d "$HOME/nodevenv/$name"/*/bin 2>/dev/null | sort -V | tail -1)
  [ -n "$bin" ] && export PATH="$bin:$PATH"
  command -v node > /dev/null || { say "Stopped: Node was not found."; exit 1; }

  git fetch -q origin 2>> "$log" || { say "GitHub did not answer. Trying again next time."; exit 1; }
  old=$(git rev-parse HEAD); new=$(git rev-parse '@{upstream}') || exit 1
  [ "$old" = "$new" ] && exit 0
  [ "$(cat "$git_dir/refused-update" 2>/dev/null)" = "$new" ] && exit 0

  refuse() { echo "$new" > "$git_dir/refused-update"; say "$1 The shop keeps running the version before it."; exit 1; }
  packages() { git diff --quiet "$1" "$2" -- package.json package-lock.json || npm install --omit=dev --no-audit --no-fund >> "$log" 2>&1; }
  # The install step can rewrite this file. It is the only one put back.
  git checkout -q -- package-lock.json
  git merge -q --ff-only "$new" 2>> "$log" || refuse "Not updated: files here were changed by hand."
  undo() { git checkout -q -- package-lock.json; git reset -q --keep "$old"; packages "$new" "$old"; }
  packages "$old" "$new" || { undo; refuse "Not updated: the packages would not install."; }
  # A trial start, away from the real database.
  if ! PORT=0 DB_HOST='' timeout 20 node server.js 2>&1 | tee -a "$log" | grep -q 'is listening'; then undo; refuse "Not updated: the new version would not start."; fi

  mkdir -p tmp && touch tmp/restart.txt
  say "Updated to $(git log -1 --format='%h %s')"
}
main "$@"; exit
