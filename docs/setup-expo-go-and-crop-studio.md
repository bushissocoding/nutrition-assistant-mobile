# Expo Go & Food Crop Studio Setup Guide

This guide explains how to run the **Nutrition Assistant** mobile app on a physical phone using **Expo Go** alongside the desktop **Food Crop Studio** (`npm run crops:studio`) so your team can manually adjust circular food avatars and preview changes live on the phone.

> **Prototype & data boundary:** Local Supabase, demo accounts, and the NIN food snapshot are for synthetic local development only. Never enter real health data, never commit `.env` or `server/.env`, and never edit `database/data/Nutrition/vdd_mon_an.json` directly.

---

## 1. Prerequisites

- **Node.js** `22.13+` (22.x), `24.3+` (24.x), or `26+` and **npm** `11.17+` (below `12`)
- **Docker Desktop** (running)
- **Supabase CLI** (`supabase --version`)
- **Expo Go** installed on your iOS or Android phone (**Expo SDK 58** compatible)
- **Optional:** **Python 3** + **`ffmpeg`** (only needed if you click **Auto Detect** inside Food Crop Studio or run `database/scripts/compute-food-image-crops.py`)

---

## 2. First-Time Setup

Run all commands from the repository root (`nutrition-assistant-mobile/`).

### 2.1 Install dependencies

```sh
npm ci
```

### 2.2 Start Docker Desktop & local Supabase

**macOS:**
```zsh
open -a Docker
# Wait until Docker Desktop is ready (`docker info`)
supabase start
supabase migration up
supabase status
```

**Windows (PowerShell):**
```powershell
# Open Docker Desktop first and wait until `docker info` succeeds
supabase start
supabase migration up
supabase status
```

Keep the `Publishable` (`sb_publishable_...`) and `Secret` (`sb_secret_...`) keys printed by `supabase status` handy for the next step.

### 2.3 Find your computer's LAN IPv4 address

Your phone and computer must be on the **same Wi-Fi network** (not an isolated guest network).

- **macOS:** `ipconfig getifaddr en0` (or `en1`)
- **Windows:** `ipconfig` → look for **IPv4 Address** under your active Wi-Fi adapter (e.g. `192.168.1.20`)

### 2.4 Configure `.env` and `server/.env`

Copy the example files if you do not have them yet:

- **macOS / Linux:**
  ```zsh
  cp -n .env.example .env
  cp -n server/.env.example server/.env
  ```
- **Windows (PowerShell):**
  ```powershell
  if (-not (Test-Path '.env')) { Copy-Item '.env.example' '.env' }
  if (-not (Test-Path 'server/.env')) { Copy-Item 'server/.env.example' 'server/.env' }
  ```

Fill in your **root `.env`** *(public Expo client config only — never put secret keys here)*:

```dotenv
EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:4000
EXPO_PUBLIC_SUPABASE_URL=http://<YOUR_LAN_IP>:54321
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<sb_publishable_... from supabase status>
```

Fill in **`server/.env`** *(server-only config — ignored by Git)*:

```dotenv
PORT=4000
API_HOST=0.0.0.0
CORS_ORIGIN=*
DEMO_DATA_ENABLED=false
DEMO_DATA_FILE=server/.local-data/demo-store.json
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_PUBLISHABLE_KEY=<sb_publishable_... from supabase status>
SUPABASE_SECRET_KEY=<sb_secret_... from supabase status>
```

---

## 3. Daily Start: Expo Go + Food Crop Studio (3 Terminals)

Make sure Docker Desktop and local Supabase (`supabase start`) are running, then open three terminals at the repository root:

### Terminal 1 — Express API (`:4000`)

```sh
npm run api
```

Wait for:
```json
{"event":"api_listening","entryPoint":"http_api","port":4000}
```

> The running Express API automatically detects changes to `database/data/Nutrition/food_image_crops.json` and refreshes `imageCrop` on both catalog lookups and saved meal plans—**no API restart is needed** after saving crops.

### Terminal 2 — Expo Go Metro Server (`:8081`)

```sh
npx expo start --go --lan
```

> **Why `--go` is required:** Because `expo-dev-client` is installed in `package.json`, running `npm start` without `--go` defaults to a development-build URL scheme that **Expo Go** cannot open.
>
> **Tip for Google Drive / iCloud synced folders:** If Metro stalls while watching cloud-evicted `node_modules` files, start Metro in watcher-free offline LAN mode instead (`--offline` forces LAN automatically):
> ```zsh
> CI=1 EXPO_NO_DEPENDENCY_VALIDATION=1 npx expo start --go --offline --port 8081
> ```

Connect your phone (on the same Wi-Fi):
- **iPhone:** Point the native **Camera** app at the terminal QR code and tap **Open in Expo Go** (or enter `exp://<YOUR_LAN_IP>:8081` manually in Expo Go).
- **Android:** Open **Expo Go** → **Scan QR code** (or **Enter URL manually** → `exp://<YOUR_LAN_IP>:8081`).

### Terminal 3 — Food Crop Studio (`:4410`)

```sh
npm run crops:studio
```

This starts the loopback-only desktop studio at **`http://127.0.0.1:4410`** and opens it in your default browser.

Optional CLI flags:
```sh
npm run crops:studio -- --port 4410 --no-open
```

