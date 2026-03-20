# Prompt log — Hackathon call QA stack

This document explains **every place the application talks to OpenAI** (or depends on model-shaped output): what the prompts are for, how they are built, what comes back, and how that flows through the rest of the app. Use it for onboarding, debugging odd analysis results, or changing behavior safely.

**Source of truth:** prompt strings live in code (`backend/src/services/aiAnalysis.service.js`). This file summarizes behavior; when in doubt, read the implementation.

---

## End-to-end flow

After a user uploads audio/video, the backend:

1. **Transcribes** with the Whisper API (no custom text prompt; file + model only).
2. Optionally **infers participant names** with a small GPT JSON call (only if agent or customer name is missing on the call).
3. Runs **call analysis** with GPT: a large system + user prompt pair, strict JSON output, optional **repair** pass if parsing fails.
4. **Scores** the call with deterministic logic (`callScore.service`) from GPT’s qualitative fields; **merges** sales-question coverage for the API response (`salesQuestions` helpers).

```mermaid
flowchart LR
  Upload[Upload / transcript] --> Whisper[Whisper API]
  Whisper --> T[Transcript text]
  T --> Names{Missing names?}
  Names -->|yes| NameGPT[Name inference GPT]
  Names -->|no| Analysis[Analysis GPT]
  NameGPT --> Analysis
  Analysis --> Score[callScore.service]
  Analysis --> DB[(Analysis + Call in MongoDB)]
  Score --> DB
```

---

## Environment variables that affect AI behavior

| Variable | Role |
|----------|------|
| `OPENAI_API_KEY` | Required for Whisper, name inference, and analysis. If missing, transcription is skipped/failed and analysis does not run. |
| `WHISPER_MODEL` | Whisper model id (default `whisper-1`). |
| `GPT_ANALYSIS_MODEL` | Chat model for **name inference** and **call analysis** (default `gpt-4o-mini`). |
| `SALES_QUESTIONS_JSON` | Injected into the analysis **user** prompt as the client “sales question library”; if unset, defaults in `backend/src/config/salesQuestions.js` (Q1–Q15). |

Concurrency and retries for Whisper only: `TRANSCRIPTION_CONCURRENCY`, `TRANSCRIPTION_MAX_RETRIES`, `TRANSCRIPTION_RETRY_BASE_MS`.

---

## 1. Whisper transcription

**File:** `backend/src/services/transcription.service.js`  
**API:** `client.audio.transcriptions.create({ file, model })`

There is **no application-defined text prompt**. The model receives the audio (or ffmpeg-extracted MP3 from video). Tuning is limited to model choice and preprocessing (mono 16 kHz MP3 for video).

**Why it matters:** Everything downstream (analysis prompts, scoring) assumes the transcript is the ground truth from this step.

---

## 2. Participant name inference (optional GPT call)

**File:** `backend/src/services/aiAnalysis.service.js` — `inferParticipantNamesFromTranscript`  
**Triggered from:** `backend/src/services/transcription.queue.js` after Whisper succeeds, **only if** either `agentName` or `customerName` is empty on the call record.

**API settings:** `temperature: 0.1`, `response_format: { type: 'json_object' }`, model from `GPT_ANALYSIS_MODEL`.

**System message (intent):**

- Read a support/sales call transcript.
- Return **one** JSON object with keys `agent_name` and `customer_name` (strings).
- Agent = company employee/representative if clearly stated; else `""`.
- Customer = caller/client/person/company name if clearly stated; else `""`.
- Short natural labels; **do not invent** unsupported names.
- No extra keys, no markdown.

**User message:** `Transcript:\n` + clipped transcript (max **14,000** characters; remainder replaced with `[...]`).

**Output use:** Patches `Call.agentName` / `Call.customerName` when previously empty; those values are later passed into the main analysis user prompt as speaker hints.

---

## 3. Main call analysis (primary GPT prompts)

**File:** `backend/src/services/aiAnalysis.service.js` — `buildAnalysisSystemPrompt`, `buildAnalysisUserPrompt`, `buildAnalysisPrompts`, `runGptAnalysis`, `requestAnalysisCompletion`

**When:** After transcription, `runAnalysisForCall` loads the call and runs `runGptAnalysis` with `durationSeconds`, `agentName`, and `customerName` from the call document.

**API settings:** `temperature: 0.2`, `response_format: { type: 'json_object' }`, model from `GPT_ANALYSIS_MODEL`.

### 3.1 System prompt (role + JSON contract)

The system message defines the assistant as an **expert QA analyst** for customer–agent phone or support calls. It instructs the model to:

