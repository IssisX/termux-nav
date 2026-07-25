# TERMUX//NAV v3

A local-only, zero-dependency Node.js file workstation built for Termux and high-density Android displays, with explicit Samsung Galaxy Fold unfolded/cover-screen layouts.

## Install in Termux

```bash
pkg update && pkg install -y nodejs unzip
termux-setup-storage   # optional, but required for Shared/Downloads/DCIM access

cd ~
unzip TERMUX-NAV-v3.zip
cd termux-nav
chmod +x install.sh start.sh
./install.sh
./start.sh
```

Open:

```text
http://127.0.0.1:3000
```

`npm install` is retained as a familiar integrity/setup step, but the project has **no runtime packages**. The server and browser client use only Node.js and browser-native APIs.

## Core capabilities

- Real-path containment under explicit roots; traversal and symlink escapes are rejected.
- Loopback-only host validation, same-origin security headers, and per-process mutation token.
- Directory browsing with hidden-file control, sort modes, client-side filter, roots, favorites, history, and live refresh.
- Recursive fuzzy filename/path search with optional bounded text-content search.
- Text preview/editor with line numbers, find, tabs/indentation, atomic saves, encoding/BOM preservation, and stale-write conflict detection.
- Inline image, audio, video, and PDF preview; binary guard; HTTP range streaming.
- Multi-file streamed upload with no base64 expansion and a configurable upload ceiling.
- Create, rename, chmod, copy, move, download, permanent delete, and recoverable app-managed trash.
- Multi-select batch operations, copy/move clipboard, context menu, touch long-press, keyboard controls.
- Resizable unfolded dual-pane layout and narrow-screen Files/Preview tabs.
- Installable PWA shell; API responses are never cached.

## Keyboard controls

| Key | Action |
|---|---|
| `/` | Focus recursive search |
| `Enter` | Open focused directory/file |
| `Backspace` | Parent directory |
| `N` | Create file or folder |
| `F2` | Rename focused item |
| `Delete` | Move selected/focused items to trash |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copy / move / paste filesystem items |
| `Ctrl+S` | Save editor |
| `Ctrl+F` | Find in current text file |
| `R` | Refresh |
| `Esc` | Close find/search/menu or exit editor |

## Configuration

Set environment variables before `./start.sh`:

```bash
PORT=3030 ./start.sh
TERMUX_NAV_READ_ONLY=1 ./start.sh
TERMUX_NAV_MAX_UPLOAD=$((512 * 1024 * 1024)) ./start.sh
TERMUX_NAV_MAX_PREVIEW=$((8 * 1024 * 1024)) ./start.sh
TERMUX_NAV_ROOTS="/data/data/com.termux/files/usr/etc:/some/other/root" ./start.sh
```

`TERMUX_NAV_ROOTS` uses the platform path delimiter (`:` in Termux). Extra roots must already exist.

The server intentionally binds to `127.0.0.1`. Do not change `TERMUX_NAV_HOST` to a LAN address unless you also add real authentication and transport security.

## Trash behavior

Normal Delete moves entries into:

```text
~/.termux-nav/trash
```

That internal directory is hidden from direct browsing and ordinary file operations. Restore and permanent deletion are exposed only through the Trash view.

## Verification

```bash
npm run check
```

The included Node test suite creates a disposable home directory and validates the critical API contracts without touching your real files.

## Project files

```text
termux-nav/
├── package.json
├── package-lock.json
├── server.js
├── install.sh
├── start.sh
├── README.md
├── public/
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   ├── manifest.webmanifest
│   ├── service-worker.js
│   └── icons
└── test/
    └── smoke.test.js
```
