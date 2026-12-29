# VisionQueue

Local-first, single-camera intelligent queue and crowd management system using real-time computer vision. Detects people with YOLO26, tracks them with ByteTrack, and provides live occupancy, queue, crowd, and alert analytics through a React dashboard — available both as a **free public browser web app** (on-device ONNX Runtime Web) and as a **local Python + GPU stack** (`python run.py`).

## Public Web Application (Free, Zero Installation)

Visitors can use VisionQueue directly in a modern desktop or mobile browser without installing Python, creating an account, or running a local server:

- **Primary URL:** **https://visionqueue.pages.dev/** *(Cloudflare Pages Free, root-hosted HTTPS CDN)*
- **Fallback URL:** `https://ramsamhith.github.io/Intelligent-queue-and-crowd-management/` *(GitHub Pages, deployed automatically via `.github/workflows/deploy-pages.yml`)*
- **How it works:**
  1. Open **https://visionqueue.pages.dev/** and click **Start Monitoring**.
  2. Grant browser camera permission and optionally pick a camera device.
  3. VisionQueue loads the real `yolo26n.onnx` (9.48 MB) end-to-end person detector in your browser using **ONNX Runtime Web** (`onnxruntime-web/wasm`, single-threaded WebAssembly SIMD for broad Android, iOS, and desktop compatibility without requiring COOP/COEP headers or the 28 MB JSEP/WebGPU artifact). Model and WASM assets are cached immutably via CDN headers and the browser Cache API.
  4. Multi-object tracking (**ByteTrack**), occupancy, debounced crowd levels, alerts, and local session history run completely on-device inside your browser tab.
- **Privacy & Isolation:** Video frames are processed strictly in your browser memory and are **never** uploaded to any server or stored permanently. Each browser tab has an isolated session ID and local history (`localStorage`, derived metrics only, bounded retention).
- **Local vs. Public Mode:** Public builds set `VITE_RUNTIME_MODE=browser` (`VITE_BASE_PATH=/` for Cloudflare Pages, `VITE_BASE_PATH=/Intelligent-queue-and-crowd-management/` for GitHub Pages). Local development (`npm run dev` with `python run.py`) defaults to `backend` mode unchanged.
- **Limitations on free browser hosting:**
  - Uses `yolo26n.onnx` (9.48 MB) instead of `yolo26m.onnx` (78 MB) for fast initial download and smooth browser performance.
  - Virtual line-crossing entry/exit counters and YuNet face detection remain local-backend features.
  - Browser inference runs single-threaded on CPU WASM, so FPS depends on the visitor's device hardware (adaptive freshness tolerance keeps bounding boxes smooth even below 1 FPS on mobile).
  - Historical sessions are stored locally in the visitor's browser, not in a shared cloud database.

### Deploying the Public Web App (Free Tier)

- **Cloudflare Pages (Primary — `https://visionqueue.pages.dev/`):**
  - Build command: `npm run build:cloudflare` (with root `frontend`, `DEPLOY_TARGET=cloudflare`, `VITE_RUNTIME_MODE=browser`, `VITE_BASE_PATH=/`, `NODE_VERSION=22`)
  - Output directory: `frontend/dist` (configured in `wrangler.toml`, security & immutable cache headers in `frontend/public/_headers`)
  - Manual/CLI deploy: `npx wrangler pages deploy frontend/dist --project-name=visionqueue --branch=main`
- **GitHub Pages (Fallback):**
  1. In GitHub repository **Settings → Pages**, set **Source** to **GitHub Actions**.
  2. Push to `main` (or trigger **Deploy VisionQueue to GitHub Pages** manually in the Actions tab).
  3. The workflow pulls `models/yolo26n.onnx` from Git LFS, runs frontend tests, copies the model and `onnxruntime-web` WASM assets via `npm run build:web`, and deploys `frontend/dist` to GitHub Pages over HTTPS.

## What VisionQueue Does (Local Full Stack)

- Real-time person detection using YOLO26m (ONNX Runtime, GPU-accelerated with CPU fallback)
- Multi-object tracking via ByteTrack with Kalman filter state estimation
- Detection quality filtering to reject false positives (tiny edge-clipped low-confidence detections)
- Instantaneous validated people count (`counts.current`)
- Cumulative distinct track instances (`counts.track_instances`) â€” diagnostic, not unique humans
- Entry/exit counting via virtual line crossings
- Peak occupancy tracking
- Debounced crowd state classification (LOW / MODERATE / HIGH / CRITICAL)
- Automated alert engine with severity-based notifications
- Session persistence to SQLite with WAL mode and foreign key enforcement
- Process ownership protection (prevents two live instances from sharing the same camera/database)
- Stale session reconciliation on startup (reclaims sessions left by crashed processes)
- Live dashboard with Canvas-based camera/track rendering
- Browser audio alert notifications via Web Audio API
- History viewer with measurement charts and event logs