- Analyze **only** the transcript supplied in the user message.
- Return a **single JSON object** with **exactly** the keys listed in `ANALYSIS_FIELD_KEYS` in code (no extra keys, no markdown, no commentary).

**Keys and semantics** (abbreviated; full type rules are in code):

| Key | Expected shape |
|-----|----------------|
| `summary`, `sentiment`, `agent_talk_time`, `customer_talk_time`, `communication_quality`, `technical_knowledge`, `problem_handling` | Strings |
| `sentiment_score` | Number, **0–1** (decimal; 0 very negative, 1 very positive) |
| `keywords`, `top_keywords`, `positive_observations`, `negative_observations`, `action_items` | Arrays of strings |
| `business_questions_asked`, `follow_up_questions` | Booleans |
| `transcript_segments` | Array of `{ time_mmss, speaker, text }` — speaker ∈ `agent` \| `customer` \| `unknown` |
| `sales_question_coverage` | Array of `{ id, covered, evidence }` aligned to the **library** ids from the user message |

**Guidelines in the system prompt include:** chronological segments, timestamp estimation using duration when provided, speaker labeling using names from the user message when provided, qualitative talk-time split, `top_keywords` (up to 5) vs broader `keywords`, and filling `sales_question_coverage` from the client library when present (else `[]`). Empty/unusable transcripts → empty/zero/false defaults.

### 3.2 User prompt (dynamic context + transcript)

Built by `buildAnalysisUserPrompt`:

1. **Speaker names** (optional section): if `agentName` or `customerName` is set in context, a short “Speaker names” block tells the model how to label `transcript_segments.speaker`.
2. **Recording duration** (optional): if `durationSeconds` is a positive number, a line instructs realistic MM:SS timestamps from `00:00` through the window.
3. **Client sales question library** (optional): if `SALES_QUESTIONS_JSON` / default library loaded in env has entries, a section lists each `id: text` and explains how to set `covered` and `evidence`.
4. **Call transcript:** fenced in triple backticks, clipped to **120,000** characters with a `[TRUNCATED]` suffix if longer.

The **sales library** passed into analysis is `getEnv().salesQuestionLibrary` (not the call-specific patch alone), so the questionnaire in the prompt matches server config at analysis time.

### 3.3 Repair pass (second completion)

If the first response does not parse as valid JSON matching the pipeline, the service logs a warning and sends a **second** request with:

- **Same system prompt** as the main analysis.
- **User message:** instructions to return **only** one valid JSON object with the **same schema**, no markdown, followed by the **raw invalid text** (trimmed to 24,000 characters).

If the repair pass still fails, the app stores a **default-shaped** payload and sets **overall score to 0** for that analysis (see `runAnalysisForCall`).

---

## 4. How model output becomes API / UI data

| Step | What happens |
|------|----------------|
| **Parse & coerce** | `parseAnalysisResponse` / `normalizeAnalysisPayload` strip fences, parse JSON, coerce types, cap array lengths, merge `sales_question_coverage` with the configured library (missing ids logged as warnings). |
| **Score** | `computeCallScore` maps sentiment + qualitative dimensions into a 0–100 **overall_score** using `CALL_SCORE_*` env config (`callScore.service`). |
| **Serialize** | `serializeAnalysis` adds `sales_question_rows` and `questionnaire_coverage_pct` via `mergeSalesCoverageForDisplay` and `questionnaireCoveragePercent`. |
| **Scale** | `overall_score` may be exposed on the API scaled to 0–10 via `overallScoreToTen` (see `serializeAnalysis`). |

So: **GPT proposes** structured QA content; **the backend** enforces shape, fills gaps, and **computes** business metrics (score %, questionnaire coverage %).

---

## 5. Quick reference — files

| Concern | Location |
|---------|----------|
| Analysis prompts + repair + name inference | `backend/src/services/aiAnalysis.service.js` |
| Whisper call (no text prompt) | `backend/src/services/transcription.service.js` |
| Job order: Whisper → names → analysis | `backend/src/services/transcription.queue.js` |
| Default sales questions + merge helpers | `backend/src/config/salesQuestions.js` |
| Env wiring | `backend/src/config/env.js` |
| Scoring weights / tiers | `backend/src/services/callScore.service.js` + `backend/.env.example` |

---

## 6. Change log (maintain manually)

| Date | Change |
|------|--------|
| _Add entries when you change prompts, schema keys, or env-driven questionnaire behavior._ | |

When you change `ANALYSIS_FIELD_KEYS` or system-prompt type rules, update this table and any consumer (dashboard, call detail UI) that assumes specific fields.
