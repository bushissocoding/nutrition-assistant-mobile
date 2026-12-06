# Running the App Locally (macOS + Expo Go)

This guide covers starting, verifying, troubleshooting, and stopping the local **Nutrition Assistant** stack (Docker + local Supabase + Express API + Expo Go on a physical phone) on macOS (`zsh`).

> **Prototype boundary:** Local Supabase, demo accounts, and AI label extraction are for synthetic local testing only. Never put real patient data or production credentials in local files, and never commit `.env` or `server/.env`.

---

## Quick Daily Start (Already Configured)

Run these commands from the repository root (`nutrition-assistant-mobile/`):

### 1. Start Docker Desktop & Local Supabase

```zsh
open -a Docker
```

Wait until Docker finishes starting (check with `docker info >/dev/null && echo "Docker ready"`), then start Supabase:

```zsh
supabase start
supabase migration up
```

### 2. Check Your Mac's Current Wi-Fi IP

If you changed Wi-Fi networks or your router assigned a new IP, check it:

```zsh
ipconfig getifaddr en0
```

Make sure both URLs in your root `.env` match that IP (example: `192.168.1.20`):

```dotenv
EXPO_PUBLIC_API_URL=http://<YOUR_MAC_LAN_IP>:4000
EXPO_PUBLIC_SUPABASE_URL=http://<YOUR_MAC_LAN_IP>:54321
```

### 3. Start the Express API (Terminal 1)

```zsh
npm run api
```

Wait for:

```json
{"event":"api_listening","entryPoint":"http_api","port":4000}
```

### 4. Start Expo Go (Terminal 2)

```zsh
npx expo start --go --lan --clear
```

Connect your phone to the **same Wi-Fi network** as your Mac, open **Expo Go**, and either:
- Scan the QR code shown in Terminal 2, or
- Open `exp://<YOUR_MAC_LAN_IP>:8081` manually inside Expo Go.

*(You can also open the web version at `http://localhost:8081`.)*

---

## Stopping Everything Cleanly

When you are done testing:

1. Press `Ctrl + C` in **Terminal 2** (Expo Go Metro).
2. Press `Ctrl + C` in **Terminal 1** (Express API).
3. Stop local Supabase (keeps your local database data for next time):

```zsh
supabase stop
```

---

## First-Time Setup (Fresh Clone)

### Prerequisites

- **Node.js** `22.13+` (22.x), `24.3+` (24.x), or `26+`
- **Docker Desktop** for macOS
- **Supabase CLI** (`supabase --version`)
- **Expo Go** installed on your Android or iOS phone

### 1. Install Dependencies

```zsh
npm ci
```

### 2. Start Local Supabase & Copy Local Keys

```zsh
open -a Docker
# Wait until Docker Desktop is ready
supabase start
supabase migration up
supabase status
```

Create `.env` (for the mobile app) and `server/.env` (for the Express API) from their examples:

```zsh
cp -n .env.example .env
cp -n server/.env.example server/.env
```

Find your Mac's LAN IP (`ipconfig getifaddr en0`) and fill in:

**Root `.env`** *(public app config only — never put secret keys here)*:

```dotenv
EXPO_PUBLIC_API_URL=http://<YOUR_MAC_LAN_IP>:4000
EXPO_PUBLIC_SUPABASE_URL=http://<YOUR_MAC_LAN_IP>:54321
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<sb_publishable_... from supabase status>
```

**`server/.env`** *(server-only secrets — ignored by Git)*:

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

### 3. Enable AI Nutrition Label Scanning (Recommended)

Label scanning (`POST /api/v1/me/meal-entries/recognize-label`) uses a server-only multimodal Vision-Language Model (**Gemini** or **OpenAI**) to read multi-column nutrition fact tables and Vietnamese/English ingredient lists.

1. Get a free Gemini API key from https://aistudio.google.com/apikey.
2. Save it safely to `server/.env` without displaying it in your terminal history (typing is hidden):

```zsh
printf "Enter GEMINI_API_KEY (typing hidden): " && read -s val && echo && printf "\nGEMINI_API_KEY=%s\nGEMINI_MODEL=gemini-4-hydrogen\n" "$val" >> server/.env && unset val && echo "Saved."
```

- `gemini-4-hydrogen` automatically falls back to `gemini-3.5-flash-lite` if it hits a rate limit (`429`), overload (`503`), or timeout.
- To use OpenAI instead, set `OPENAI_API_KEY` and `OPENAI_MODEL=gpt-4.1-mini` in `server/.env`.

---

## Useful Local URLs & Verification Commands

| What | URL / Command | Notes |
|---|---|---|
| API health check | `curl http://127.0.0.1:4000/health` | Should return `{"status":"ok","service":"nutrition-assistant-api"}`. |
| Phone-to-API health check | Open `http://<YOUR_MAC_LAN_IP>:4000/health` in your phone's browser | Confirms Wi-Fi and macOS firewall allow port `4000`. |
| Test Gemini label extraction | `npm run check:label-ocr` | Checks API health + runs a live extraction on a synthetic Vietnamese label (never prints your API key). |
| Test on a real label photo | `npm run check:label-ocr -- /path/to/label.jpg` | Prints the exact JSON extracted from your photo. |
| Local email inbox (Mailpit) | `http://127.0.0.1:54324` | Captures local Supabase sign-up/verification emails. |
| Supabase Studio | `http://127.0.0.1:54323` | Inspect local database tables and auth users. |
| Run project tests | `npm run test:unit && npm run test:ui && npm run test:api` | Runs all required unit, UI, and API smoke checks. |

---

## Troubleshooting

- **Phone cannot load Expo Go or cannot reach the API:**
  - Confirm phone and Mac are on the **same Wi-Fi** (not an isolated guest network).
  - Re-run `ipconfig getifaddr en0`; if the IP changed, update `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_SUPABASE_URL` in `.env`, then restart Expo with `npx expo start --go --lan --clear`.
  - Test `http://<YOUR_MAC_LAN_IP>:4000/health` from your phone's browser. If it hangs while `http://127.0.0.1:4000/health` works on your Mac, allow Node in **System Settings -> Network -> Firewall**.
- **`supabase start` fails:**
  - Make sure Docker Desktop is open and running (`docker info`).
  - Use the installed `supabase` CLI directly rather than `npx supabase`.
- **Label scanning returns an AI error (`502`) or falls back to low-accuracy local OCR:**
  - Run `npm run check:label-ocr` to inspect whether `GEMINI_API_KEY` / `GEMINI_MODEL` is active and responding.
  - Check your free-tier daily/minute usage at https://aistudio.google.com/rate-limit.
- **Stale JavaScript bundle in Expo Go:**
  - Restart Metro with `--clear` (`npx expo start --go --lan --clear`) and shake your phone -> **Reload**.
