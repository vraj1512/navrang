# Jewellery Retail ERP

A web-based ERP for a jewellery retail business. It covers billing and invoicing, gold rate tracking, inventory and stock management, firm-scoped records, a public customer portal with order tracking, and WhatsApp notifications. Optional integrations add payment links, AI-assisted features, and printing workflows.

## Architecture

- **Backend**: Python 3.11, FastAPI, MongoDB (Motor), and Redis for caching and rate limiting. Background workers run scheduled jobs for rates, reminders, and notifications.
- **Frontend**: React 19, Vite 7, and Tailwind CSS. Built as a PWA with offline and push notification support, and served by nginx in containers.
- **Storage**: MongoDB for application data, object storage for images, and Redis for cache and locks.
- **Deployment**: Docker Compose runs the database, Redis, API, scheduler workers, and frontend. A `deploy.sh` helper supports a single-host deployment.
- **Optional integrations**: WhatsApp messaging, payment links, gold rate feeds, object storage, and AI services. These are configured through environment variables and require their own credentials or feature flags.

## Project structure

| Path | Purpose |
| --- | --- |
| `backend/` | FastAPI application (`app/`), tests (`tests/`), maintenance scripts (`scripts/`), dependencies, and Dockerfile |
| `frontend/` | React and Vite client (`src/`), PWA assets (`public/`), tests alongside source files, Dockerfile, and nginx config |
| `deploy/` | Deployment helpers and setup notes for auxiliary services |
| `docs/` | Operational runbooks, architecture notes, and feature documentation |
| `android/` | Android scanner companion app sources |
| `print_bridge/` | Local tag printing bridge |
| `widgets/` | Native home-screen widget sources for Android and iOS |
| `docker-compose.yml` | Stack definition for local or single-host use |
| `deploy.sh` | Deployment helper script |

## Local development

### Prerequisites

- Python 3.11
- Node.js 22 or newer with npm
- MongoDB and Redis, either local or provided by Docker Compose

### Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Fill in local values in .env. Never commit .env.
uvicorn server:app --reload --port 8000
```

### Frontend

```bash
cd frontend
npm ci --legacy-peer-deps
cp .env.example .env
# Set REACT_APP_BACKEND_URL to your local API URL, for example http://localhost:8000
npm start
```

### Tests

```bash
cd backend
pip install -r requirements.txt
pytest
```

```bash
cd frontend
npm ci --legacy-peer-deps
REACT_APP_BACKEND_URL=http://localhost:8000 npx vitest run
```

`npm run build` produces the frontend production build. CI runs the backend test suite, the frontend test suite, and the frontend build on every push and pull request to `main`.

## Docker Compose

The root `docker-compose.yml` starts MongoDB, Redis, the API, scheduler workers, and the frontend. It reads a `.env` file from the repository root. Provide your own values for the database and cache credentials and the application variables listed in `backend/.env.example`.

Persistent data lives in named volumes. Do not run `docker compose down -v` on any environment that holds data you need.

## Security

Please report vulnerabilities privately. Do not open a public issue for a security problem. See [SECURITY.md](SECURITY.md) for scope, reporting steps, and expectations.
