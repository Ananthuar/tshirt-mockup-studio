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

- **Current Phase:** PostgreSQL and Database Foundation completed on `main` (following Frontend React/TypeScript/Tailwind/Three.js/Zustand and Backend FastAPI foundations).
- **Implemented Foundations:**
  - Version 1.0 project specifications: [Software Requirements Specification](docs/SRS.md), [System Architecture](docs/ARCHITECTURE.md), [Database Design](docs/DATABASE.md), [REST API Specification](docs/API.md), and [Development Rules and Engineering Guidelines](docs/DEVELOPMENT_RULES.md).
  - Frontend foundation in `frontend/` (React, TypeScript, Vite, Tailwind CSS v4, Three.js / React Three Fiber, Zustand verification slice).
  - Backend foundation in `backend/` (Python `3.12.16`, FastAPI `0.166.0`, temporary liveness `GET /api/v1/health`, typed `pydantic-settings` config, synchronous SQLAlchemy `2.1.10` + `psycopg[binary]` `3.3.10`, all five approved core ORM models, Alembic `1.20.1` initial migration, and isolated project-local PostgreSQL `18.7` setup).
- **Pending Milestones:**
  - Backend file storage (`FileStorageService`), full `GET /api/v1/health` readiness checks, and image processing foundation.
  - Core `/api/v1` domain endpoints, 3D garment model calibration, AI compatibility testing (`rembg`, Real-ESRGAN), and mandatory pre-exposure authentication/authorization (`NFR-S5`).

---

## Local Development Setup and Commands

All commands below assume the repository root (`tshirt-mockup-studio/`) as the current working directory. PostgreSQL and FastAPI bind strictly to IPv4 loopback (`127.0.0.1`) during isolated local development.

### 1. Configure Local Environment Variables

Copy the tracked template to a protected, gitignored local file (`chmod 600`) and replace the placeholder credentials with strong locally generated passwords:

```bash
cp backend/.env.example backend/.env
chmod 600 backend/.env
```

Never commit `backend/.env` or hardcode database passwords in source files or `backend/alembic.ini`.

### 2. Start and Stop PostgreSQL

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

### 3. Run Alembic Database Migrations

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

### 4. Start the FastAPI Backend

Run Uvicorn bound strictly to loopback (`127.0.0.1:8000`):

```bash
backend/.venv/bin/python -s -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Verify the temporary liveness endpoint while running:

```bash
curl http://127.0.0.1:8000/api/v1/health
```

### 5. Run Automated Database Foundation Tests

Tests run strictly against the isolated `tshirt_studio_test` database using synthetic data only (never `tshirt_studio_dev`). Ensure PostgreSQL is started first:

```bash
PYTHONPATH=backend backend/.venv/bin/python -s -m unittest discover -s backend/tests -v
```

### 6. Back Up and Restore the Database

Create compressed logical backups inside the gitignored `backend/backups/` directory (prompting interactively for the migrator password via `-W` so credentials stay out of shell history):

```bash
backend/runtime/pg-env/bin/pg_dump -h 127.0.0.1 -p 5432 -U tshirt_studio_migrator -W -Fc -f backend/backups/tshirt_studio_dev_$(date +%Y%m%d_%H%M%S).dump tshirt_studio_dev
```

Verify or restore into a target database using `pg_restore`:

```bash
backend/runtime/pg-env/bin/pg_restore -h 127.0.0.1 -p 5432 -U tshirt_studio_migrator -W --clean --if-exists -d tshirt_studio_test backend/backups/<backup-file>.dump
```

*(Note: Once `FileStorageService` is implemented, pair PostgreSQL dumps with a backup of the backend-managed binary storage root.)*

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
