#!/bin/sh
# Install the loopback service. The site owner adds the nginx include separately.
set -eu
cd "$(dirname "$0")"
if [ "$(id -u)" != 0 ]; then
    echo 'Run sudo sh install.sh from the extracted folder on the Pi.' >&2
    exit 1
fi
if ! nginx -V 2>&1 | grep -q -- '--with-http_sub_module'; then
    echo 'This nginx build needs the HTTP sub module for sub_filter.' >&2
    exit 1
fi
test -x /usr/bin/python3
command -v systemctl >/dev/null
dest=/opt/plex-lan-sync
unit=/etc/systemd/system/plex-lan-sync.service
if [ -e "$dest" ] || [ -e "$unit" ] || [ -L "$dest" ] || [ -L "$unit" ]; then
    echo 'An installation already exists. No files were changed.' >&2
    exit 1
fi
/usr/bin/python3 -I -B -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",17327)); s.close()'
install -d -m 0755 "$dest"
install -m 0644 rooms.py player.js locations.nginx "$dest/"
install -m 0644 plex-lan-sync.service "$unit"
systemctl daemon-reload
systemctl enable --now plex-lan-sync.service
/usr/bin/python3 -I -B - <<'PY'
import http.client
import time
for attempt in range(25):
    try:
        c = http.client.HTTPConnection("127.0.0.1", 17327, timeout=2)
        c.request("POST", "/lan-sync/room", '{"op":"join","room":"000000","duration":60}',
                  {"Content-Type":"application/json", "Origin":"https://plex.example.com"})
        r = c.getresponse()
        if r.status == 404 and b"Room not found" in r.read():
            break
    except OSError:
        pass
    finally:
        c.close()
    time.sleep(0.2)
else:
    raise SystemExit("Check sudo systemctl status plex-lan-sync.service before editing nginx.")
PY
echo 'Room service ready on 127.0.0.1. Add this line inside the Plex server block, outside location /'
echo '    include /opt/plex-lan-sync/locations.nginx;'
echo 'Then run sudo nginx -t && sudo systemctl reload nginx'
