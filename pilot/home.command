#!/bin/zsh
set -e
cd "${0:A:h}"
root="${PWD:h}/.pilot-private/lr"
[[ -s "$root/pilot.db" ]] || { echo 'Не найдена база пилота ТЕМП'; exit 1; }
ip=$(ipconfig getifaddr en0 || true)
[[ "$ip" == 192.168.0.* ]] || { echo 'Подключите Mac к домашнему Wi-Fi'; exit 1; }
if [[ -s "$HOME/.nvm/nvm.sh" ]]; then source "$HOME/.nvm/nvm.sh"; fi
mac=http://127.0.0.1:18431/
phone="http://$ip:18431/"
check_page() { curl --noproxy '*' -fs --max-time 2 "$1" | grep -qi 'ТЕМП'; }
if check_page "$mac" && check_page "$phone"; then
  echo "ТЕМП уже запущен. Для телефона $phone"
  open -a 'Google Chrome' "$mac"
  exit
fi
node app.cjs "$root" 18431 0 "$ip" &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for n in {1..25}; do
  sleep .2
  kill -0 "$pid"
  if check_page "$mac" && check_page "$phone"; then
    echo "Телефон в домашней сети — $phone"
    echo 'Оставьте окно открытым. Для остановки нажмите Ctrl+C.'
    open -a 'Google Chrome' "$mac"
    wait "$pid"
    exit
  fi
done
echo 'Не удалось запустить ТЕМП'
exit 1
