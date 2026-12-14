# T-Shirt Mockup and Customization Studio — Installation and Handover Guide

This guide documents every dependency, environment variable, database role, migration step, AI model weight, and startup/shutdown command needed to reproduce and operate the **T-Shirt Mockup and Customization Studio** locally.

> **Verification & Scope Notice:**
> - All commands for the **existing Arch Linux setup** (isolated project-local Conda PostgreSQL `18.7`, Python `3.12.16` `.venv`, Node.js `v26.14.0`) were executed and verified on the development workstation.
> - The **portable fresh-machine setup** (using standard system PostgreSQL) follows the exact same roles, migrations, and environment contracts, but **has not yet been independently tested on a second clean operating system**.
> - This prototype is intended strictly for **loopback-only (`127.0.0.1`) local execution** until mandatory authentication/authorization (`NFR-S5`) is implemented.

---

## 1. Required Software and Verified Versions

| Tool / Runtime | Verified Dev Version | Requirement / Notes |
| :--- | :--- | :--- |
| **OS** | Arch Linux (kernel `7.3.7-arch1-1`) | Portable Linux/macOS supported with standard PostgreSQL; Windows requires WSL2 or adapted shell paths |
| **Node.js & npm** | Node `v26.14.0`, npm `12.2.3` | `frontend/package.json` specifies `"node": "^26.0.0"`, `"npm": "^12.2.3"` |
| **Python** | Python `3.12.16` | Required for pinned `backend/requirements.txt` binary wheels (`torch==2.15.0+cpu`, `onnxruntime`, `rembg`, `psycopg`) |
| **PostgreSQL** | PostgreSQL `18.7` | PostgreSQL `16+` compatible (`gen_random_uuid()`, `JSONB`, `pg_advisory_xact_lock`) |
| **Git** | Standard Git CLI | Required to clone the repository |
| **Hardware** | Intel Core i5-1135G7 (4C/8T), Iris Xe GPU, 15 GiB RAM | Desktop WebGL browser + `~4–8 GiB` available RAM (`~1.42 GiB` peak RSS with both CPU AI models loaded) |

---

## 2. Files Intentionally Excluded from Git

Cloning the repository delivers all source code, Alembic migrations, lockfiles (`frontend/package-lock.json`, `backend/requirements.in`, `backend/requirements.txt`), safe `.env.example` templates, tests, and documentation. The following runtime artifacts are **intentionally excluded via `.gitignore`** and must be created locally during setup:

| Excluded Path | Purpose | How Recreated |
| :--- | :--- | :--- |
| `backend/.env`, `frontend/.env` | Local credentials and runtime settings | Copy from `.env.example` (`chmod 600 backend/.env`) |
| `frontend/node_modules/`, `frontend/dist/` | Installed npm packages & build outputs | `npm --prefix frontend ci` & `npm --prefix frontend run build` |
| `backend/.venv/` | Isolated Python virtual environment | `python3.12 -m venv backend/.venv` + `pip install` |
| `backend/runtime/`, `backend/pgdata/`, `backend/backups/` | Local PostgreSQL runtime binaries, cluster data, logs, and dumps | Local PostgreSQL installation / `initdb` |
| `backend/storage/` | Uploaded originals, AI variants, temporary staging | `mkdir -p backend/storage/{originals,background_removed,enhanced,tmp}` |
| `backend/ai_models/` | Downloaded official AI model weights (`~172.5 MiB`) | `PYTHONPATH=backend backend/.venv/bin/python -s -m app.services.ai_model_manager` |

Never commit secrets, real `.env` files, database dumps, user artwork, or AI weight binaries to Git.

---

## 3. Frontend and Backend Dependency Installation

Run all commands from the repository root (`tshirt-mockup-studio/`):

### 3.1 Frontend Dependencies
```bash
npm --prefix frontend ci
```

Verify installed dependency consistency:
```bash
npm --prefix frontend ls --depth=0
```

### 3.2 Python Environment & Backend Dependencies (CPU-Only AI)
Create an isolated virtual environment inside `backend/.venv` and install exact pinned binary wheels (including CPU-only PyTorch from `https://download.pytorch.org/whl/cpu` specified in `backend/requirements.txt` — zero CUDA packages):

