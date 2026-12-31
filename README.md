# F1 24 Custom Halo HUD

> Ultra-lightweight, transparent, click-through telemetry HUD overlay for **EA SPORTS™ F1 24** on Windows.  
> Built with a zero-copy Python `asyncio` UDP decoder, sub-millisecond FastAPI WebSocket streaming, a high-DPI HTML5 Canvas Halo renderer (**Stealth AR Minimal**), and native Win32 DWM transparency.

---

## Overview

**F1 24 Custom Halo HUD** is a real-time sim racing telemetry system that decodes native EA SPORTS™ F1 24 binary UDP packets at 60 Hz and renders a curved Halo-hugging telemetry ribbon directly over the cockpit view.

### Key Features
- **Stealth AR Minimal Halo Renderer:** High-DPI HTML5 Canvas 2D renderer (`1200x480` virtual, 2x DPR) curved to match the cockpit Halo with live RPM bar, compact DRS pill, speed (`KM/H`), tyre compound & lap counter, live nearby driver deltas, ERS bar, throttle/brake bars, and an active gear strip (`N 1 2 3 4 5 6 7 8` + dynamic `R`).
- **Real-Time F1 24 Binary UDP Telemetry:** Zero-copy little-endian decoding for Packet IDs `1` (Session), `2` (LapData), `4` (Participants), `6` (CarTelemetry), and `7` (CarStatus).
- **Zero-Backpressure Streaming:** `asyncio.Queue(maxsize=1)` dropping queue guarantees the latest telemetry frame is always delivered without lag buildup (< 0.05 ms internal broadcast latency).
- **Native Windows Transparency & Click-Through:** `pywebview` shell with Win32 DWM frame extension, `SetWindowRgn` clipping, `WS_EX_TRANSPARENT` click-through toggle (`F8`), free mouse dragging when unlocked, and a 4 Hz `HWND_TOPMOST` watchdog for borderless-windowed games.
- **Interactive Web Studio:** Built-in browser studio (`http://127.0.0.1:8765/`) with live color/opacity/scale customization, team presets, and a 60 Hz Monza telemetry simulator synced in real time with the desktop overlay.

---

## System Architecture

```text
                  ┌──────────────────────────────────────┐
                  │       EA SPORTS™ F1 24 (Game)        │
                  │   or In-Process Monza Simulator      │
                  └──────────────────┬───────────────────┘
                                     │ UDP Datagrams (Port 20778)
                                     │ Packet IDs 1, 2, 4, 6, 7
                                     ▼
          ┌──────────────────────────────────────────────────────┐
          │          TELEMETRY BACKEND (Python / FastAPI)        │
          │  - asyncio.DatagramProtocol (Zero-Copy UDP Reader)   │
          │  - Little-Endian struct.unpack (F1 24 Spec)          │
          │  - Dropping Queue (maxsize=1, Zero Backpressure)     │
          │  - WebSocket Broadcaster + REST Config API           │
          └──────────────────────────┬───────────────────────────┘
                                     │ ws://127.0.0.1:8765/ws/telemetry
                                     │ 60 Hz JSON Telemetry & Config Updates
                                     ▼
          ┌──────────────────────────────────────────────────────┐
          │        FRONTEND RENDERER (Overlay + Web Studio)      │
          │  - Shared HTML5 Canvas 2D Engine (halo.js)           │
          │  - Win32 pywebview Transparent Shell (run_overlay.py)│
          │  - Click-Through (F8) + 4 Hz TOPMOST Watchdog        │
          └──────────────────────────────────────────────────────┘
```

---

## Repository Structure

```text
f1-custom-hud/
├── backend/
│   ├── protocol/
│   │   ├── f124_packets.py        # F1 24 binary packet structs & zero-copy unpacker
│   │   ├── f118_packets.py        # Legacy F1 2018 packet definitions
│   │   └── mock_producer.py       # 60 Hz Monza telemetry simulator
│   ├── static/
│   │   ├── halo.js                # High-DPI Canvas 2D Stealth AR Halo HUD renderer
│   │   ├── halo-model.js          # Telemetry normalization, color/unit helpers
│   │   ├── halo.css               # Shared overlay styles
│   │   ├── overlay.html           # Transparent desktop HUD entry point
│   │   ├── index.html             # Web Studio configurator & live preview
│   │   ├── studio.js              # Studio state, presets & simulator controls
│   │   └── studio.css             # Studio styling
│   ├── tests/
│   │   ├── test_packet_unpack.py  # Binary packet unpacking unit tests
│   │   ├── test_ws_performance.py # Async WebSocket latency & backpressure tests
│   │   └── test_tauri_config.py   # Static configuration validation tests
│   ├── requirements.txt           # Backend Python dependencies
│   └── server.py                  # Async UDP listener, FastAPI REST & WebSocket server
├── scripts/
│   ├── test_halo.mjs              # Node.js unit & Canvas runtime smoke tests for halo.js
│   ├── harness_live.py            # Live localhost UDP -> WebSocket integration harness
│   └── create_desktop_shortcut.ps1
├── run_overlay.py                 # Native Windows transparent overlay launcher (Win32)
├── hud_config.json                # Persisted HUD theme, colors, opacity & scale
├── requirements.txt               # Root Python dependencies
├── pytest.ini                     # Pytest configuration
├── instalar_no_pc.bat             # One-click Windows setup script (.venv + shortcut)
├── iniciar_hud.bat                # Launch backend + floating desktop overlay
├── iniciar_studio.bat             # Launch backend + open Web Studio in browser
└── reiniciar_hud.bat              # Restart backend + desktop overlay
```