---

## 4. Adjusting Food Crops & Live Previewing in Expo Go

### 4.1 Food Crop Studio controls (`http://127.0.0.1:4410`)

- **Browse & filter (left panel):** Search across all 1,022 unique NIN food images by Vietnamese name (with or without accents), English name, `VPF-...` code, or filename. Filter by **All**, **Auto**, or **Manual**.
- **Position & zoom (center `320×320` circular frame):**
  - **Drag** the image inside the stage to center the dish (the dimmed full image remains visible outside the circle so you can see neighboring bowls, `3kcal` badges, and `Thành phần` text).
  - **Scroll wheel / trackpad** or use the **Zoom** slider (`-` / `+`) to scale.
  - **`Arrow` keys** nudge by `1 px` (**`Shift + Arrow`** nudges by `10 px`).
- **Hide nearby badges or text (`M`):**
  - Click **Trim Badge/Text Mask** (or press `M`) to toggle draggable `N`/`S`/`E`/`W` handles on the dashed safe-mask rectangle. Pull an edge inward to white-out an encroaching `3kcal` pill, `Thành phần` label, or adjacent bowl seamlessly against the `#FFFFFF` circular frame.
  - Click **Full Image** (or press `0`) to reset the safe mask to `[0, 0, 1, 1]`.
  - Dragging the dish center outside an old auto-detected safe mask automatically clears it so your target dish stays visible.
- **Save & navigate:**
  - **Save** (`Cmd/Ctrl + S`) or **Save & Next** (`Enter`) writes atomically to `database/data/Nutrition/food_image_crops.json` with `"manual": true`.
  - **`[` / `]`** moves to the previous / next dish; **Revert** discards unsaved edits; **Auto Detect** re-runs automatic dish detection for the current image.
- **Mobile app previews (right panel):** Live `190×190`, `58×58`, and `36×36` previews rendered with the exact same `computeCircleAvatarLayout` math used by `FoodCircleAvatar` in the mobile app.

### 4.2 Where to inspect updated avatars in Expo Go

On your phone, open **Trang chủ → Thực đơn**:
1. **Meal cards (`58 × 58`)** — circular avatar on the left of each *Bữa sáng / Bữa trưa / Bữa tối / Bữa phụ* card.
2. **Recipe detail hero (`190 × 190`)** — tap any meal card to view the large circular hero image at the top.
3. **Dish / ingredient list (`36 × 36`)** — scroll down in the recipe detail screen to inspect per-dish and ingredient avatars.

**Seeing your edits live:** After clicking **Save** in Food Crop Studio, navigate back to **Trang chủ** and tap **Thực đơn** again (or reload Expo Go). The Express API reloads `food_image_crops.json` automatically and refreshes saved meal plans with your new crop.

### 4.3 Sharing adjusted crops with the team

- Entries saved via Food Crop Studio include `"manual": true`, so re-running `python3 database/scripts/compute-food-image-crops.py --force` preserves manual dev edits unless `--overwrite-manual` is explicitly passed.
- Before committing updated crops, run:
  ```sh
  npm run database:audit
  git diff --stat database/data/Nutrition/food_image_crops.json
  ```
- Commit only `database/data/Nutrition/food_image_crops.json` (confirm `database/data/Nutrition/vdd_mon_an.json` is untouched and `.env` / `server/.env` are not staged).

---

## 5. Stopping Everything Cleanly

1. Press `Ctrl + C` in **Terminal 3** (Food Crop Studio).
2. Press `Ctrl + C` in **Terminal 2** (Expo Go Metro).
3. Press `Ctrl + C` in **Terminal 1** (Express API).
4. Stop local Supabase (keeps your local database data for the next session):
   ```sh
   supabase stop
   ```

---

## 6. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Expo Go fails to open QR code / complains about development client | Metro was started without `--go` | Stop Metro and run `npx expo start --go --lan` (or `CI=1 npx expo start --go --offline --port 8081`). |
| App opens in Expo Go, but login or meal plans fail to connect | Wrong LAN IP in `.env`, isolated Wi-Fi, or firewall blocking `:4000` / `:54321` | Re-check your computer's LAN IP, update `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_SUPABASE_URL` in `.env`, restart Metro with `--clear`, and verify `http://<YOUR_LAN_IP>:4000/health` opens in your phone's browser. |
| Waiting for sign-up verification email locally | Local Supabase captures emails in Mailpit instead of sending real mail | Open `http://127.0.0.1:54324` on your computer to read local verification emails. |
| Saved crop in Food Crop Studio does not appear on the phone immediately | Screen state still holds the previously mounted view | Tap back to **Trang chủ** and re-open **Thực đơn** (or shake phone → **Reload**). |
| Metro hangs or `git fetch` errors with `mmap failed` on Google Drive | Cloud Drive evicted files inside `.git/` or `node_modules/` | Mark the repo folder **Available offline** in Google Drive, or run Metro in watcher-free mode: `CI=1 EXPO_NO_DEPENDENCY_VALIDATION=1 npx expo start --go --offline --port 8081`. |
| **Auto Detect** falls back to heuristic crop | `python3` or `ffmpeg` is missing from `PATH` | Install `ffmpeg` (optional—manual drag, zoom, and mask trim work without Python or `ffmpeg`). |
