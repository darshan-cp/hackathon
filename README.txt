# Hackathon full-stack (Express + Angular 12 + MongoDB)

## Prompt & AI behavior

For a full description of Whisper, GPT prompts, JSON contract, repair pass, and scoring: see **[PROMPT_LOG.md](./PROMPT_LOG.md)**.

## Folder structure

```
D:\CP\hackathon\
├── backend/
│   ├── .env                 # Create from .env.example (gitignored)
│   ├── .env.example
│   ├── uploads/             # Local stored files (.gitkeep only in repo)
│   ├── package.json
│   └── src/
│       ├── server.js
│       ├── app.js
│       ├── config/          # env, database
│       ├── models/          # Mongoose User, Call
│       ├── services/        # call.service
│       ├── controllers/     # health, upload, call
│       ├── routes/
│       ├── middlewares/     # auth (JWT), multer upload, errorHandler
│       └── utils/           # logger, AppError, serializers
├── frontend/
│   ├── proxy.conf.json      # Proxies /api and /uploads → :5000
│   └── src/app/
│       ├── models/          # API DTO types
│       ├── services/api.service.ts
│       ├── components/      # metric-card, keyword-list, Chart.js charts
│       ├── pages/           # login, signup, dashboard, upload, call-detail
│       ├── guards/          # AuthGuard, GuestGuard, RoleGuard
│       ├── interceptors/    # Bearer token + 401 → logout
│       └── app-routing.module.ts
└── shared/
    └── src/types/api.types.ts
```

## Prerequisites

- Node.js 18+
- MongoDB (see `MONGODB_URI` in `.env`)

## Installation

```powershell
cd D:\CP\hackathon\backend
copy .env.example .env
npm install

cd D:\CP\hackathon\frontend
npm install
```

## Run

**API — port 5000**

```powershell
cd D:\CP\hackathon\backend
npm start
```

**Angular — port 4200**

```powershell
cd D:\CP\hackathon\frontend
npm start
```

## Authentication

- **User** collection: `email` (unique), `passwordHash`, `role`: `user` | `admin`, timestamps. Sign-up always creates `user`; promote admins with `npm run seed:admin` (see `backend/.env.example`: `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`).
- **JWT**: set `JWT_SECRET` in `backend/.env` (required in production). Responses include `accessToken` and `user: { id, email, role }`.
- **Public API**: `GET /api/health`, `POST /api/auth/signup`, `POST /api/auth/login`.
- **Protected API** (Bearer `Authorization`): everything else, including `GET /api/auth/me`, dashboard, calls, analysis, upload.
- **Angular**: `AuthGuard` on `/dashboard`, `/upload`, `/calls/:id`; `GuestGuard` on `/login` and `/signup`; `RoleGuard` available for routes with `data: { roles: ['admin'] }` (wire to admin-only pages when you add them).

## API (JSON)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | `{ success, data: { status, timestamp, service } }` |
| POST | `/api/auth/signup` | Body `{ email, password }` → `{ user, accessToken }` |
| POST | `/api/auth/login` | Body `{ email, password }` → `{ user, accessToken }` |
| GET | `/api/auth/me` | **Auth required** — current user from JWT |
| POST | `/api/upload` | Multipart field `file` (+ optional `duration`, `transcript`) — **Auth required** |
| GET | `/api/calls` | `{ success, data: { calls, count } }` |
| GET | `/api/calls/:id` | `{ success, data: { call } }` |
| GET | `/api/calls/:id/analysis` | Same as below (legacy path) |
| GET | `/api/analysis/:callId` | `{ success, data: { analysis } }` (after GPT run) |
| GET | `/api/dashboard/metrics` | Totals & averages (`Call` + `Analysis` aggregations) |
| GET | `/api/dashboard/charts?days=90` | Sentiment buckets + daily score trend (windowed) |

Errors: `{ success: false, error: { code, message } }`

Static files: `GET /uploads/<filename>` (same origin as API).

CORS: `CORS_ORIGIN` in `.env` (default `http://localhost:4200`).

### Transcription (Whisper)

- Set `OPENAI_API_KEY` in `backend/.env`.
- **ffmpeg** must be on `PATH` when uploading **video** (audio is sent to Whisper directly).
- After upload, status is `processing`; the in-memory queue runs Whisper (with retries), then sets `completed` and saves `transcript`, or `failed` on persistent errors.
- Tune `TRANSCRIPTION_CONCURRENCY`, `TRANSCRIPTION_MAX_RETRIES`, `TRANSCRIPTION_RETRY_BASE_MS`, `WHISPER_MODEL` in `.env`.

### Call analysis (GPT)

- After Whisper completes, `aiAnalysis.service` runs with `GPT_ANALYSIS_MODEL` (default `gpt-4o-mini`), `response_format: json_object`, plus a repair pass if JSON is invalid.
- Results are stored in the **Analysis** collection (`callId` unique) with **`overall_score` (0–100)** computed by **`callScore.service`**: weighted blend of **sentiment** (sub-score from `sentiment_score`), **communication quality**, **problem handling**, and **technical knowledge** (each mapped via configurable tier → points).
- Tune scoring with **`CALL_SCORE_W_*`**, **`CALL_SCORE_WEIGHTS_JSON`**, **`CALL_SCORE_TIER_POINTS_JSON`**, or **`CALL_SCORE_CONFIG`** (see `backend/.env.example`).
- Fetch via `GET /api/analysis/:callId` or `GET /api/calls/:id/analysis`.

**Business questionnaire coverage**

- The **Common Sales Question Library** is client-configurable via **`SALES_QUESTIONS_JSON`** in `backend/.env` (array of `{ "id", "text" }`, or `{ "questions": [...] }`). If unset, the default kitchen-cabinet **Q1–Q15** list from `backend/src/config/salesQuestions.js` is used.
- GPT returns per-question **`covered`** + **`evidence`**; the API merges this with the current library as **`sales_question_rows`** and **`questionnaire_coverage_pct`** (0–100).

## Frontend routes

- `/login`, `/signup` — JWT session (token in `localStorage`)
- `/dashboard` — health + metrics (auth required)
- `/upload` — `POST /api/upload` (auth required)
- `/calls/:id` — call detail (auth required)