---

## Quick Start (Windows)

### Prerequisites
- **Python 3.10+** (tested on Python 3.12)
- **Node.js 18+** *(optional — only needed to run the JavaScript unit tests)*

### 1. Clone and Set Up Environment

```powershell
git clone https://github.com/augdev1/custom_f1_hud.git
cd custom_f1_hud

python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

*(Alternatively, double-click `instalar_no_pc.bat` on Windows to automate `.venv` creation, dependency installation, and desktop shortcut setup.)*

### 2. Run the Telemetry Server & Overlay

**Option A — Launch via batch scripts:**
- `iniciar_hud.bat` — starts the backend server (`127.0.0.1:8765`, UDP `20778`) and opens the transparent floating HUD overlay.
- `iniciar_studio.bat` — starts the backend server and opens the Web Studio at `http://127.0.0.1:8765/`.

**Option B — Launch manually in PowerShell:**
```powershell
# Terminal 1: Start the telemetry backend
.\.venv\Scripts\python.exe -m backend.server

# Terminal 2: Start the transparent desktop overlay
.\.venv\Scripts\python.exe run_overlay.py
```

---

## F1 24 In-Game Telemetry Settings

In **EA SPORTS™ F1 24**, open **Game Options → Settings → Telemetry Settings** and configure:

| Setting | Value |
| :--- | :--- |
| **UDP Telemetry** | `On` |
| **UDP Broadcast Mode** | `Off` |
| **UDP IP Address** | `127.0.0.1` |
| **UDP Port** | `20778` |
| **UDP Send Rate** | `60 Hz` |
| **UDP Format** | `2024` |

> Port overrides are supported via environment variables: `F1_UDP_PORT` (default `20778`), `API_HOST` (default `127.0.0.1`), and `API_PORT` (default `8765`).

---

## HUD Controls & Shortcuts

- **`F8`**: Toggles between **Move Mode** (drag the HUD freely anywhere on screen) and **Race Mode** (locked, controls hidden, 100% click-through into the game).
- **Web Studio (`http://127.0.0.1:8765/`)**: Customize panel background, accent border, text, gear, ERS, throttle/brake colors, opacity, scale, and toggle the built-in 60 Hz Monza simulator.

---

## Running Tests

### Python Test Suite (Unit, Async WebSocket & Performance)
```powershell
.\.venv\Scripts\python.exe -m pytest -v -p no:cacheprovider
```

### Frontend Renderer Tests (Model + Canvas Smoke Test)
```powershell
node --test scripts/test_halo.mjs
```

### Live UDP → WebSocket Integration Harness
With `backend.server` running locally and no game/simulator active:
```powershell
.\.venv\Scripts\python.exe -m scripts.harness_live
```
Sends 1,200 binary F1 24 UDP packets over localhost, validates speed, gear, throttle, brake, DRS, ERS, dual WebSocket payload compatibility, and stale-signal detection, writing a JSON report to `scratch/harness-live.json`.

---

## Performance Benchmarks

Measured under continuous 60 Hz binary UDP telemetry load:

| Metric | Target | Measured |
| :--- | :--- | :--- |
| **Mean WebSocket Broadcast Latency** | `< 5.0 ms` | `~0.025 ms` |
| **P99 WebSocket Broadcast Latency** | `< 10.0 ms` | `~0.045 ms` |
| **Queue Depth Under Burst** | `<= 1 frame` | `<= 1 frame` (Zero Backpressure) |
| **UI Render Rate** | `60 FPS` | `60 FPS` |

---

## Tech Stack

- **Backend:** Python 3.12, FastAPI, Uvicorn, `asyncio`, `websockets`, `struct`
- **Desktop Overlay:** `pywebview`, Win32 API (`ctypes`), DWM Transparency & `SetWindowRgn`
- **Frontend:** Vanilla ES Modules, HTML5 Canvas 2D, CSS3 (zero frontend build step required to run the HUD)
- **Testing:** `pytest`, `pytest-asyncio`, `httpx`, Node.js `node:test`

---

## License

This project is licensed under the [MIT License](LICENSE).