```bash
python3.12 -m venv backend/.venv
backend/.venv/bin/python -s -m pip install --upgrade pip
backend/.venv/bin/python -s -m pip install --only-binary=:all: -r backend/requirements.txt
backend/.venv/bin/python -s -m pip check
```

> **Note:** Always invoke the virtual environment Python with `-s` (`python -s`) so global user-site packages (`~/.local`) cannot interfere with pinned dependencies.

---

## 4. PostgreSQL Setup, Roles, and Databases

The backend enforces **least-privilege role separation**:
- **`tshirt_studio_migrator`**: Owns schema objects and runs Alembic DDL migrations and catalog seeding.
- **`tshirt_studio_app`**: Used by FastAPI at runtime; holds DML privileges (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) only—cannot alter or drop tables.
- **Two isolated databases**: `tshirt_studio_dev` (interactive studio) and `tshirt_studio_test` (automated test suite).

### Option A: Existing Arch Linux Development Host (Project-Local Conda PostgreSQL)
PostgreSQL `18.7` is installed inside the gitignored `backend/runtime/pg-env` prefix with cluster data in `backend/pgdata` (bound strictly to `127.0.0.1:5432`, no system autostart):

```bash
# Start PostgreSQL
backend/runtime/pg-env/bin/pg_ctl -D backend/pgdata -l backend/runtime/postgres.log -w start
backend/runtime/pg-env/bin/pg_isready -h 127.0.0.1 -p 5432
```

### Option B: Portable Fresh-Machine Setup (Standard System PostgreSQL)
1. Install PostgreSQL (`16+` or `18.x`) via your OS package manager (`apt`, `pacman`, `brew`, etc.), configure it to listen on `127.0.0.1:5432`, and start the service.
2. Connect as your PostgreSQL superuser (`psql -h 127.0.0.1 -U postgres`) and execute the following SQL after replacing the two placeholder passwords with strong randomly generated passwords:

```sql
-- 1. Create least-privilege roles (replace placeholders before running)
CREATE ROLE tshirt_studio_migrator LOGIN PASSWORD '<STRONG_LOCAL_MIGRATOR_PASSWORD>';
CREATE ROLE tshirt_studio_app      LOGIN PASSWORD '<STRONG_LOCAL_APP_PASSWORD>';

-- 2. Create separate development and automated test databases owned by the migrator role
CREATE DATABASE tshirt_studio_dev  OWNER tshirt_studio_migrator;
CREATE DATABASE tshirt_studio_test OWNER tshirt_studio_migrator;
```

3. Configure schema permissions and default privileges on **both** `tshirt_studio_dev` and `tshirt_studio_test` (connect separately to each database as superuser or `tshirt_studio_migrator`):

```sql
-- Run once while connected to tshirt_studio_dev, and repeat while connected to tshirt_studio_test
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO tshirt_studio_migrator;
GRANT USAGE ON SCHEMA public TO tshirt_studio_app;

ALTER DEFAULT PRIVILEGES FOR ROLE tshirt_studio_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO tshirt_studio_app;
ALTER DEFAULT PRIVILEGES FOR ROLE tshirt_studio_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO tshirt_studio_app;
```

---

## 5. Environment Configuration & Storage Directories

### 5.1 Backend Environment (`backend/.env`)
Copy the template and restrict file permissions:

```bash
cp backend/.env.example backend/.env
chmod 600 backend/.env
```

Edit `backend/.env` and replace placeholder passwords with the exact local credentials created in Section 4:

```dotenv
APP_ENV=development
API_HOST=127.0.0.1
API_PORT=8000
CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173

DATABASE_URL=postgresql+psycopg://tshirt_studio_app:<STRONG_LOCAL_APP_PASSWORD>@127.0.0.1:5432/tshirt_studio_dev
DATABASE_MIGRATION_URL=postgresql+psycopg://tshirt_studio_migrator:<STRONG_LOCAL_MIGRATOR_PASSWORD>@127.0.0.1:5432/tshirt_studio_dev

TEST_DATABASE_URL=postgresql+psycopg://tshirt_studio_app:<STRONG_LOCAL_APP_PASSWORD>@127.0.0.1:5432/tshirt_studio_test
TEST_DATABASE_MIGRATION_URL=postgresql+psycopg://tshirt_studio_migrator:<STRONG_LOCAL_MIGRATOR_PASSWORD>@127.0.0.1:5432/tshirt_studio_test

STORAGE_ROOT=./storage
AI_MODELS_DIR=./ai_models
```

