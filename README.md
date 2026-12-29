# Track and Field

A **3D Three.js** multiplayer stadium championship featuring **1v1 Duels** and **2v2 Squads** across **10 events in a single run**. Built with zero `npm install` runtime dependencies on native Node.js, WebSockets, locally vendored Three.js (`v0.170.0`), Blender-authored PBR venues, a 65-bone MPFB2 rigged athlete (`public/assets/models/athlete_hero.glb`), and 100% cleared Wikimedia Commons audio.

## 10 Sports in the Championship Run (`shared/constants.js`)
1. **100m Sprint** — Alternate `A` / `D` (`←` / `→`) or L/R touch pads; timed reaction start bonus; `Q` instant boost surge
2. **110m Hurdles** — Sprint rhythm + `Space` leaps over 5 hurdles; clean clears boost speed, clips stumble with clack feedback
3. **Long Jump** — Alternate `A` / `D` runway speed + `Space` takeoff at the board (2 attempts; early-jump guard; foul past red strip)
4. **Javelin Throw** — Alternate `A` / `D` run-up + `Space` to lock aim + `Space` to release in the gold `30°–42°` zone (wind + physics landing)
5. **Shot Put** — Alternate `A` / `D` spin power + `Space` to lock angle + `Space` to throw in the gold `38°–52°` zone (2 attempts)
6. **Archery** — First-person 3D recurve bow with live wind compass, sway, and draw/release aiming (2 ends × 3 arrows)
7. **Skeet Shooting** — High-contrast sky clay targets with raycast cursor/touch aim, explicit `FIRE` button, and golden bonus clays
8. **Lawn Tennis** — Simultaneous rally challenge with `A`/`D` (or pointer) movement, `Space` forehand/backhand, `Q` Power Smash (`50%` Boost), and `E` Drop Shot (`50%` Boost)
9. **Basketball 3PT** — Hold & release `Space` (or touch button) to hit a shifting gold target zone across 3 racks with Moneyball shots every 3rd attempt
10. **100m Swimming** — Alternate `A` / `D` freestyle strokes + automatic 50m wall flip-turn dolphin-kick boost

## Controls
| Action | Desktop | Mobile Touch |
| --- | --- | --- |
| Run / Spin / Stroke / Move | `A` / `D` or `←` / `→` | Left / Right pads |
| Jump / Lock / Throw / Swing / Charge / Fire | `Space` | Primary orange action button |
| Aim (Archery / Skeet) | Mouse move + click/hold | Direct touch / drag + `FIRE` button |
| Boost / Tennis Power Smash | `Q` | `BOOST` / `SMASH` button (`50%` in Tennis) |
| Tennis Drop Shot | `E` | `DROP` button (`50%` in Tennis) |
| Live Standings | `Tab` | `TAB` button |
| Toggle Oversized Touch Pads | `PAD` button | `PAD` button |

## Run & Test Locally (Zero `npm install`)
Requires **Node.js 24+** (Node 20+ supported for runtime).

```bash
npm start
# Open http://localhost:3000
```

Run tests and build the static Cloudflare Pages bundle:

```bash
npm test
npm run build
# Static browser bundle output: dist/ (server.js is excluded from dist/)
```

### Multiplayer Setup
- **Play Solo**: Click **Play Solo Now** or any individual sport card for an instant 1v1 vs AI.
- **Private 1v1 / 2v2 Invite**: Choose **Invite-Only**, click **Create Multiplayer Room**, and share the generated `/?room=CODE` invite link. Empty slots can auto-fill with AI bots (`Rookie`, `Pro`, or `Champion`).
- **Reconnect**: Active-match disconnects hold the player slot for 25 seconds (piloted temporarily by AI) and reclaim it automatically on reconnect with the session token.

## Deployment (Outpost-Style: GitHub → Cloudflare Pages + Render Free — ₹0)

### 1. Backend — Render Free (Authoritative Node.js + WebSocket Server)
This repo includes [render.yaml](render.yaml) ready for Render Blueprint deploy:
- **Plan**: `free` (750 free instance hrs/month per workspace; spins down after 15 min without HTTP or active WebSocket traffic; cold start ~50–60s; ephemeral filesystem)
- **Region**: `singapore`
- **Build Command**: `echo "Zero runtime dependencies"`
- **Start Command**: `npm start`
- **Health Check Path**: `/api/health`
- **Environment Variables**:
  - `NODE_VERSION=24`
  - `ALLOWED_ORIGINS=https://<your-pages-project>.pages.dev` *(use `*` during initial testing)*
  - `MAX_ROOMS=40`
  - `MAX_CONN_PER_IP=12`
  - `LOBBY_IDLE_MS=900000`
  - `MAX_WS_MSG_PER_SEC=60`

### 2. Frontend — Cloudflare Pages (Static Browser Bundle Only)
Cloudflare Pages Free provides unlimited static bandwidth/requests (500 builds/month, 20,000 files, 25 MiB max file size).
- **Framework preset**: `None`
- **Build command**: `npm run build`
- **Build output directory**: `dist`
- **Environment Variable**:
  - `TRACK_FIELD_BACKEND_URL=https://<your-render-service>.onrender.com`

`npm run build` copies `public/` and `shared/` into `dist/` (never `server.js`), writes `dist/net-config.js` with matching `apiBase` (`https://...`) and `wsUrl` (`wss://...`), and emits `dist/_headers`. On local `npm start`, `public/net-config.js` defaults to same-origin automatically. You can also test a remote backend temporarily via `/?backend=https://<host>`.

## Assets & Credits
- **3D Models**: Blender-authored venues/props and the 65-bone MPFB2 rigged athlete (`public/assets/models/athlete_hero.glb`).
- **Three.js (`v0.170.0`)**: Locally vendored under `public/vendor/` (MIT License).
- **Audio**: All 19 MP3 sound effects under `public/assets/audio/` are cleared **Public Domain**, **CC0**, or **CC BY 4.0** recordings from Wikimedia Commons. See [public/assets/audio/ATTRIBUTION.md](public/assets/audio/ATTRIBUTION.md) for full source URLs, authors, and licenses.
  - **Required CC BY 4.0 credit**: *Glass breaking (Gravity Sound)* and *Metal Hit (Gravity Sound)* by **Gravity Sound** ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).
- Existing `localStorage` keys (`ga-*` and legacy `rio-*` fallbacks) are preserved so player records, personal bests, and theme preferences remain intact.
