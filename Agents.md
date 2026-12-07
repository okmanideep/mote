# Agent instructions

When editing WebC templates or components, follow [WebC best practices](docs/webc-best-practices.md).

## Running the server

One Mote instance, one port: `site_port` from the Mote config
(`~/Library/Preferences/mote/config.json` on macOS, `~/.config/mote/config.json` on Linux).
There is no dev/real port split; don't add a `--port` flag or a second listener.

- Restart with `make install`. It installs the checkout globally, briefly disables the
  Tailscale Serve route on `site_port`, restarts Mote, waits for `/status`, then restores Serve.
- Never start a second server to preview changes: no `npm start`, no
  `node src/server/index.js`, and no other port.
- Never call `mote start`/`mote restart` directly. `tailscale serve` holds `site_port` on the
  tailnet IP, so a bare restart fails with `EADDRINUSE`; `scripts/install.sh` sequences it.
- `npm test` is safe: e2e specs start their own fixture server on an ephemeral port
  (`app.listen(0)`), so the running site and its data are untouched.
- Confirm the site after a restart with
  `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:<site_port>/status` (expect `200`).
