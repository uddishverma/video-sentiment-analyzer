# Video Sentiment Analyzer · Frame / Sense

A full-stack Next.js workspace for video sentiment review, with a transparent local demo and optional PyTorch/Transformers inference. The dashboard supports upload forms, transcript analysis, source-labeled channel results, measured server processing time, usage limits, search, JSON export, and deletion.

## What works without credentials

Create an account, paste a transcript, and run an analysis. Results and history persist locally. The demo uses a small, explicit keyword lexicon; it is **not model inference**. It does not inspect uploaded video pixels or audio. Unavailable channels remain null. The displayed score is keyword agreement, not a calibrated probability. Demo mode does not retain uploaded files.

Stack: Next.js App Router, React, TypeScript, Hono route adapters, Zod, Prisma/PostgreSQL or SQLite, Clerk or local sessions; optional Python FastAPI, PyTorch, Transformers, S3 and SageMaker Runtime.

## Run locally

Prerequisites: Node.js 24 LTS with npm. No external accounts are needed for demo mode.

```sh
npm ci
# Windows PowerShell:
Copy-Item .env.example .env.local
# macOS/Linux instead: cp .env.example .env.local
npm run dev
```

Open http://localhost:3000 and choose **Create an account**. Use any valid email and a password of at least 12 characters. Local sign-in does not send verification emails. Each local account has its own workspace. Data persists in ignored `data/app.db`; back up the entire `data/` directory for local self-hosting.

```sh
npm test
npm run build
npm start
```

`ALLOW_LOCAL_AUTH=true` explicitly permits local accounts in a production-mode private preview. Use Clerk for an internet-facing SaaS. Keep the default loopback binding for local previews; a production container can run `npx next start --hostname 0.0.0.0` behind an HTTPS reverse proxy.

## Identity, tenancy and storage

- Local: salted scrypt password hashes; random server-side sessions; HttpOnly, SameSite cookies; logout revokes sessions. Secure cookies are used in production, so use HTTPS for production-mode sign-in.
- Production: set `AUTH_MODE=clerk`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, and `CLERK_SECRET_KEY`. Clerk Organizations define tenant boundaries. `org:admin` can configure destructive/admin operations; organization members use their team's workspace. Without an active organization the user's private workspace is used. Configure Clerk sign-in and Organization permissions in your Clerk dashboard.
- SQLite is the credential-free storage implementation. Setting `DATABASE_URL` switches to Prisma with the PostgreSQL adapter. Neon connections must use TLS. The Prisma CLI reads `DATABASE_URL` from the shell environment (not `.env.local`); set it before running `npm run db:migrate`.
- The indexed `Record` table stores typed application documents by tenant and kind. API schemas validate incoming content. Atomic inserts provide idempotency and compare-and-swap updates protect usage counters/delivery claims. The schema and initial PostgreSQL migration are committed.
- SQLite demo data is not automatically copied to PostgreSQL. Start a fresh production database or write an audited migration appropriate for your data.

## Deployment

1. Provision your own PostgreSQL/Neon database and Clerk application. No resources are created by this repository.
2. Add secrets through the hosting platform's secret manager. Set `APP_URL` to the exact HTTPS origin. Never commit `.env.local`, `data/`, or provider credentials.
3. Run `npm ci`, `npm run db:migrate`, and `npm run build`. Start Node behind a reverse proxy. Set upstream request body limits and rate limits, HTTPS, access logs, backups, and process restart policy.
4. Run the integration-specific checks below with test credentials before exposing the service. CI runs the credential-free tests and production compilation; it does not validate provider accounts.

## Security and operations

Cross-origin browser mutations are rejected. Login attempts are limited per account in persisted 15-minute windows. Add edge/IP throttling and abuse controls before public operation. Do not treat a local demo as a hardened public multi-tenant service. Records can contain sensitive transcripts/event data: define retention and backup policies for your organization. Application logs omit raw secrets. Database admin access still grants access to application records.

Tests cover password verification, origin rejection, authentication, tenant isolation, and concurrent quota enforcement, plus project-specific behaviors. No under-200ms performance guarantee or cloud deployment is claimed. Measure your own end-to-end latency under representative workloads.

## Real inference service

Use Python 3.11 or 3.12 (recommended for PyTorch binary compatibility), FFmpeg/ffprobe, and sufficient RAM for the three pretrained models. The Python 3.14 host used during authoring was not used to install or execute Torch. The worker source was syntax-checked, but real model downloads/inference require separate verification.

