#!/bin/zsh
set -e
umask 077
cd "${0:A:h}"
if [[ -s "$HOME/.nvm/nvm.sh" ]]; then source "$HOME/.nvm/nvm.sh"; fi
python3 setup_identity.py
