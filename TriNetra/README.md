# TriNetra Live

TriNetra is a LAN-accessible, multi-user passenger crowd monitoring application. A camera producer sends real or simulated coach counts to a FastAPI service; occupancy history and operations data are persisted in SQLite; connected browser clients receive updates over WebSocket and automatically fall back to HTTP polling.

## Start the application

### Windows

From this folder, run:

```powershell
.\start.ps1
```

The script creates `.venv`, installs `backend\requirements.txt`, initializes the SQLite database and seeded data on first startup, and serves the API and frontend on `0.0.0.0:8000`.

### macOS / Linux

```sh
./start.sh
```

Open `http://localhost:8000` on the server machine. On another device on the same network, open `http://<SERVER-LAN-IP>:8000`. Allow inbound TCP port 8000 in the server firewall. The app is a self-contained HTML/CSS/JavaScript client served by FastAPI, so it has no separate frontend build or Node.js requirement. The login corridor uses native WebGL with an animated SVG/CSS fallback; dashboard ambience is CSS-based. Frontend asset URLs include a release query version to avoid stale cached files.

API health and interactive API documentation are at `/api/health` and `/docs`.

## Camera machine and viewer machines

1. Start TriNetra on the server machine and find its LAN IPv4 address.
2. On the camera machine, copy this project folder, install Python 3.10+, then install the producer dependencies:

   ```powershell
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
   ```

   Set `TRINETRA_CAMERA_KEY` to the same value configured on the server before running the producer command below.
3. Start a simulated coach stream (no webcam required):

   ```powershell
   .\start-camera.ps1 -ApiUrl http://<SERVER-LAN-IP>:8000 -Coach S1 -Simulated
   ```

   Or use a webcam, video file, or RTSP/HTTP camera:

   ```powershell
   .\start-camera.ps1 -ApiUrl http://<SERVER-LAN-IP>:8000 -Coach S1 -Source 0
   .\.venv\Scripts\python.exe backend\camera_agent.py --api http://<SERVER-LAN-IP>:8000 --coach S2 --source D:\clips\coach.mp4
   .\.venv\Scripts\python.exe backend\camera_agent.py --api http://<SERVER-LAN-IP>:8000 --coach S3 --source rtsp://camera-host/stream
   ```

   The configured source can also be selected by an admin under **Camera Management**, then started with `--source config`. If capture cannot open, the producer switches to a clearly labeled simulated stream unless `--no-fallback` is supplied. Stop a producer with Ctrl+C.
4. Open the LAN URL from any viewer browser and sign into Passenger, Railway Staff, or Railway Admin. Coach counts and alerts update immediately over WebSocket; HTTP polling runs while the socket is disconnected. Admin and Staff can inspect the most recently posted annotated JPEG preview. Passenger pages never display camera frames or raw detection logs.

The producer checks its camera key and gets the normalized ROI from the backend camera configuration at startup. The default local key is `local-camera-key`; set `TRINETRA_CAMERA_KEY` to the same secret on the server and camera machine before sharing a network. The admin can configure a polygon ROI as normalized `[x,y]` pairs in Camera Management. Per-coach producers may run concurrently.

You can also sign in as Admin, open **Camera Management**, choose a coach, and select **Allow camera & go live** to use the webcam attached to that browser. Approve the browser's camera prompt; the page streams resized JPEG frames to the authenticated backend, where OpenCV HOG detects people inside the configured ROI and live counts are broadcast to all viewers. TriNetra keeps only the latest annotated frame in memory; count history is stored in SQLite. Browser camera access requires a secure browser context: `http://localhost`/`http://127.0.0.1` on the camera machine or an HTTPS site. Browsers block webcam access from a plain-HTTP LAN address; use HTTPS for that setup or run `start-camera.ps1` on the camera machine instead.

For a phone or another LAN device, open **Camera Management → Mobile camera link**, scan the QR code, choose a coach, and approve camera access. The temporary link expires after one hour and is scoped to the train selected by the admin. Browser security requires HTTPS on a LAN address; set `TRINETRA_SSL_CERTFILE` and `TRINETRA_SSL_KEYFILE` to a certificate trusted by the phone and set `TRINETRA_PUBLIC_URL` to the matching `https://<server-name-or-ip>:8000` origin before running `start.ps1` or `start.sh`. A reverse proxy can terminate HTTPS instead; in that case, leave the SSL file settings unset and set `TRINETRA_PUBLIC_URL` to the proxy's HTTPS origin. A self-signed or hostname-mismatched certificate will still be rejected by browsers.

Passenger coach cards calculate a 0–100 comfort score from current occupancy and the +30-minute forecast. **Watch Coach** stores a passenger-specific alert and broadcasts it when a coach rises from below 75% to at least 75%. Staff/Admin can use the station-surge simulator to compare normal, weekend, festival and delayed-connection assumptions; its station boarding values are scenarios, not live railway schedule data.

