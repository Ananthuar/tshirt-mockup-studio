# T-Shirt Mockup and Customization Studio

An internship prototype web application designed for interactive 2D and 3D T-shirt mockup visualization, artwork placement, print-quality validation, AI-assisted artwork preparation, project management, and quotation requests.

This prototype is inspired by [https://kwoh.space/mockup](https://kwoh.space/mockup) as a functional and visual reference. It is an independent project with no official affiliation with the reference application.

---

## Planned Features

> **Status Note:** All features listed below are **planned** based on the approved [Software Requirements Specification](docs/SRS.md). Application implementation has not started yet, and no features are currently implemented or tested.

- **Interactive 3D Garment Visualization:** Orbit and zoom around a 3D T-shirt model (initially focused on T-shirts with size M as the physical measurement reference).
- **Interactive 2D Design Editor:** Position, resize, rotate, and lock/unlock artwork in a 2D canvas synchronized in real time with the 3D garment preview.
- **Independent Multi-Surface Customization:** Customize the **front**, **back**, **left sleeve**, and **right sleeve** independently.
- **Artwork Upload and Manipulation:** Upload transparent PNGs and ordinary raster images while preserving original uploaded files immutably.
- **Garment Colour Customization:** Select custom garment colours reflected immediately on the 3D model.
- **Lighting and Turntable Controls:** Switch between **Studio** and **Cinematic** lighting modes and configure turntable rotation (**Off**, **Slow**, **Normal**, **Fast**).
- **Physical Print Dimensions and Reference Positioning:** View and edit print dimensions in centimetres and placement offsets relative to the collar or other surface-appropriate garment reference points.
- **DPI and Printable-Area Validation:** Calculate conservative effective DPI, display low-resolution warnings, and report the percentage of artwork extending outside the printable area.
- **AI-Powered Background Removal:** Generate transparent PNG outputs while preserving original uploads, with preview and explicit Accept/Reject controls.
- **AI-Powered Image Resolution Enhancement:** Upscale low-resolution artwork while preserving original uploads and alpha transparency, with before/after comparison, Accept/Reject controls, and recalculated effective DPI. *Upscaling increases pixel resolution only and does not guarantee recovery of lost original image detail or print quality.*
- **Project Saving and Retrieval:** Save, retrieve, and manage customization projects (using non-destructive soft archival for project deletion in the initial prototype).
- **Undo and Redo:** Reversible editing history across interactive gestures and accepted AI variants.
- **Design Export:** Export customized garment designs *(formats and rendering strategy provisional pending evaluation)*.
- **Quotation Requests:** Submit customer quotation requests capturing an immutable backend snapshot of the submitted design *(provisionally allowing plain blank-garment quotations pending stakeholder confirmation)*.

---

## Technology Stack

| Area | Proposed Technologies |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS, Three.js, React Three Fiber, Zustand |
| **Backend** | Python, FastAPI |
| **Database & Storage** | PostgreSQL, SQLAlchemy, Alembic, backend-managed file storage |
| **Image Processing & AI** | Pillow, OpenCV, `rembg` *(proposed)*, Real-ESRGAN *(proposed)* |
| **Development Tools** | Git, npm, project-local Python virtual environment (`.venv`) |

> **Feasibility Notice:** `rembg` and Real-ESRGAN are proposed AI technologies pending compatibility and hardware feasibility testing. Candidate testing and linting tools documented in [Development Rules and Engineering Guidelines](docs/DEVELOPMENT_RULES.md) remain pending approval and have not been installed.

---

## System Architecture

The application is designed to follow a three-layer client–server architecture communicating over versioned REST APIs (`/api/v1`):

- **Presentation Layer (Frontend):** Planned interactive React/TypeScript interface combining a 2D artwork editor, a Three.js / React Three Fiber 3D garment viewer, and a shared Zustand design store for real-time 2D/3D synchronization without per-event backend calls.
- **Application Layer (Backend):** Planned Python/FastAPI service layer handling request and upload validation, project lifecycle management, authoritative print validation, image processing, AI orchestration, controlled file retrieval, design export, and quotation submission.
- **Data Layer:** Planned PostgreSQL database (via SQLAlchemy and Alembic migrations) for structured metadata alongside backend-managed file storage for immutable original uploads, separate AI-processed variants, and exported designs *(if persisted under the finalized export strategy)*.

For component diagrams, data flows, and architectural decisions, see [System Architecture](docs/ARCHITECTURE.md).

---

## Repository Structure

### Current Repository Contents

```text
tshirt-mockup-studio/
├── .gitignore
├── README.md
├── backend/                    # Empty directory reserved for the FastAPI backend
├── docs/
│   ├── API.md
│   ├── ARCHITECTURE.md
│   ├── DATABASE.md
│   ├── DEVELOPMENT_RULES.md
│   └── SRS.md
└── frontend/                   # Empty directory reserved for the React/Vite frontend
```

The tree above shows existing project files and directories only, excluding internal Git metadata such as `.git/`. Proposed future application structures for `frontend/` and `backend/` are documented as a blueprint in [Development Rules and Engineering Guidelines](docs/DEVELOPMENT_RULES.md) and have not been created yet.

---

## Project Documentation

All core design specifications are currently at **Version 1.0**:

- [Software Requirements Specification](docs/SRS.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [Database Design](docs/DATABASE.md)
- [REST API Specification](docs/API.md)
- [Development Rules and Engineering Guidelines](docs/DEVELOPMENT_RULES.md)

---

## Development Status

- **Current Phase:** Task 19 completed on `main` — File Storage, Image Processing, Core Project and Artwork Upload APIs, complete `GET /api/v1/health` readiness, unified error handling, local CORS, and frontend–backend connectivity verified.
- **Implemented Foundations:**
  - Version 1.0 project specifications: [Software Requirements Specification](docs/SRS.md), [System Architecture](docs/ARCHITECTURE.md), [Database Design](docs/DATABASE.md), [REST API Specification](docs/API.md), and [Development Rules and Engineering Guidelines](docs/DEVELOPMENT_RULES.md).
  - Frontend foundation in `frontend/` (React, TypeScript, Vite, Tailwind CSS v4, Three.js / React Three Fiber, Zustand verification slice, and typed `apiClient` health connectivity verification).
  - Backend foundation in `backend/` (Python `3.12.16`, FastAPI `0.166.0`, typed `pydantic-settings` config, explicit loopback CORS, unified `{ "error": { "code", "message", "details" } }` exception handlers, synchronous SQLAlchemy `2.1.10` + `psycopg[binary]` `3.3.10`, all five approved core ORM models, Alembic `1.20.1` initial migration, isolated project-local PostgreSQL `18.7`, `FileStorageService`, `ImageProcessingService` with Pillow/OpenCV headless/NumPy, full `GET /api/v1/health` readiness, core `POST/GET /api/v1/projects`, and artwork upload/retrieval endpoints).
- **Pending Milestones:**
  - Approved 3D T-shirt model & size M physical garment calibration seeding (development `garments` table intentionally left unseeded until approved calibration data exists).
  - Core customization studio UI (2D canvas editor, 3D garment viewer, surface management, project save/archive, print validation, quotation requests), AI compatibility testing (`rembg`, Real-ESRGAN), and mandatory pre-exposure authentication/authorization (`NFR-S5`).

---

## Local Development Setup and Commands

All commands below assume the repository root (`tshirt-mockup-studio/`) as the current working directory. PostgreSQL, FastAPI, and Vite bind strictly to loopback (`127.0.0.1` / `localhost`) during isolated local single-user development.

### 1. Configure Local Environment Variables

**Backend:** Copy the tracked template to a protected, gitignored local file (`chmod 600`) and replace placeholder credentials with strong locally generated passwords:

```bash
cp backend/.env.example backend/.env
chmod 600 backend/.env
```

**Frontend (optional override):** Copy `frontend/.env.example` to `frontend/.env` if overriding the default loopback API base URL (`http://127.0.0.1:8000/api/v1`):

```bash
cp frontend/.env.example frontend/.env
```

Never commit `backend/.env` or hardcode database passwords in source files or `backend/alembic.ini`.

### 2. Storage Configuration, Supported Formats, and Upload Limits

- **Storage Root (`STORAGE_ROOT`):** Configured in `backend/.env` (default `./storage`, resolved to gitignored `backend/storage/`). Assets are segregated into `originals/`, `background_removed/`, `enhanced/`, and isolated `tmp/` staging with strict path-containment and symlink-escape protection. Client filenames are never used as filesystem paths, and `storage_key` values are never returned by public APIs.
- **Supported Formats:** Static **PNG** (RGB, palette, and RGBA), **JPEG**, and static **WebP** verified strictly via server-side magic bytes and full Pillow decode. Animated/multi-frame images (APNG, animated WebP, GIF) and unsupported formats (GIF, BMP, SVG, PDF, etc.) are rejected (`415 UNSUPPORTED_MEDIA_TYPE`), and corrupt/truncated payloads are rejected (`400 INVALID_IMAGE_FILE`).
- **EXIF & Transparency:** Original uploaded bytes are preserved immutably; EXIF orientation is applied when measuring effective `width_px`/`height_px`, and `has_transparency` is `true` only when at least one pixel has `alpha < 255`.
- **Configurable Limits (`backend/.env.example` defaults):**
  - `MAX_UPLOAD_BYTES=15728640` (15 MiB raw upload limit → `413 FILE_TOO_LARGE`)
  - `MAX_IMAGE_WIDTH_PX=10000`, `MAX_IMAGE_HEIGHT_PX=10000`, `MAX_IMAGE_PIXELS=40000000` (decompression-bomb / decoded pixel cap → `413 IMAGE_PIXEL_LIMIT_EXCEEDED`)

### 3. Start and Stop PostgreSQL

PostgreSQL `18.7` runs on demand from the isolated project-local Conda prefix (`backend/runtime/pg-env`) with data stored in `backend/pgdata` (both gitignored) — no system service or boot autostart is enabled.

- **Start PostgreSQL:**
  ```bash
  backend/runtime/pg-env/bin/pg_ctl -D backend/pgdata -l backend/runtime/postgres.log -w start
  backend/runtime/pg-env/bin/pg_isready -h 127.0.0.1 -p 5432
  ```
- **Check status:**
  ```bash
  backend/runtime/pg-env/bin/pg_ctl -D backend/pgdata status
  ```
- **Stop PostgreSQL gracefully:**
  ```bash
  backend/runtime/pg-env/bin/pg_ctl -D backend/pgdata -m fast -w stop
  ```

### 4. Run Alembic Database Migrations

Alembic reads `DATABASE_MIGRATION_URL` (for `tshirt_studio_dev`) or `TEST_DATABASE_MIGRATION_URL` (for `tshirt_studio_test`) from `backend/.env` via `backend/alembic/env.py`:

- **Apply migrations to development database (`tshirt_studio_dev`):**
  ```bash
  backend/.venv/bin/alembic -c backend/alembic.ini upgrade head
  ```
- **Verify zero schema drift against `tshirt_studio_dev`:**
  ```bash
  backend/.venv/bin/alembic -c backend/alembic.ini check
  ```
- **Apply migrations to isolated test database (`tshirt_studio_test`):**
  ```bash
  backend/.venv/bin/alembic -c backend/alembic.ini -x target=test upgrade head
  ```

### 5. Start FastAPI and Frontend (API Connectivity)

1. Ensure PostgreSQL is running and the storage root directory exists (`mkdir -p backend/storage/{originals,background_removed,enhanced,tmp}`).
2. **Start FastAPI (loopback-only `127.0.0.1:8000`):**
   ```bash
   backend/.venv/bin/python -s -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
   ```
   Verify full readiness (`200 OK` with `status`, `database`, `storage`, `timestamp`; returns `503 SERVICE_UNHEALTHY` if PostgreSQL or storage root is unreachable):
   ```bash
   curl http://127.0.0.1:8000/api/v1/health
   ```
3. **Start Vite Frontend (loopback-only `127.0.0.1:5173`):**
   ```bash
   npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
   ```
   Allowed local CORS origins are configured explicitly via `CORS_ALLOWED_ORIGINS` (`http://localhost:5173,http://127.0.0.1:5173`; wildcard `*` is rejected).

### 6. Run Automated Tests and Frontend Checks

- **Backend integration & regression tests** (ensure PostgreSQL is running; strictly targets `tshirt_studio_test` and temporary storage directories — never `tshirt_studio_dev`):
  ```bash
  PYTHONPATH=backend backend/.venv/bin/python -s -m unittest discover -s backend/tests -v
  ```
- **Frontend lint, TypeScript type-check, and production build:**
  ```bash
  npm --prefix frontend run lint
  npm --prefix frontend run build
  ```

### 7. Back Up and Restore the Database

Create compressed logical backups inside the gitignored `backend/backups/` directory (prompting interactively for the migrator password via `-W` so credentials stay out of shell history):

```bash
backend/runtime/pg-env/bin/pg_dump -h 127.0.0.1 -p 5432 -U tshirt_studio_migrator -W -Fc -f backend/backups/tshirt_studio_dev_$(date +%Y%m%d_%H%M%S).dump tshirt_studio_dev
```

Verify or restore into a target database using `pg_restore`:

```bash
backend/runtime/pg-env/bin/pg_restore -h 127.0.0.1 -p 5432 -U tshirt_studio_migrator -W --clean --if-exists -d tshirt_studio_test backend/backups/<backup-file>.dump
```

*(Note: Pair PostgreSQL dumps with a backup of `backend/storage/` to preserve both metadata and binary artwork files together.)*

---

## Development Workflow

Every task follows an incremental, approval-gated workflow:

**`Understand → Plan → Approve → Implement → Review → Test → Commit`**

For full AI-assisted workflow gates, coding standards, testing expectations, and Git rules, see [Development Rules and Engineering Guidelines](docs/DEVELOPMENT_RULES.md).

---

## Security and Limitations

- **Isolated Local Development Initially:** Early development targets an isolated, single-user local environment bound strictly to loopback interfaces (`127.0.0.1` / `localhost`).
- **Mandatory Authorization Gate Before Shared Deployment:** Server-side authentication and authorization are required before exposing the application to other users or networks. UUIDs, CORS headers, and frontend checks are not authorization mechanisms.
- **AI Compatibility and Quality Limitations:** `rembg` and Real-ESRGAN require compatibility and hardware verification. AI upscaling increases pixel resolution but does not guarantee recovery of lost original detail or print quality.
- **Pending Physical Garment Calibration:** Exact size M printable-area dimensions, garment reference coordinates, low-resolution DPI thresholds, and transparent-pixel out-of-bounds rules remain unresolved pending 3D model calibration.
- **Provisional Export & Deferred Contracts:** Export formats, 3D export rendering strategy, asynchronous export artifact delivery, backend `Idempotency-Key` persistence/retention (required before duplicate-submission protection can be considered implemented and verified), and stakeholder confirmation of provisional blank-garment quotation eligibility remain open pending technical evaluation and review.
