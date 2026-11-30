# SlopBlocker
Chrome Extension to HARD BLOCK websites on Chrome so I don't scroll Youtube shorts

## What it does

Click the SlopBlocker icon on any site, set hours / minutes / seconds (blank = 0), and hit **BLOCK NOW**. That whole site (every page and subdomain) is locked until the time is up. There is no unblock button. The block survives closing tabs, restarting Chrome and rebooting.

## Install (Developer mode)

1. Download or clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this folder.
4. Pin SlopBlocker from the puzzle-piece menu so the lock icon stays in the toolbar.

## Known limits

Turning the extension off in `chrome://extensions`, incognito windows, other browsers, and changing the computer's clock all get around a block. See `TODO.md` for planned hardening.

## Development

`npm test` runs the unit tests (Node 20+, no dependencies).