## Why VisionQueue Exists

Physical spaces â€” lobbies, retail stores, transit hubs, event venues â€” need real-time visibility into queue length, crowd density, and occupancy. VisionQueue provides this from a single camera without cloud inference, keeping all processing local for latency, privacy, and cost reasons.

## Architecture

```
Camera / Video Source
      |
  Capture (OpenCV)
      |
  Preprocessing (letterbox, normalize)
      |
  YOLO26m Detection (ONNX Runtime)
      |
  Detection Quality Filter
      |
  ByteTrack (Kalman filter + IoU matching)
      |
  Occupancy / Counting / Line Crossing
      |
  Crowd Analytics / Scene Analysis
      |
  Reliability Watchdog / Alert Engine
      |
  LiveState
      |
  FastAPI REST + WebSocket
      |
  SQLite Persistence (WAL + FK enforcement)
      |
  React Frontend (Canvas rendering + Web Audio)
```

## Technology Stack

**Backend:**
- Python 3.11+
- FastAPI + Uvicorn
- OpenCV (camera capture, image processing)
- ONNX Runtime (YOLO26m inference, GPU via CUDA or CPU fallback)
- ByteTrack (multi-object tracking with Kalman filtering)
- SQLite (WAL mode, foreign key enforcement)
- NumPy, SciPy

**Frontend:**
- React 18 + TypeScript
- Vite 6 (dev server, build, proxy)
- Tailwind CSS v4
- Zustand (client state)
- TanStack Query (server state, history queries)
- Native WebSocket (live telemetry, track streaming)
- Canvas API (camera frame + track rendering)
- Web Audio API (alert notification sounds)

**Models:**
- `models/yolo26m.onnx` â€” default YOLO26m (COCO baseline)
- `models/yolo26m_crowd.onnx` â€” alternative crowd-optimized variant
- `models/face_detection_yunet_2023mar.onnx` â€” face presence detection (optional)

## Requirements

- Python 3.11 or 3.12
- Node.js 18+ and npm
- Windows 10/11 (primary platform)
- NVIDIA GPU with up-to-date driver recommended for GPU-accelerated inference
- CPU fallback is supported (slower)
- A webcam (index 0), video file, or RTSP stream as camera source

## Installation

### Backend

```powershell
git clone https://github.com/RamSamhith/intelligent-queue-and-crowd-management.git
cd intelligent-queue-and-crowd-management

python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

**CPU-only machines:** The default `requirements.txt` installs `onnxruntime-gpu` with CUDA support. If you do not have an NVIDIA GPU, edit `requirements.txt` and replace:

```
onnxruntime-gpu[cuda,cudnn]>=1.29.0,<2.0.0
```

with:

```
onnxruntime>=1.29.0,<2.0.0
```

Then run `pip install -r requirements.txt`.

### Frontend

```powershell
cd frontend
npm install
```

## Model Setup

Models are included in the repository under `models/`:

| File | Purpose |
|------|---------|
| `models/yolo26m.onnx` | Default YOLO26m person detector |
| `models/yolo26m_crowd.onnx` | Alternative crowd-optimized variant |
| `models/face_detection_yunet_2023mar.onnx` | Face presence detection |

The default model path is `models/yolo26m.onnx`. Override with `--model` or the `VISIONQUEUE_DETECTOR_MODEL_PATH` environment variable.

## Running

### Backend

From the project root:

```powershell
python run.py
```

**CLI arguments:**

| Argument | Default | Description |
|----------|---------|-------------|
| `--source` | `0` | Camera index (e.g. `0`), video file path, or stream URL |
| `--model` | `models/yolo26m.onnx` | ONNX model path |
| `--confidence` | `0.25` | Person detection confidence threshold |
| `--capacity` | None | Manual venue capacity for occupancy % |
| `--db-path` | `data/visionqueue.db` | SQLite database path |
| `--no-api` | False | Disable FastAPI backend (display only) |
| `--api-host` | `127.0.0.1` | FastAPI bind host |
| `--api-port` | `8000` | FastAPI bind port |
| `--headless` | False | Run without OpenCV window |
| `--window` | `VisionQueue Live` | OpenCV window title |
| `--width` | `1024` | Display width |
| `--height` | `768` | Display height |

Examples:

```powershell
python run.py                                    # Webcam, default model
python run.py --source video.mp4                 # Video file
python run.py --source rtsp://... --headless     # RTSP stream, no display
python run.py --model models/yolo26m_crowd.onnx  # Crowd model
python run.py --no-api --headless                # Headless, API disabled
```

### Frontend

```powershell
cd frontend
npm run dev
```

Open `http://localhost:5173` in a browser. The dev server proxies API and WebSocket requests to the backend at `http://127.0.0.1:8000`.

