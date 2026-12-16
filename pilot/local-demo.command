#!/bin/zsh
set -eu
cd "${0:A:h}"
root="${PWD:h}/.pilot-private/local"
if ! command -v node >/dev/null; then
  if [[ -s "$HOME/.nvm/nvm.sh" ]]; then source "$HOME/.nvm/nvm.sh"; fi
fi
if ! command -v node >/dev/null; then echo 'Нужен Node.js 22.23 или новее';exit 1;fi
if curl --silent --max-time 1 -o /dev/null http://127.0.0.1:18432/; then echo 'Локальный порт 18432 уже используется';exit 1;fi
node app.cjs "$root" 18432 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for n in {1..30}; do
  if curl --silent --fail --max-time 1 -o /dev/null http://127.0.0.1:18432/; then break; fi
  sleep .2
done
kill -0 "$pid"
link="http://127.0.0.1:18432/"
if [[ -f "$root/owner" ]] && [[ "$(sqlite3 "$root/pilot.db" 'SELECT count(*) FROM users WHERE coach IS NULL;')" == 0 ]]; then
 link="$link#$(cat "$root/owner")"
fi
open -a "Google Chrome" "$link"
echo 'Оставьте это окно открытым до завершения локальной проверки. Для остановки нажмите Ctrl+C.'
wait "$pid"
