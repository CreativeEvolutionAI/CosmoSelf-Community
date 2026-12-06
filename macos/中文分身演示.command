#!/bin/zsh
set -eu
cd "${0:A:h:h}"
python3 -c 'import sys; assert sys.version_info >= (3,11), "Install Python 3.11+ first"'
(sleep 2; open 'http://127.0.0.1:8771/') &
exec python3 quickstart.py --demo --demo-language zh