Key configurable safety caps (defaults already set in `backend/.env.example`):
- Upload limits: `MAX_UPLOAD_BYTES=15728640` (`15 MiB`), `MAX_IMAGE_WIDTH_PX=10000`, `MAX_IMAGE_HEIGHT_PX=10000`, `MAX_IMAGE_PIXELS=40000000`
- AI limits: `AI_MAX_CONCURRENCY=1`, `AI_CPU_THREADS=4`, `AI_UPSCALE_TILE_SIZE=256`, `AI_MAX_BG_INPUT_PIXELS=16000000`, `AI_MAX_UPSCALE_INPUT_PIXELS=4000000`, `AI_MAX_OUTPUT_PIXELS=25000000`, `AI_MAX_OUTPUT_BYTES=31457280`
- Export & idempotency limits: `IDEMPOTENCY_TTL_HOURS=24`, `EXPORT_MAX_SURFACE_PIXELS=25000000`, `EXPORT_MAX_TOTAL_BYTES=52428800`

### 5.2 Frontend Environment (`frontend/.env`, Optional)
By default the frontend connects to `http://127.0.0.1:8000/api/v1`. Copy `frontend/.env.example` only if overriding the API URL:

```bash
cp frontend/.env.example frontend/.env
```

### 5.3 Storage Directory Setup
Create the backend-managed local storage subdirectories:

```bash
mkdir -p backend/storage/{originals,background_removed,enhanced,tmp}
```

---

## 6. Database Migrations, Catalog Seeding & AI Model Setup

### 6.1 Apply Alembic Migrations
Alembic reads `DATABASE_MIGRATION_URL` (default) or `TEST_DATABASE_MIGRATION_URL` (`-x target=test`) from `backend/.env`:

```bash
# Apply migrations to tshirt_studio_dev (92dfcc045fd4 + c4e8a91f2b30)
backend/.venv/bin/alembic -c backend/alembic.ini upgrade head

# Confirm zero schema drift against SQLAlchemy ORM models
backend/.venv/bin/alembic -c backend/alembic.ini check

# Apply migrations to isolated tshirt_studio_test
backend/.venv/bin/alembic -c backend/alembic.ini -x target=test upgrade head
```

### 6.2 Seed the Provisional Garment Catalog (`S`–`XXL`)
Run the idempotent garment seeder to populate `Classic Crew-Neck T-Shirt` (`calibration_version = 1`, `provisional`) across sizes `S`, `M`, `L`, `XL`, and `XXL`:

```bash
PYTHONPATH=backend backend/.venv/bin/python -s -m app.db.seed
```

Re-running this command is safe: existing records are skipped and referenced calibration rows are never mutated.

### 6.3 Acquire and Verify Official AI Model Weights
Run the built-in model manager CLI to download both official models into `backend/ai_models/` and verify exact byte sizes and SHA-256 digests:

```bash
PYTHONPATH=backend backend/.venv/bin/python -s -m app.services.ai_model_manager
```

| Model | Local Path (`AI_MODELS_DIR`) | Source Release & License | Expected Bytes | SHA-256 Digest |
| :--- | :--- | :--- | ---: | :--- |
| **`u2net`** | `u2net/models/u2net/u2net.onnx` | `danielgatis/rembg` `v0.0.0` (`Apache-2.0`) | `175,997,641` | `8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491` |
| **`realesr-general-x4v3`** | `realesrgan/realesr-general-x4v3.pth` | `xinntao/Real-ESRGAN` `v0.2.5.0` (`BSD-3-Clause`) | `4,885,111` | `8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292` |

Both weights are validated against byte count and SHA-256 before loading, and Real-ESRGAN weights load strictly via `torch.load(..., map_location="cpu", weights_only=True)`.

---

## 7. Starting and Stopping the Application

### Startup Sequence
1. **Start PostgreSQL** (see Section 4 — Option A `pg_ctl start` or Option B system service).
2. **Start FastAPI Backend** (loopback-only):
   ```bash
   backend/.venv/bin/python -s -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
   ```
   Verify readiness (`200 OK`, `"status": "ok"`, `"database": "ok"`, `"storage": "ok"`):
   ```bash
   curl http://127.0.0.1:8000/api/v1/health
   ```
