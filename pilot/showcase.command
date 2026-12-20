#!/bin/zsh
set -eu
umask 077
cd "${0:A:h}"
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
port=18435
if [[ "${1:-}" == '--mobile' ]]; then
  port=18458
fi
mac="http://127.0.0.1:$port"
ip=''
if [[ "${1:-}" != '--mobile' ]]; then
  ip=$(node -e 'const {networkInterfaces}=require("node:os"); console.log((networkInterfaces().en0 || []).find(i => i.address.startsWith("192.168.0.") && i.netmask === "255.255.255.0")?.address || "")')
fi
if curl --noproxy '*' -s --max-time 2 -o /dev/null "$mac/identity"; then
  echo "Порт $port уже занят. Откройте $mac, если демо уже запущено."
  exit 1
fi
root=$(node showcase/seed.cjs)
node app.cjs "$root" "$port" 0 "$ip" demo &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for n in {1..100}; do
  sleep .2
  kill -0 "$pid"
  if curl --noproxy '*' -fs --max-time 2 "$mac/identity" | rg -q '"demo":true'; then
    echo "Показ ТЕМП на Mac — $mac"
    [[ -z "$ip" ]] || echo "Телефон через домашний Wi-Fi — http://$ip:$port"
    echo '12 вымышленных клиентов. Для остановки нажмите Ctrl+C.'
    if [[ "${1:-}" != '--mobile' && "${1:-}" != '--no-open' ]]; then
      open -a 'Google Chrome' "$mac"
    fi
    wait "$pid"
    exit
  fi
done
echo 'Не удалось запустить показ ТЕМП'
exit 1
