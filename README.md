# AIFlowPilot

Proactive agent console for watching AI flow runs and failures.

- **Backend** — FastAPI (`backend/`), in-memory store seeded with flows, runs, and agent findings. A background watcher finishes live runs, fires scheduled runs, and raises findings on failures.
- **Frontend** — React + TypeScript + Vite + Tailwind CSS v4 (`frontend/`), hrfna editorial-enterprise design system.

## Run it

Backend (port 8000, configured via `backend/.env` — see `backend/.env.example`):

```bash
cd backend
cp -n .env.example .env
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m app.main
```

Frontend (port 5173, proxies `/api` → 8000):

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

## API

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Liveness |
| GET | `/api/stats` | 24h run/failure/success aggregates |
| GET | `/api/agent/status` | Watcher mode, last sweep |
| GET | `/api/flows` | Flows with success rate + open findings |
| GET | `/api/runs?status=&flow_id=&limit=` | Run list |
| GET | `/api/runs/{id}` | Run detail with steps |
| POST | `/api/flows/{id}/runs` | Trigger a run |
| GET | `/api/findings?status=` | Agent findings |
| POST | `/api/findings/{id}/acknowledge` | Acknowledge finding |
| POST | `/api/findings/{id}/resolve` | Resolve finding |

## Shortcuts

`1` Overview · `2` Flows · `3` Runs · `4` Agent. Drag the dock grip to snap it to any edge; double-click to transpose.
