# Plex LAN Sync

Open the same movie in two Plex Web browsers. **LAN sync** lets either viewer play, pause or seek. Each browser streams from your Plex server and keeps its own volume and subtitles. Neither person needs a Plex account for the room.

## Set your addresses

This is an unofficial add-on for two browsers using the same Plex Web server. Start with a working HTTPS reverse proxy on a trusted LAN. The example uses a Raspberry Pi for nginx and a separate Plex server.

Replace these examples before installing. Leave the loopback address `127.0.0.1:17327` alone.

| Example | Where to change it | Use |
| --- | --- | --- |
| `plex.example.com` | `player.js`, `rooms.py`, `install.sh` and the commands below | Your Plex Web hostname. Keep HTTPS in the two origin URLs. |
| `192.0.2.10` | Test command below | The nginx host's LAN address |
| `192.0.2.20:32400` | `locations.nginx` | Your Plex server's HTTPS address and port |
| `Plex` in `proxy_ssl_name` | `locations.nginx` | The TLS name on the Plex server certificate |
| `/etc/nginx/tls/plex-upstream.crt` | `locations.nginx` | The PEM certificate or CA bundle nginx trusts for Plex |

Keep your deployment values and certificates outside the public repository. Customize a separate copy when installing.

## Install on the Pi

The Pi needs Python 3, systemd and nginx with [sub_filter](https://nginx.org/en/docs/http/ngx_http_sub_module.html). The installer checks the nginx build, starts a room service on `127.0.0.1:17327` and tests it. It leaves your nginx configuration alone.

**Allow only trusted devices.** The room code pairs the two players. Anyone with account-free access to Plex may have administrative privileges, even without a room code. Restrict direct access to TCP port 32400 on the Plex host as well as the nginx site. No port forwarding is needed.

1. Copy the configured folder to the Pi. From inside that folder run `sudo sh install.sh`.
2. Open the existing nginx `server` block for `plex.example.com`. Keep your `allow` and `deny` rules at the **server** level so they cover all locations. Check that both viewers are allowed. Add this one line outside `location /`.

   ```nginx
   include /opt/plex-lan-sync/locations.nginx;
   ```

3. Run the following on the Pi.

   ```sh
   sudo nginx -t && sudo systemctl reload nginx
   curl -fsS --noproxy '*' --resolve plex.example.com:443:192.0.2.10 \
     https://plex.example.com/web/index.html | grep -o '/lan-sync/player.js'
   ```

   Expect one `/lan-sync/player.js` line. If the Pi itself is outside the nginx allowlist, run the curl command from an allowed client. On Windows use `curl.exe` and search the page source for `/lan-sync/player.js`.

## Pair the screens

1. On both devices, open `/web/` on your Plex hostname, refresh the page, start the same movie, then pause it. Use normal playback speed.
2. On the first screen, choose **LAN sync → Create room** beside the fullscreen button. On narrow screens, look for the two-screen icon. The first viewer sets the starting position.
3. On the second screen, choose **LAN sync**, enter the six digits and select **Join**.
4. Once both screens connect, close the panel and press Play in Plex. LAN sync hides with the player controls. Move the pointer to show them again. When the video is minimized, look beside the account menu in the main navigation bar. Choose **Leave room** to stop syncing.

If the browser blocks automatic playback, press Play once on that screen. Pair again after changing movies, reloading a tab or switching to a different video element. The room checks that runtimes match within two seconds. It cannot distinguish different films with the same runtime.

## What runs locally

On an unclaimed server, LAN sync checks the local `/identity` endpoint and selects **Don't show this again** on the English claim notice for that server. Plex Web saves the choice in each browser. The server stays unclaimed and access permissions stay the same. Set `dismissClaimNotice` to `false` in `player.js` to leave future prompts alone. Browsers keep their previous choices.

nginx adds one script to the bundled Plex Web page. It talks to the Pi on the same HTTPS hostname. The room service stores a room code, random participant IDs, runtime and playback state in memory. It accepts two participants, expires disconnected seats after about 45 seconds and closes rooms after six hours. Leave the tabs active to avoid background throttling.

The sync service has no external dependencies or Plex credentials. Plex Web itself can still try to contact Plex for other features. Plex's own [Watch Together](https://support.plex.tv/articles/watch-together/) still uses Plex accounts and library sharing. Choose **LAN sync** for local viewing.

The nginx include changes only the index page and adds two endpoints. The original nginx location still serves media. A future Plex Web update could change how the player works.

## Turn it off

Remove the include line, then run `sudo nginx -t && sudo systemctl reload nginx`. Stop the room service with `sudo systemctl disable --now plex-lan-sync.service`. Refresh both browsers. The installed files remain in `/opt/plex-lan-sync` and `/etc/systemd/system/plex-lan-sync.service`.
