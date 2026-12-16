#!/bin/zsh
set -e
umask 077
cd "${0:A:h}"
root="${PWD:h}/.pilot-private/lr"
ip=$(ipconfig getifaddr en0 || true)
[[ "$ip" == 192.168.0.* ]] || { echo 'Подключите Mac к домашнему Wi-Fi'; exit 1; }
if [[ -s "$HOME/.nvm/nvm.sh" ]]; then source "$HOME/.nvm/nvm.sh"; fi
if ! command -v node >/dev/null; then echo 'Нужен Node.js 22.23 или новее'; exit 1; fi
mac=http://127.0.0.1:18431/
phone="http://$ip:18431/"
check_page() { curl --noproxy '*' -fs --max-time 2 "$1" | grep -qi 'ТЕМП'; }
open_coach() {
  local url="$mac"
  if [[ -s "$root/owner" && -s "$root/pilot.db" ]] &&
     [[ "$(/usr/bin/sqlite3 -readonly "$root/pilot.db" 'SELECT count(*) FROM users WHERE coach IS NULL;')" == 0 ]]; then
    url="$mac#$(cat "$root/owner")"
  fi
  open -a 'Google Chrome' "$url"
}
echo 'Только тестовые данные и отдельные пароли. В домашней сети используется HTTP.'
echo 'Резервная копия и проверка восстановления — см. OPERATIONS.md.'
if check_page "$mac" && check_page "$phone"; then
  echo "ТЕМП уже запущен. Для телефона $phone"
  open_coach
  exit
fi
node app.cjs "$root" 18431 0 "$ip" &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for n in {1..150}; do
  sleep .2
  kill -0 "$pid"
  if check_page "$mac" && check_page "$phone"; then
    echo "Телефон в домашней сети — $phone"
    echo 'Оставьте окно открытым. Для остановки нажмите Ctrl+C.'
    open_coach
    wait "$pid"
    exit
  fi
done
echo 'Не удалось запустить ТЕМП'
exit 1