For example, set the shared keys in PowerShell before starting the server and producer:

```powershell
$env:TRINETRA_SECRET = "replace-with-a-long-random-secret"
$env:TRINETRA_CAMERA_KEY = "replace-with-a-separate-camera-key"
.\start.ps1
```

For direct HTTPS using a certificate/key pair trusted by client devices:

```powershell
$env:TRINETRA_SSL_CERTFILE = "C:\certs\trinetra-lan.pem"
$env:TRINETRA_SSL_KEYFILE = "C:\certs\trinetra-lan-key.pem"
$env:TRINETRA_PUBLIC_URL = "https://trinetra.example.lan:8000"
.\start.ps1
```

## Accounts and roles

Startup seeds train `12345 - Express` (`Ludhiana → New Delhi`), coaches `S1`, `S2`, `S3`, `S4`, `B1`, `A1`, `GN`, route stops, camera records, and local demo accounts. Public visitors can use **Sign Up** on the first screen to create a Passenger account and enter the Passenger dashboard immediately. Sign-in accepts a username or email identifier, with case and surrounding whitespace normalized.

Admins can create Passenger and Staff accounts, edit their username, display name, role and password, assign Staff to an optional train/station, and deactivate or reactivate accounts in **Staff & User Management**. Deactivated accounts cannot sign in or use existing sessions. Admin sessions open in a network-wide view; select **All monitored trains** or choose a specific service from the top-bar selector.

The application also adds these five example Indian rail services if they are not already present:

| Train | Route |
|---|---|
| `22439` New Delhi–Katra Vande Bharat | New Delhi → Ludhiana → Jammu Tawi → Katra |
| `20607` Chennai–Mysuru Vande Bharat | Chennai → Katpadi → Bengaluru → Mysuru |
| `20901` Mumbai–Gandhinagar Vande Bharat | Mumbai → Surat → Vadodara → Ahmedabad → Gandhinagar |
| `20825` Bilaspur–Nagpur Vande Bharat | Bilaspur → Raipur → Durg → Gondia → Nagpur |
| `12001` Bhopal Shatabdi Express | New Delhi → Agra → Gwalior → Jhansi → Rani Kamlapati |

These are seeded demonstration services and sample route/occupancy records, not a connection to live railway schedules or reservation systems. Admins can add another service in **Train/Coach/Station Management**. The form creates coach records, route stops, and camera configurations; new coach counts begin as **Estimated** until telemetry arrives. Re-running startup is safe and does not duplicate the seeded services.

| Role | Username | Password |
|---|---|---|
| Passenger | `passenger` | `passenger123` |
| Railway Staff | `staff` | `staff123` |
| Railway Admin | `admin` | `admin123` |

Use the Passenger, Railway Staff, or Railway Admin quick-access button on the sign-in screen to fill in the matching demo account automatically. You can also enter credentials for an Admin-created user.

Change demo passwords and set a private `TRINETRA_SECRET` before deployment beyond a trusted development LAN. Admin can create additional local accounts. Passenger feedback, staff alert/incident actions, notes, capacities, station flow, duty assignments, camera settings, history, and user records use role-checked API endpoints.

## Detection and crowd forecasts

The camera agent runs Ultralytics YOLO person detection with ByteTrack when `ultralytics` and a model are available. Otherwise it uses OpenCV's built-in HOG person detector; without a camera, `--simulated` produces a synthetic coach feed and annotated preview. Install the optional model packages with `python -m pip install -r backend/requirements-ai.txt`. YOLO may download its configured model on first use; set `TRINETRA_YOLO_MODEL` to a locally available model file when appropriate.

Crowd status thresholds are Low (≤50%), Moderate (51–75%), High (76–100%), and Overcrowded (>100%). The backend persists timestamped counts and computes +15/+30/+60 minute statistical trend forecasts, confidence, crowd risk, freshness, and sudden-change explanations. If XGBoost is installed and enough horizon-aligned history exists, an in-process regressor trains automatically from stored coach snapshots; otherwise the statistical predictor is used. Historical +15 minute prediction accuracy is reported only when stored observations include completed forecast windows. Seeded occupancy is explicitly marked estimated until camera telemetry arrives.

## Data, configuration and checks

SQLite is stored at `backend\trinetra.db` by default. Override the database with `TRINETRA_DATABASE_URL`. Additional runtime settings are `TRINETRA_SECRET`, `TRINETRA_CAMERA_KEY`, and `TRINETRA_CORS_ORIGINS` (comma-separated origins). Protect secrets and the service with network controls before production deployment; this is a local application and does not provide external railway-system integration.

Run the focused backend tests:

```powershell
python -m pip install -r backend\dev-requirements.txt
python -m pytest backend\test_app.py -q
```

The frontend is served directly from `frontend\`; it intentionally has no separate transpile/build step.
