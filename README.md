# SMART HOME – Full Stack IoT Monitoring Application

A modular, production-ready Smart Home monitoring system built with **FastAPI (Python)** and **React Native / Expo (TypeScript)**, designed to run with simulated telemetry (**MOCK MODE**) right away and seamlessly integrate with real **Arduino** sensors and a **Raspberry Pi 4** local server + monitor dashboard.

---

## 1. Project Architecture

```text
┌────────────────────┐      Serial / MQTT (Configurable)     ┌──────────────────────────────────┐
│   Arduino Board    │ ────────────────────────────────────▶ │         Raspberry Pi 4           │
│  (Sensors Node)    │   JSON Lines or Key=Value Frames      │  FastAPI + WebSockets + SQLite   │
└────────────────────┘                                       │  - Hardware Abstraction Layer    │
  • Temperature                                              │  - Alert & Cooldown Engine       │
  • Humidity                                                 │  - Camera Service (Decoupled)    │
  • Gas (Raw / State)                                        └───────────┬──────────────────────┘
  • Motion (PIR/State)                                                   │
                                           ┌─────────────────────────────┴──────────────────────┐
                                           ▼                                                    ▼
                           ┌───────────────────────────────┐                    ┌──────────────────────────────┐
                           │   Android Mobile App (Expo)   │                    │  RPi 4 Monitor (Kiosk Mode)  │
                           │  Dashboard, Sensors, Camera,  │                    │  Full-screen Web Dashboard   │
                           │  Alerts, History, Settings    │                    │  Auto-updating via WebSocket │
                           └───────────────────────────────┘                    └──────────────────────────────┘
```

### Hardware & Protocol Agnosticism
- **No assumed hardware specs**: Arduino board model, sensor models, gas calibration curves, camera protocol, and serial/MQTT framing are abstracted behind configurable interfaces (`HardwareTransport`, `ProtocolParser`, `CameraProvider`).
- **Gas sensor safety**: Displays raw readings (`raw_value`, `unit: "raw"`) and detection boolean state (`detected`) rather than fabricating ppm concentrations.
- **Strict mode isolation**: Every reading, alert, and system event stores `source_mode` (`"mock"` or `"hardware"`). Switching modes resets live snapshots and filters history/alerts so simulated data never mixes with real hardware data.
- **Decoupled camera module**: `CameraService` runs independently of Arduino sensor telemetry and shows a clear `"Camera Not Connected"` placeholder until a stream/snapshot URL is configured.

### Directory Structure

```text
SmarHomeApp/
├── backend/
│   ├── app/
│   │   ├── main.py                  # FastAPI entrypoint & /ws WebSocket endpoint
│   │   ├── config.py                # Pydantic Settings (.env support)
│   │   ├── state.py                 # AppServices dependency container
│   │   ├── api/                     # REST routers (sensors, alerts, camera, system)
│   │   ├── services/                # Arduino/Mock, Sensor, Alert, Notification, Camera
│   │   ├── models/                  # Pydantic v2 schemas
│   │   ├── database/                # Async SQLite persistence & history seeding
│   │   └── websocket/               # WebSocket connection manager
│   ├── docs/SCHEMA.md               # Documented REST & WebSocket JSON schemas
│   ├── tests/test_api.py            # Automated pytest suite
│   ├── requirements.txt
│   └── .env.example
├── mobile/
│   ├── app/
│   │   ├── _layout.tsx              # Providers & root stack (tabs + kiosk)
│   │   ├── kiosk.tsx                # Raspberry Pi 4 Monitor Kiosk Mode
│   │   └── (tabs)/                  # Dashboard, Sensors, Camera, Alerts, History, Settings
│   └── src/
│       ├── components/              # SensorCard, SensorLineChart (SVG), AlertCard, etc.
│       ├── context/                 # SettingsContext (AsyncStorage) & SmartHomeContext
│       ├── hooks/                   # Decoupled useCamera hook
│       ├── services/                # REST client, resilient WebSocket, Expo Notifications
│       ├── theme/                   # Modern dark (default) & light themes
│       └── types/                   # TypeScript interfaces matching backend schemas
├── package.json
└── README.md
```

---

## 2. Installation Instructions

### Prerequisites
- **Python 3.11+** (tested on Python 3.14)
- **Node.js 20+** and **npm**
- **Android Studio** (for Android Emulator testing) or **Expo Go** on a physical Android phone
- **WebStorm** (recommended for TypeScript / React Native development)

### Backend Setup (`backend/`)
```bash
cd backend
python3 -m venv .venv
# Or on Ubuntu systems without python3-venv ensurepip:
# python3 -m venv --without-pip .venv && python3 -m pip --python .venv/bin/python install -r requirements.txt

.venv/bin/pip install -r requirements.txt
cp .env.example .env
```

### Frontend Setup (`mobile/`)
```bash
cd mobile
npm install
```

---

## 3. Running the Application

