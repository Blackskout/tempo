"""Interactive provisioning. No secrets in command arguments, output or repository."""
import getpass
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def ask(label):
    value = input(label + ' › ').strip()
    if not value:
        sys.exit('Отменено. Настройки не изменены.')
    return value


def main():
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        sys.exit('Открой настройщик в Терминале.')
    os.umask(0o077)
    pilot = Path(__file__).resolve().parent
    target = pilot.parent / '.pilot-private' / 'lr' / 'identity.json'
    if target.is_symlink() or target.exists() and (target.stat().st_mode & 0o077 or target.stat().st_uid != os.getuid()):
        sys.exit('Проверь владельца и права доступа к настройкам.')
    try:
        config = json.loads(target.read_text()) if target.exists() else {}
    except ValueError:
        sys.exit('Ошибка формата настроек. Файл не изменён.')
    print('ТЕМП · настройка входа для этой базы. Ctrl+C отменяет ввод.')
    print('1. Почта   2. Telegram   3. Яндекс ID')
    choice = ask('Номер')
    if choice == '1':
        print('Используй отдельный ящик и пароль приложения для SMTP.')
        host = ask('SMTP-сервер')
        port = ask('Порт TLS 465 или STARTTLS 587')
        user = ask('Логин SMTP')
        sender = ask('Адрес отправителя')
        config['smtp'] = dict(host=host, port=port, user=user, **{
            'from': sender, 'pass': getpass.getpass('Пароль приложения (скрыт) › ')
        })
    elif choice in ('2', '3'):
        provider = 'telegram' if choice == '2' else 'yandex'
        if not config.get('base'):
            config['base'] = ask('Постоянный адрес ТЕМП с https://').rstrip('/')
        print('Зарегистрируй адрес возврата в настройках сервиса')
        print(config['base'] + '/identity/callback/' + provider)
        config[provider] = dict(clientId=ask('Client ID'),
                                clientSecret=getpass.getpass('Client Secret (скрыт) › '))
    else:
        sys.exit('Отменено.')
    raw = json.dumps(config).encode()
    if subprocess.run(['node', 'services.cjs'], cwd=pilot, input=raw).returncode:
        sys.exit(1)
    if ask('Сохранить параметры в закрытой папке ТЕМП? Напиши ДА') != 'ДА':
        sys.exit('Отменено.')
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
        tmp.write(raw)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name, target)
    print('Настройки сохранены. Перезапусти сервер ТЕМП. Реальное подключение ещё не проверено.')


if __name__ == '__main__':
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit('Отменено.')