3. **Start Vite Frontend** (loopback-only):
   ```bash
   npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
   ```
   Open **`http://127.0.0.1:5173/`**.

### Graceful Shutdown Sequence
1. Stop Vite (`Ctrl+C`) and Uvicorn (`Ctrl+C`).
2. Stop PostgreSQL:
   - **Arch Linux local PG:**
     ```bash
     backend/runtime/pg-env/bin/pg_ctl -D backend/pgdata -m fast -w stop
     backend/runtime/pg-env/bin/pg_ctl -D backend/pgdata status
     ```
   - **System PostgreSQL:** `sudo systemctl stop postgresql` (or OS equivalent).

---

## 8. Running Verification Suites

With PostgreSQL running and AI models verified:

```bash
# Backend Alembic check + all 42 isolated tests (targets tshirt_studio_test only)
backend/.venv/bin/alembic -c backend/alembic.ini check
PYTHONPATH=backend backend/.venv/bin/python -s -m unittest discover -s backend/tests -v

# Frontend unit tests (12 tests), oxlint, strict TypeScript compile & Vite build
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build
```

---

## 9. Troubleshooting

| Symptom / Error | Likely Cause | Resolution |
| :--- | :--- | :--- |
| **`503 SERVICE_UNHEALTHY`** on `/api/v1/health` | PostgreSQL is not running or `backend/storage/` is missing | Start PostgreSQL (`pg_isready -h 127.0.0.1 -p 5432`) and run `mkdir -p backend/storage/{originals,background_removed,enhanced,tmp}` |
| **`503 AI_SERVICE_UNAVAILABLE`** | Model weights missing or SHA-256 mismatch | Run `PYTHONPATH=backend backend/.venv/bin/python -s -m app.services.ai_model_manager` |
| **`503 AI_SERVICE_BUSY`** | Single CPU inference slot (`AI_MAX_CONCURRENCY=1`) is busy | Wait for the active background removal or upscale request to complete, then retry |
| **`413 IMAGE_PIXEL_LIMIT_EXCEEDED`** | Source or upscaled output exceeds configured pixel caps | Choose `2×` instead of `4×`, upload a smaller image, or adjust caps carefully in `backend/.env` |
| **`409 INVALID_SOURCE_PROCESSING_TYPE`** | Running background removal on an already-processed variant, or upscaling an already-enhanced variant | Use **Undo** to revert to an eligible source (`original` for background removal; `original` or `background_removed` for enhancement) |
| **Alembic permission denied / role errors** | `DATABASE_MIGRATION_URL` points to `tshirt_studio_app` instead of `tshirt_studio_migrator` | Verify `DATABASE_MIGRATION_URL` uses `tshirt_studio_migrator` and `DATABASE_URL` uses `tshirt_studio_app` |
| **CORS errors in browser console** | Frontend accessed via a different host/port than `CORS_ALLOWED_ORIGINS` | Use `http://127.0.0.1:5173` or `http://localhost:5173` (or update `CORS_ALLOWED_ORIGINS` explicitly without `*`) |
| **Empty garment selector in UI** | Catalog seed was not executed after migrations | Run `PYTHONPATH=backend backend/.venv/bin/python -s -m app.db.seed` |

---

## 10. Platform-Specific Notes and Limitations

- **Linux / macOS vs. Windows:** Commands above use POSIX paths and `chmod 600`. On Windows, use WSL2 (recommended) or substitute `backend\.venv\Scripts\python.exe` and standard PostgreSQL service tools.
- **Python Version Pinning:** `backend/requirements.txt` pins `torch==2.15.0+cpu`, `onnxruntime==1.32.0`, and `numpy==2.5.5` for Python `3.12`. Using Python `3.13+` or `3.11` may require regenerating `requirements.txt` from `requirements.in` and re-verifying wheel compatibility.
- **Node.js Engine Version:** `frontend/package.json` targets Node `^26.0.0` (`node --test` native TypeScript strip-types execution). Older Node releases without native TS execution will not run `npm --prefix frontend test` cleanly without a TS loader.
- **No Network Exposure:** Never expose `uvicorn` or `vite` beyond `127.0.0.1` without first implementing authentication and authorization (`NFR-S5`) behind TLS.