## Configuration

VisionQueue is configured through CLI arguments and the `CVPipelineConfig` dataclass. Key configurable values:

- **Camera source:** `--source` (webcam index, file path, or RTSP URL)
- **Detection model:** `--model` or `VISIONQUEUE_DETECTOR_MODEL_PATH` env var
- **Confidence threshold:** `--confidence` (default 0.25)
- **Venue capacity:** `--capacity` (enables occupancy percentage)
- **Database path:** `--db-path`
- **API host/port:** `--api-host`, `--api-port`

No environment variables are required for basic operation.

## Features

### Detection and Tracking
- YOLO26m person detection via ONNX Runtime
- ByteTrack multi-object tracking with Kalman filter
- Detection quality filter (rejects tiny edge-clipped low-confidence false positives)
- GPU acceleration with automatic CPU fallback

### Counting and Analytics
- Instantaneous people count (validated detections)
- Track instance count (cumulative ByteTrack IDs, diagnostic)
- Entry/exit counting via virtual line crossings
- Peak occupancy tracking
- Crowd state classification (LOW / MODERATE / HIGH / CRITICAL) with debouncing
- Scene analysis for calibrated capacity estimation

### Alerts
- Configurable alert rules with debounce and clear timers
- Critical occupancy alerts
- Camera detection failure alerts
- Browser audio notification sounds (Web Audio API)
- Sound preference persists across sessions
- No sound on initial active alert; sounds on new alerts after clearing

### Persistence
- SQLite with WAL mode for concurrent read/write
- Foreign key enforcement
- Session lifecycle tracking (RUNNING / STOPPED / FAILED)
- Measurement history with configurable intervals
- Event logging (entries, exits, crowd level changes, state transitions)
- Alert history
- Process ownership protection (prevents dual-process camera conflicts)
- Stale session reconciliation (reclaims crashed process sessions)

### Frontend Dashboard
- Real-time camera view with Canvas-based track overlay
- Live occupancy, crowd, and alert displays
- History view with measurement charts
- Diagnostics drawer (model, provider, GPU status)
- Keyboard shortcuts (D = diagnostics, M = mute alerts, O = occupancy)
- Dark/light theme toggle
- Accessible announcements for screen readers

## API Endpoints

### Health

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Liveness check |
| GET | `/health/ready` | Pipeline readiness (returns 503 if not ready) |

### Live State

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/status` | Pipeline and system status |
| GET | `/api/v1/live` | Complete current LiveState |
| GET | `/api/v1/frame` | Latest camera frame as JPEG |
| GET | `/api/v1/counts` | Current counting data |
| GET | `/api/v1/occupancy` | Current occupancy data |
| GET | `/api/v1/crowd` | Crowd analytics |
| GET | `/api/v1/alerts` | Active alerts |
| GET | `/api/v1/tracks` | Currently active tracks |

### Pipeline Control

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/v1/pipeline/start` | Start the CV pipeline |
| POST | `/api/v1/pipeline/stop` | Stop the CV pipeline |
| POST | `/api/v1/pipeline/reset` | Reset session state |