```sh
cd worker
python -m venv .venv
# Activate .venv for your OS, then:
pip install -r requirements.txt
# Set INFERENCE_TOKEN to a long random secret in BOTH worker and Next.js environments.
uvicorn app:app --host 127.0.0.1 --port 8000
```

Set `INFERENCE_MODE=transformers`, `INFERENCE_URL=http://127.0.0.1:8000`, and the matching `INFERENCE_TOKEN` in the Next.js environment. Restart the application. Upload an actual MP4, WebM, or MOV. Limits: 20 MB, 180 seconds, and 50 successful analyses per UTC calendar month. Failed inference releases the quota reservation. A supplied transcript overrides the text channel; speech is still independently transcribed for the audio channel.

The worker runs:

1. ffprobe validation and duration checks.
2. FFmpeg audio extraction, Whisper tiny transcription, and SST-2 text classification of the speech transcript. This is **not vocal emotion recognition**.
3. Optional supplied-transcript sentiment via DistilBERT SST-2 (English, first 512 tokens).
4. Up to six sampled frames, scored by CLIP against cheerful/tense/calm scene descriptions. These are relative scene associations, **not reliable human emotion measurements**.

Models are lazy-loaded and cached in process. First use downloads model weights. Review upstream licenses and model limitations before deployment. Model aliases can be configured with `TEXT_MODEL`, `ASR_MODEL`, and `VISUAL_MODEL`. Pin revisions and benchmark on representative data for a production ML release. The API validates result shape and score bounds. Non-English, sarcasm, domain shift, and truncated transcripts can produce misleading results.

## S3 and SageMaker

`worker/inference.py` implements the PyTorch inference-toolkit hooks. Prepare a SageMaker-compatible image with these dependencies and FFmpeg installed, then deploy it manually. The entrypoint receives a bucket/key reference, downloads the bounded object, runs the same pipeline, and returns JSON. Set `S3_BUCKET` on the endpoint too, so it rejects other buckets.

For the web app, set `INFERENCE_MODE=sagemaker`, `S3_BUCKET`, `SAGEMAKER_ENDPOINT`, and `AWS_REGION`. Use a workload role/default AWS credential chain. The web role needs only `s3:PutObject`, `s3:DeleteObject` on `videos/*` and `sagemaker:InvokeEndpoint` on the selected endpoint. The model role needs `s3:GetObject` on that same prefix. Keep the bucket private with public access blocked; configure a short lifecycle expiration as crash-cleanup protection. Uploads request AES256 server-side encryption. Files are deleted after the inference attempt.

This implementation uses synchronous `InvokeEndpoint`; long videos/model cold starts can exceed SageMaker's synchronous response budget. Benchmark short clips and use a warm endpoint. For longer jobs, adapt to SageMaker Async Inference with a queue and completion callback before production use. No AWS endpoint, bucket, model artifact, or paid infrastructure has been provisioned or tested here.

## API

| Endpoint | Behavior |
|---|---|
| `GET /api/me` | Auth mode and current workspace |
| `POST /api/auth` | Local register/sign-in |
| `POST /api/logout` | Revoke local session |
| `GET /api/analyses` | Tenant-scoped history |
| `POST /api/analyses` | Multipart `title`, `transcript`, optional/required `video` by mode |
| `DELETE /api/analyses/:id` | Admin-only deletion of completed/failed record |

The request persists a processing record before inference. A hard process crash may leave a processing record and quota reservation; investigate and reconcile those records administratively. This is a synchronous bounded-video application, not a distributed GPU job scheduler. A proxy-level upload limit should match the application's 22 MB multipart limit.

## Container and database checks

`docker build -t video-sentiment-analyzer .` builds a Node 24 Linux container. Provide production environment variables at runtime and run migrations separately before starting it. For private demo self-hosting, persist `/app/data` and explicitly enable local auth behind HTTPS. Container execution has not been verified on this Windows host.

CI provisions PostgreSQL 17, applies the committed migration, and enables the optional PostgreSQL integration test via `TEST_DATABASE_URL`. Locally that one test is skipped unless a disposable database URL is supplied. CI execution itself requires the GitHub upload and is not claimed as completed locally.

The package override for `effect@3.22.5` keeps Prisma's CLI dependency on a patched compatible 3.x release. Lockfiles are committed; use `npm ci` for reproducible installation.
