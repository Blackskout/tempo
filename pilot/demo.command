#!/bin/zsh
set -e
umask 077
cd "${0:A:h}"
root="${PWD:h}/.pilot-private/roles"
ip=$(ipconfig getifaddr en0 || true)
[[ "$ip" == 192.168.0.* ]] || { echo 'Подключите Mac к домашнему Wi-Fi'; exit 1; }
if [[ -s "$HOME/.nvm/nvm.sh" ]]; then source "$HOME/.nvm/nvm.sh"; fi
mac=http://127.0.0.1:18433
phone="http://$ip:18433"
ready() { curl --noproxy '*' -fs --max-time 2 "$1/identity" | grep -q '"demo":true'; }
echo "Демо ТЕМП · телефон в домашней сети — $phone"
echo 'Любой участник домашней сети может выбрать любую роль. Только тестовые данные.'
if ready "$mac" && ready "$phone"; then
  open -a 'Google Chrome' "$mac"
  exit
fi
node app.cjs "$root" 18433 0 "$ip" demo &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for n in {1..100}; do
 sleep .2
 kill -0 "$pid"
 if ready "$mac" && ready "$phone"; then
  echo 'Для остановки демо нажмите Ctrl+C.'
  open -a 'Google Chrome' "$mac"
  wait "$pid"
  exit
 fi
done
echo 'Не удалось запустить демо'
exit 1
