# Plex LAN Sync

Open the same movie in up to eight Plex Web browsers. **LAN sync** lets anyone in the room play, pause or seek. Each browser streams from your Plex server and keeps its own volume and subtitles. Joining a room requires no Plex account.

## Set your addresses

This is an unofficial add-on for browsers using the same Plex Web server. Start with a working HTTPS reverse proxy on a trusted LAN. The example uses a Raspberry Pi for nginx and a separate Plex server.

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

**Allow only trusted devices.** A room code controls who can join the group. Anyone with account-free access to Plex may have administrative privileges, even without a room code. Restrict direct access to TCP port 32400 on the Plex host as well as the nginx site. No port forwarding is needed.

1. Copy the configured folder to the Pi. From inside that folder run `sudo sh install.sh`.
2. Open the existing nginx `server` block for `plex.example.com`. Keep your `allow` and `deny` rules at the **server** level so they cover all locations. Check that all viewers are allowed. Add this one line outside `location /`.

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

## Start a room

1. On each device, open `/web/` on your Plex hostname, refresh the page, start the same movie, then pause it. Use normal playback speed.
2. On the first screen, choose **LAN sync → Create room** beside the fullscreen button. On narrow screens, look for the two-screen icon. The first viewer sets the starting position.
3. On each remaining screen, choose **LAN sync**, enter the six digits and select **Join**.
4. When everyone has joined, close the panel and press Play in Plex. LAN sync hides with the player controls. Move the pointer to show them again. When the video is minimized, look beside the account menu in the main navigation bar. Choose **Leave room** to stop syncing.

If the browser blocks automatic playback, press Play once on that screen. Pair again after changing movies, reloading a tab or switching to a different video element. The room checks that runtimes match within two seconds. It cannot distinguish different films with the same runtime.

## Playback quality

Each signed-out browser starts at 12 Mbps, 1080p for Home and Internet Streaming. To choose a different bitrate, close other Plex tabs, open **Settings → Plex Web → Quality**, turn off **Use recommended settings** for Home Streaming and save your choices. Lower-bitrate files can still play at their original quality.

To keep Maximum, recommended quality or automatic adjustment in one browser, start a video and check **LAN sync → Use Plex quality settings**. You can do this without joining a room. Then save your choices in **Settings → Plex Web → Quality**. The checkbox leaves the current stream alone. Uncheck it to restore LAN sync defaults on the next reload.

Signed-in profiles keep their own settings. To leave quality choices to Plex for everyone, set `defaultQuality` to `null` in `player.js`. This also hides the checkbox.

The quality setting applies to each stream. Three remote streams at 12 Mbps can already exceed a 35 Mbps upload link. Choose a lower quality for remote viewers when necessary.

## What runs locally

On an unclaimed server, LAN sync checks the local `/identity` endpoint and selects **Don't show this again** on the English claim notice for that server. Plex Web saves the choice in each browser. The server stays unclaimed and access permissions stay the same. Set `dismissClaimNotice` to `false` in `player.js` to leave future prompts alone. Browsers keep their previous choices.

nginx adds one script to the bundled Plex Web page. It talks to the Pi on the same HTTPS hostname. The room service stores a room code, random participant IDs, runtime and playback state in memory. A paused browser keeps its seat as long as it checks in. If a device sleeps or loses its connection, the service reserves its seat for one hour after the last check-in. That seat still counts toward the eight-viewer limit. Rooms close 24 hours after creation, when all seats expire, or when everyone leaves. Restarting the room service clears all rooms.

The sync service has no external dependencies or Plex credentials. Plex Web itself can still try to contact Plex for other features. Plex's own [Watch Together](https://support.plex.tv/articles/watch-together/) still uses Plex accounts and library sharing. Choose **LAN sync** for local viewing.

The nginx include changes only the index page and adds two endpoints. The original nginx location still serves media. A future Plex Web update could change how the player works.

## Optional watch history setting

Leave the `/:/timeline` line in `locations.nginx` commented out for normal Plex progress reporting. If marking a video watched causes connection resets on an unclaimed server, you can uncomment that line and reload nginx. It answers automatic playback reports with HTTP 204 at the proxy. This prevents those requests from triggering watch-state sync.

Plex stops receiving automatic resume and watched updates through that site. The dashboard and play queue can also miss playback changes. LAN sync uses its own room endpoint. Existing history, direct Plex connections, downloads, metadata and updates stay available.

For automatic resume with this rule, set `browserResume` to `true` in `player.js`. Press **Play** on the same movie or episode in the same browser profile. After playback starts, the player jumps to the saved position. Seeking back to the start or reaching the last five seconds clears the bookmark. When you join a room, its position takes priority.

The browser saves the Plex item number, runtime and position in local storage for this site. People sharing a browser profile share its bookmarks. Clearing site data removes them. Bookmarks stay off the server and do not populate Plex’s **Continue Watching** row.

## Update an existing installation

Back up your configured files first. Copy your configured `player.js`, `rooms.py` and `locations.nginx` to `/opt/plex-lan-sync/` and preserve the existing upstream address and TLS settings. Make sure the script tag in the include loads before Plex starts, without `defer`. Run `sudo nginx -t && sudo systemctl reload nginx`, then restart `plex-lan-sync.service` when nobody is using a room. Refresh the viewer tabs.

## Turn it off

Remove the include line, then run `sudo nginx -t && sudo systemctl reload nginx`. Stop the room service with `sudo systemctl disable --now plex-lan-sync.service`. Refresh the browsers. The installed files remain in `/opt/plex-lan-sync` and `/etc/systemd/system/plex-lan-sync.service`.