### Start the FastAPI Backend
From the project root:
```bash
npm run backend:start
```
Or directly inside `backend/`:
```bash
cd backend
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```
Verify the server is running:
- Health check: `http://localhost:8000/api/health`
- Interactive Swagger docs: `http://localhost:8000/docs`

### Run Backend Tests
```bash
npm run backend:test
```

### Start the Mobile App (Expo)
From the project root:
```bash
npm run mobile:start
```
Or target a platform directly:
- **Android Emulator**: `npm run mobile:android`
- **Raspberry Pi Monitor / Browser Kiosk**: `npm run mobile:web`
- **TypeScript check**: `npm run mobile:typecheck`

---

## 4. Using MOCK MODE

By default, `OPERATION_MODE="mock"` in `backend/app/config.py` (and `.env.example`):
1. On first startup, the backend seeds realistic 30-day historical telemetry in SQLite (`source_mode='mock'`) so **1H / 24H / 7D / 30D** charts populate immediately.
2. `MockHardwareTransport` streams live temperature, humidity, gas raw values, and motion events every 3 seconds over `/ws`.
3. In the mobile app's **Sensors** screen (when `MOCK MODE` is active), you can trigger on-demand test scenarios:
   - **Gas Spike** (triggers `CRITICAL` alert + mobile notification)
   - **Motion Event** (triggers `MOTION` alert + updates motion history)
   - **High Temp / High Humidity** (triggers `WARNING` alerts)
   - **Disconnect Arduino** (triggers heartbeat watchdog -> `SYSTEM` alert & offline state)
   - **Reset Normal** (restores normal telemetry)
4. Switch between **MOCK MODE** and **REAL HARDWARE** at any time from **Settings → Operation Mode & Hardware** (or via `OPERATION_MODE="hardware"` in `.env`).

---

## 5. Connecting the Android Studio Emulator to the Backend

1. Start the FastAPI backend bound to `0.0.0.0:8000` (`npm run backend:start`).
2. Launch your Android Virtual Device (AVD) in **Android Studio**.
3. Run `npm run mobile:android` (press `a` in Expo CLI if needed).
4. Inside the Android Emulator, host `localhost` is mapped to **`10.0.2.2`** automatically — the app defaults to `10.0.2.2:8000` on Android.
5. On a **physical Android phone** on the same Wi-Fi network:
   - Find your host/Raspberry Pi LAN IP (e.g., `192.168.1.50`).
   - Open **Settings → Raspberry Pi Server Connection**, enter the LAN IP and port `8000`, tap **Test Connection**, then **Save & Reconnect**.

---

## 6. Deploying on Raspberry Pi 4

### A. Backend Service (`systemd`)
1. Copy `backend/` onto the Raspberry Pi 4 (e.g., `/opt/smarthome/backend`).
2. Create the Python virtualenv and install `requirements.txt`.
3. Create `.env` with `OPERATION_MODE="hardware"`, `HARDWARE_TRANSPORT="serial"` (or `"mqtt"`), `SERIAL_PORT="/dev/ttyUSB0"`, `SERIAL_BAUDRATE=9600`.
4. Ensure user permissions for serial access: `sudo usermod -aG dialout $USER`.
5. Create `/etc/systemd/system/smarthome-backend.service`:
   ```ini
   [Unit]
   Description=Smart Home IoT FastAPI Server
   After=network.target

   [Service]
   User=pi
   WorkingDirectory=/opt/smarthome/backend
   ExecStart=/opt/smarthome/backend/.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
   Restart=always
   RestartSec=3

   [Install]
   WantedBy=multi-user.target
   ```
   Enable and start:
   ```bash
   sudo systemctl enable --now smarthome-backend
   ```

### B. Raspberry Pi 4 Monitor Kiosk Mode
Build the static web dashboard on your dev machine or Pi:
```bash
cd mobile
npx expo export --platform web
```
Serve `mobile/dist` locally (e.g. `npx serve dist -l 3000` or Nginx) and launch Chromium in kiosk mode on the Pi's attached monitor pointing directly to `/kiosk`:
```bash
chromium-browser --kiosk --incognito http://localhost:3000/kiosk
```
The kiosk dashboard automatically connects to `ws://localhost:8000/ws`, displays all 5 sensor tiles, Raspberry Pi & Arduino status, active critical alerts, and updates in real time.

---

## 7. Hardware Integration Contract

When connecting the real Arduino sketch, configure either protocol in `backend/.env` or **Settings**:
- **JSON Lines (`HARDWARE_PROTOCOL="json"`)**:
  ```json
  {"temperature": 23.5, "humidity": 47.2, "gas_raw": 148, "gas_detected": false, "motion": false}
  ```
- **Key=Value (`HARDWARE_PROTOCOL="kv"`)**:
  ```text
  TEMP=23.5;HUM=47.2;GAS=148;MOTION=0
  ```
See [backend/docs/SCHEMA.md](backend/docs/SCHEMA.md) for the complete REST and WebSocket JSON message reference.
