# AI-FlowPilot

AI-FlowPilot is an AI-powered operations assistant that provides a single view of enterprise jobs, application logs, data quality issues, and store credit exceptions. It collects information from multiple sources, analyzes issues, identifies possible causes, and recommends the next best action. Recommendations are delivered through dashboards and Microsoft Teams, helping support teams respond faster. A key principle of this solution is human approval. The AI provides recommendations, but all operational actions remain under human control. After approval, the outcome is verified and reported back to the team.



# Problem statement
# Use case 1:
Today, developers and support teams spend a lot of time monitoring jobs, reviewing logs, troubleshooting failures, and coordinating fixes across multiple teams. When something goes wrong, information is spread across different tools and systems. Teams need to manually identify the root cause, decide on the next action, communicate with stakeholders, and track the issue until it is resolved. This process is time-consuming, increases operational effort, and can delay business processes. My goal is to simplify and accelerate this process using AI-assisted operationsProactive agent console for watching AI flow runs and failures.

# Use case 2:
Monitoring and debugging agent which will identify missing or incorrect store credits. Store credit is basically a process where store gets money when a sales/purchase is executed based on the agreement between vendor and store or store and supplier. If credits are missing or incorrect because of any reasons like supplier is missing or vendor and item setup issue then a developer will have to spend lot of time debugging processes to identified root cause. So here the Agent will identify missing and incorrect credits, does all debugging, identify root cause and sends notification via teams or email with detailed investigation on where process went wrong along with options to take next steps to fix the issue.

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