### History

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/sessions` | List sessions |
| GET | `/api/v1/sessions/{session_id}` | Get session details |
| GET | `/api/v1/history?session_id=...` | Measurement history |
| GET | `/api/v1/history/events?session_id=...` | Event history |
| GET | `/api/v1/history/alerts?session_id=...` | Alert history |

### WebSocket

| Path | Description |
|------|-------------|
| `/ws/live` | LiveState streaming (~25 Hz) |
| `/ws/tracks` | Track data streaming (~25 Hz) |
| `/api/v1/ws/live` | LiveState streaming (API prefix) |
| `/api/v1/ws/tracks` | Track data streaming (API prefix) |

## Testing

### Backend

```powershell
python -m pytest -q
```

### Frontend

```powershell
cd frontend
npm test          # Single run (vitest run)
npm run test:watch  # Watch mode
```

### Frontend Build

```powershell
cd frontend
npm run build     # tsc && vite build
```

## Project Structure

```
intelligent-queue-and-crowd-management/
â”œâ”€â”€ run.py                          # Application launcher
â”œâ”€â”€ requirements.txt                # Python dependencies
â”œâ”€â”€ models/                         # ONNX model files
â”‚   â”œâ”€â”€ yolo26m.onnx               # Default person detector
â”‚   â”œâ”€â”€ yolo26m_crowd.onnx         # Crowd-optimized variant
â”‚   â””â”€â”€ face_detection_yunet_2023mar.onnx
â”œâ”€â”€ visionqueue/                    # Backend Python package
â”‚   â”œâ”€â”€ api/                        # FastAPI REST + WebSocket
â”‚   â”œâ”€â”€ camera/                     # Camera capture (OpenCV)
â”‚   â”œâ”€â”€ detection/                  # YOLO26m detector + quality filter
â”‚   â”œâ”€â”€ tracking/                   # ByteTrack + Kalman filter
â”‚   â”œâ”€â”€ counting/                   # Occupancy, line crossing, sessions
â”‚   â”œâ”€â”€ analytics/                  # Crowd + scene analytics
â”‚   â”œâ”€â”€ alerts/                     # Alert engine + debouncer
â”‚   â”œâ”€â”€ reliability/                # System health watchdog
â”‚   â”œâ”€â”€ roi/                        # Region of interest
â”‚   â”œâ”€â”€ persistence/                # SQLite database + repository
â”‚   â”œâ”€â”€ evaluation/                 # Evaluation framework
â”‚   â””â”€â”€ viewer/                     # OpenCV operator display
â”œâ”€â”€ frontend/                       # React + TypeScript dashboard
â”‚   â”œâ”€â”€ src/
â”‚   â”‚   â”œâ”€â”€ app/                    # App shell + entry point
â”‚   â”‚   â”œâ”€â”€ components/             # UI components
â”‚   â”‚   â”œâ”€â”€ hooks/                  # React hooks
â”‚   â”‚   â”œâ”€â”€ queries/                # TanStack Query definitions
â”‚   â”‚   â”œâ”€â”€ rendering/              # Canvas rendering engine
â”‚   â”‚   â”œâ”€â”€ state/                  # Zustand stores + logic
â”‚   â”‚   â”œâ”€â”€ transport/              # WebSocket + frame polling
â”‚   â”‚   â”œâ”€â”€ types/                  # TypeScript contracts
â”‚   â”‚   â””â”€â”€ styles/                 # Tailwind CSS
â”‚   â”œâ”€â”€ tests/                      # Frontend test suite
â”‚   â”œâ”€â”€ package.json
â”‚   â”œâ”€â”€ vite.config.ts
â”‚   â””â”€â”€ tsconfig.json
â”œâ”€â”€ tests/                          # Backend test suite
â”œâ”€â”€ docs/                           # Project documentation
â””â”€â”€ scratch/                        # Development tools (not for production)
```

## Privacy

VisionQueue processes all video locally. No frames, detections, or analytics are sent to external servers. The system uses anonymous track IDs â€” no biometric identification, face recognition, or personal data is collected. The SQLite database remains on the local machine.

## Limitations

- **Single camera (V1):** Multi-camera support is not yet implemented.
- **Camera angle and lighting:** Detection accuracy depends on camera placement, lighting conditions, and occlusion.
- **Dense crowds:** Performance degrades in very dense crowds where people heavily overlap.
- **Detector errors:** The YOLO26m model may produce false positives or missed detections in uncommon scenarios.
- **Tracking errors:** ByteTrack may switch IDs when people cross or occlude each other.
- **Line crossing configuration:** Virtual line placement is fixed at pipeline configuration time.
- **CPU performance:** GPU acceleration is recommended for real-time performance; CPU inference is significantly slower.
- **Browser audio:** Some browsers block auto-playing audio. The alert sound may require user interaction before first play.

## Troubleshooting

**Backend port unavailable:**
Change the port with `--api-port 8001`.

**Frontend proxy ECONNREFUSED:**
Ensure the backend is running on `http://127.0.0.1:8000` before starting the frontend dev server.

**Python environment issues:**
Ensure you are using Python 3.11+ and have activated the virtual environment.

**Model not found:**
Verify `models/yolo26m.onnx` exists. The model files are included in the repository (tracked via Git LFS).

**CUDA unavailable:**
If `CUDAExecutionProvider` is missing from ONNX Runtime providers, verify your NVIDIA driver and CUDA installation. The system falls back to CPU automatically.

**Camera unavailable:**
Check that the camera is not in use by another application. For USB cameras, try `--source 1` or higher index.

**Another process owns camera/database:**
VisionQueue enforces single-process ownership per camera/database. Stop any other VisionQueue instance using the same database, or use a different `--db-path`.

**Browser audio blocked:**
Click anywhere on the page to enable audio context, then alert sounds will play.

## License

This project is licensed under the [MIT License](LICENSE). Third-party dependencies and pretrained model files may have separate licensing terms.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make changes with tests
4. Run `python -m pytest -q` (backend) and `cd frontend && npm test` (frontend)
5. Submit a pull request

## Current Status

V1.0.0 â€” Core pipeline operational: detection, tracking, counting, crowd analytics, alerts, persistence, REST/WebSocket API, and React frontend dashboard.
