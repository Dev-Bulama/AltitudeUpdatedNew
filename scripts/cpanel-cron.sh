#!/bin/bash
# The one cron job a cPanel host needs, every five minutes. It starts the
# shop's own job (planned emails, unpaid orders, payment checks, buyers' PDFs),
# then looks for a new version on GitHub.
#   bash scripts/cpanel-cron.sh setup [https://your-domain]   once, by hand
#   bash scripts/cpanel-cron.sh                               what cron runs
main() {
  local here keep secret address answer line now rest
  here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P) || exit 1; keep="$HOME/.altitude-cron"
  # The secret goes to curl on its input, so the server's process list never shows it.
  job() { printf 'header = "X-Cron-Secret: %s"\n' "$1" | curl -fsS -m 110 -K - "$2/cron/run"; }

  if [ "$1" = setup ]; then
    address=${2:-https://altitudewithin.com}; address=${address%/}
    read -rsp "Paste your CRON_SECRET, then press Enter (it stays hidden): " secret; echo
    secret=$(printf %s "$secret" | tr -d '[:space:]"\\')
    if ! answer=$(job "$secret" "$address"); then echo "Nothing was changed. The shop at $address did not accept that secret, or is not running."; exit 1; fi
    echo "Emails and payments: working. $answer"
    (umask 077; printf '%s\n%s\n' "$secret" "$address" > "$keep"); chmod 600 "$keep"
    command -v crontab > /dev/null || { echo "Add this in cPanel, Cron Jobs, every five minutes:"; echo "/bin/bash $here/cpanel-cron.sh"; exit 0; }
    line="*/5 * * * * /bin/bash $here/cpanel-cron.sh"; now=$(crontab -l 2>/dev/null)
    [ -n "$now" ] && printf '%s\n' "$now" > "$HOME/altitude-crontab-before.txt"
    # Only the shop's own earlier lines give way. Every other job stays.
    rest=$(printf '%s\n' "$now" | grep -vF -e "$here/cpanel-update.sh" -e "$here/cpanel-cron.sh" -e "$address/cron/run")
    printf '%s\n' "$rest" "$line" | sed '/./,$!d' | crontab - || { echo "The cron job could not be saved. Add it in cPanel, Cron Jobs, every five minutes:"; echo "/bin/bash $here/cpanel-cron.sh"; exit 1; }
    echo "Cron job: added, every five minutes."
    bash "$here/cpanel-update.sh" && echo "Updates: working."
    echo "All done. Nothing else to run."; exit 0
  fi

  [ -r "$keep" ] || { echo "Run this once first: bash $here/cpanel-cron.sh setup"; exit 1; }
  { read -r secret; read -r address; } < "$keep"
  job "$secret" "$address" > /dev/null
  bash "$here/cpanel-update.sh"
}
main "$@"; exit
