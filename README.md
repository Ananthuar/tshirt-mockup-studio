# T-Shirt Mockup and Customization Studio

An internship prototype web application designed for interactive 2D and 3D T-shirt mockup visualization, artwork placement, print-quality validation, AI-assisted artwork preparation, project management, and quotation requests.

This prototype is inspired by [https://kwoh.space/mockup](https://kwoh.space/mockup) as a functional and visual reference. It is an independent project with no official affiliation with the reference application.

---

## Features and Implementation Status

> **Status Note:** Core backend persistence, image storage/validation, and the interactive 2D/3D T-shirt customization studio are **implemented** on `main` (through Task 20). AI background removal, AI upscaling, design export, quotation requests, and multi-user authentication remain **planned** for subsequent milestones per the approved [Software Requirements Specification](docs/SRS.md).

### Implemented (Through Task 20)
- **Interactive 3D Garment Visualization:** Orbit and zoom around an original procedural 3D short-sleeve crew-neck T-shirt model (provisional size M physical reference) using Three.js and React Three Fiber.
- **Interactive 2D Design Editor:** Drag, corner-resize (with optional aspect-ratio lock), rotate, and lock/unlock artwork in a calibrated 2D print canvas synchronized in real time with the 3D garment preview.
- **Independent Multi-Surface Customization:** Customize **front**, **back**, **left sleeve**, and **right sleeve** surfaces independently via dedicated UV print meshes and shared Zustand store state.
- **Artwork Upload and Storage:** Upload static PNG, JPEG, and WebP artwork with server-side signature/pixel-limit validation, EXIF orientation measurement, true alpha-channel transparency detection, and immutable preservation of original files.
- **Garment Colour Customization:** Select preset fabric swatches or custom `#RRGGBB` hex colours reflected immediately on the 3D garment.
- **Lighting, Camera, and Turntable Controls:** Switch between **Studio** and **Cinematic** lighting modes, jump to surface camera presets, and configure turntable rotation (**Off**, **Slow**, **Normal**, **Fast**).
- **Physical Print Dimensions and Reference Positioning:** View and edit print dimensions in centimetres (`ROUND_HALF_UP`) and garment reference offsets (below front/back collar or sleeve shoulder seam).
- **DPI and Printable-Area Validation:** Compute unrounded minimum-axis effective DPI, flag provisional low-resolution warnings (`< 150 DPI`), calculate exact rotated out-of-bounds percentage via Sutherland-Hodgman clipping, and cross-check via `POST /api/v1/projects/{project_id}/validate`.
- **Project Persistence and Soft Archival:** Create draft projects, save all four independent surface placements atomically (`PUT /api/v1/projects/{project_id}`), reload saved projects, and soft-archive projects non-destructively (`DELETE /api/v1/projects/{project_id}`).
- **Undo and Redo:** Reversible editing history with single-gesture grouping across drag, resize, and rotation interactions.

### Planned (Upcoming Milestones)
- **AI-Powered Background Removal (`rembg`):** Generate transparent PNG outputs while preserving original uploads, with preview and explicit Accept/Reject controls.
- **AI-Powered Image Resolution Enhancement (Real-ESRGAN):** Upscale low-resolution artwork while preserving original uploads and alpha transparency, with before/after comparison, Accept/Reject controls, and recalculated effective DPI. *Upscaling increases pixel resolution only and does not guarantee recovery of lost original image detail or print quality.*
- **Design Export:** Export customized garment designs *(formats and rendering strategy provisional pending evaluation)*.
- **Quotation Requests:** Submit customer quotation requests capturing an immutable backend snapshot of the submitted design *(provisionally allowing plain blank-garment quotations pending stakeholder confirmation)*.

---

## Technology Stack

| Area | Technologies |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS v4, Three.js, React Three Fiber, Zustand, `oxlint`, Node `node --test` |
| **Backend** | Python `3.12.16`, FastAPI `0.166.0`, Uvicorn `0.56.0`, Pydantic `2.14.4`, `pydantic-settings` `2.16.4`, `unittest` |
| **Database & Storage** | PostgreSQL `18.7` (isolated Conda prefix), SQLAlchemy `2.1.10`, `psycopg[binary]` `3.3.10`, Alembic `1.20.1`, backend-managed file storage |
| **Image Processing & AI** | Pillow `13.0.0`, `opencv-python-headless` `5.1.0.95`, NumPy `2.5.5`, `rembg` *(pending)*, Real-ESRGAN *(pending)* |
| **Development Tools** | Git, npm, project-local Python virtual environment (`backend/.venv`) |

> **AI Feasibility Notice:** `rembg` and Real-ESRGAN are planned AI technologies that have not been installed yet and remain subject to compatibility and hardware verification in the next milestone.

---

## System Architecture

The application is designed to follow a three-layer client–server architecture communicating over versioned REST APIs (`/api/v1`):

- **Presentation Layer (Frontend):** Planned interactive React/TypeScript interface combining a 2D artwork editor, a Three.js / React Three Fiber 3D garment viewer, and a shared Zustand design store for real-time 2D/3D synchronization without per-event backend calls.
- **Application Layer (Backend):** Planned Python/FastAPI service layer handling request and upload validation, project lifecycle management, authoritative print validation, image processing, AI orchestration, controlled file retrieval, design export, and quotation submission.
- **Data Layer:** Planned PostgreSQL database (via SQLAlchemy and Alembic migrations) for structured metadata alongside backend-managed file storage for immutable original uploads, separate AI-processed variants, and exported designs *(if persisted under the finalized export strategy)*.

For component diagrams, data flows, and architectural decisions, see [System Architecture](docs/ARCHITECTURE.md).

---

## Repository Structure

```text
tshirt-mockup-studio/
├── .gitignore
├── README.md
├── backend/
│   ├── .env.example
│   ├── alembic.ini
│   ├── alembic/                # Alembic migration scripts (5-table core schema)
│   ├── app/
│   │   ├── api/                # REST routes (health, garments, projects, artworks)
│   │   ├── core/               # Typed pydantic-settings config & unified error handling
│   │   ├── db/                 # SQLAlchemy engine, sessions, idempotent garment seed
│   │   ├── models/             # ORM models (garments, projects, artworks, surface_designs, quote_requests)
│   │   ├── schemas/            # Pydantic request/response contracts
│   │   └── services/           # FileStorage, ImageProcessing, Garment, Project, Artwork, PrintValidation
│   ├── requirements.in
│   ├── requirements.txt
│   └── tests/                  # Isolated unittest integration & regression suite
├── docs/                       # Approved v1.0 SRS, Architecture, Database, API & Development Rules
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── src/
    │   ├── components/         # Header, GarmentViewer, DesignEditor, controls, ProjectsModal
    │   ├── services/           # Typed API client & draft/upload/save workflow orchestration
    │   ├── store/              # Production Zustand useDesignStore (4 slices + undo/redo)
    │   ├── types/              # Shared API & canonical design state types
    │   └── utils/              # Procedural 3D T-shirt geometry & print-validation engine
    └── tests/                  # Automated frontend studio unit tests (node --test)
```

Runtime directories (`backend/.venv/`, `backend/runtime/`, `backend/pgdata/`, `backend/storage/`, `backend/backups/`, `backend/.env`, `frontend/node_modules/`, `frontend/dist/`) remain excluded from Git.

---

## Garment Asset Provenance and Provisional Calibration Assumptions

- **3D Garment Asset Source & License:** The short-sleeve crew-neck T-shirt model is an **original procedural 3D asset** authored directly in-project in `frontend/src/utils/tshirtGeometry.ts` using Three.js `BufferGeometry` (`model_url: procedural://classic-crewneck-tshirt-m-v1`). No proprietary or external third-party meshes or textures were copied from the reference website or external repositories.
- **Four-Surface UV Architecture:** Four dedicated, non-overlapping surface-conforming UV print meshes (`front`, `back`, `left_sleeve`, `right_sleeve`) map `CanvasTexture` layers onto the garment with transparent alpha compositing and upright left-to-right orientation on every viewing face.
- **Provisional Size M Calibration (Unverified for Manufacturing):** The seeded `Classic Crew-Neck T-Shirt` (`size: "M"`, `calibration_version: 1`, `calibration_status: "provisional"`) in `backend/app/db/seed.py` uses clearly labeled **provisional prototype measurements** for interactive visualization and validation testing only — **not verified manufacturing specs**:
  - **Front:** `30.0 × 40.0 cm` printable box, reference `7.0 cm` below front collar, centered horizontally (`0.0 cm`).
  - **Back:** `30.0 × 40.0 cm` printable box, reference `5.0 cm` below back collar, centered horizontally (`0.0 cm`).
  - **Left & Right Sleeves:** `10.0 × 10.0 cm` printable box, reference `6.0 cm` below shoulder seam, centered on outer sleeve (`0.0 cm`).
  - **Print Quality Thresholds:** Provisional `150.0 DPI` minimum-axis low-resolution threshold (evaluated on unrounded DPI), `ROUND_HALF_UP` physical measurement normalization (`[0.01, 999999.99]` cm), and exact Sutherland-Hodgman rotated bounding-box out-of-bounds percentage. Transparent-pixel bounding-box trimming remains deferred.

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

- **Current Phase:** Task 20 completed on `main` — Core 2D/3D T-Shirt Customization Studio implemented and verified end-to-end with PostgreSQL, FastAPI, Three.js / React Three Fiber, Zustand, and live browser testing.
- **Implemented Foundations:**
  - Version 1.0 project specifications: [Software Requirements Specification](docs/SRS.md), [System Architecture](docs/ARCHITECTURE.md), [Database Design](docs/DATABASE.md), [REST API Specification](docs/API.md), and [Development Rules and Engineering Guidelines](docs/DEVELOPMENT_RULES.md).
  - Backend (`backend/`): Python `3.12.16`, FastAPI `0.166.0`, typed `pydantic-settings`, explicit loopback CORS, unified error envelope, isolated project-local PostgreSQL `18.7`, SQLAlchemy `2.1.10`, Alembic `1.20.1` five-table schema, idempotent provisional size M garment seed, `FileStorageService`, `ImageProcessingService`, full `GET /api/v1/health` readiness, garment catalog endpoints (`GET /api/v1/garments`, `GET /api/v1/garments/{id}`), full project CRUD/save/soft-archive endpoints (`POST/GET/PUT/DELETE /api/v1/projects`), `POST /api/v1/projects/{id}/validate`, and artwork upload/retrieval endpoints.
  - Frontend (`frontend/`): Desktop-first responsive 2D/3D studio with original procedural 4-surface 3D T-shirt (`GarmentViewer`), interactive 2D `DesignEditor`, production `useDesignStore` (4 slices, undo/redo, async upload correlation), colour customization, lighting/turntable/camera controls, real-time DPI/bounds validation + server verification, and Save/Load/Archive project management.
- **Pending Milestones:**
  - AI artwork preparation (`rembg` background removal, Real-ESRGAN upscaling, preview + Accept/Reject lineage).
  - Quotation request submission (`POST /api/v1/projects/{id}/quotes`) and finalized design export workflow.
  - Mandatory pre-exposure authentication and authorization (`NFR-S5`).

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

### 5. Seed Provisional Garment Catalog

Populate the provisional size M `Classic Crew-Neck T-Shirt` record into `tshirt_studio_dev` (repeatable and idempotent; existing referenced calibration records are never overwritten):

```bash
PYTHONPATH=backend backend/.venv/bin/python -s -m app.db.seed
```

### 6. Start FastAPI and Frontend Studio

1. Ensure PostgreSQL is running, migrations are applied, the garment catalog is seeded, and the storage root directory exists (`mkdir -p backend/storage/{originals,background_removed,enhanced,tmp}`).
2. **Start FastAPI (loopback-only `127.0.0.1:8000`):**
   ```bash
   backend/.venv/bin/python -s -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
   ```
   Verify full readiness (`200 OK` with `status`, `database`, `storage`, `timestamp`; returns `503 SERVICE_UNHEALTHY` if PostgreSQL or storage root is unreachable):
   ```bash
   curl http://127.0.0.1:8000/api/v1/health
   ```
3. **Start Vite Frontend Studio (loopback-only `127.0.0.1:5173`):**
   ```bash
   npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
   ```
   Open `http://127.0.0.1:5173/` in a browser. Allowed local CORS origins are configured explicitly via `CORS_ALLOWED_ORIGINS` (`http://localhost:5173,http://127.0.0.1:5173`; wildcard `*` is rejected).

#### Basic Studio Usage
1. Pick a garment colour swatch or custom hex colour in **Garment Colour**.
2. Choose **Front**, **Back**, **Left Sleeve**, or **Right Sleeve** in **Garment Surface** and upload a static PNG, JPEG, or WebP artwork (a draft project is automatically created on first upload).
3. Drag, corner-resize, rotate, lock aspect ratio or placement, and inspect physical dimensions (`cm`), collar/shoulder reference offsets, effective DPI, and out-of-bounds percentage in the right sidebar (use **Verify API** to cross-check against the backend validator).
4. Orbit/zoom the 3D garment, toggle **Studio**/**Cinematic** lighting, **Turntable** speed, and camera presets, and use **Undo**/**Redo** in the header.
5. Enter a project name and click **Save Project** to persist all four surfaces atomically; open **Projects** to reload or soft-archive saved projects.

### 7. Run Automated Tests and Frontend Checks

- **Backend integration & regression tests** (ensure PostgreSQL is running; strictly targets `tshirt_studio_test` and temporary storage directories — never `tshirt_studio_dev`):
  ```bash
  PYTHONPATH=backend backend/.venv/bin/python -s -m unittest discover -s backend/tests -v
  ```
- **Frontend lint, unit tests, TypeScript type-check, and production build:**
  ```bash
  npm --prefix frontend run lint
  npm --prefix frontend test
  npm --prefix frontend run build
  ```

### 8. Back Up and Restore the Database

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
- **Provisional Garment Calibration & Procedural Prototype Mesh:** The current procedural 3D crew-neck T-shirt (`frontend/src/utils/tshirtGeometry.ts`) and seeded size M calibration (`30×40 cm` torso, `10×10 cm` sleeves, `150 DPI` warning threshold) are provisional prototype approximations and are **not verified for commercial garment manufacturing**. Replacing the procedural mesh later with a calibrated glTF/GLB asset will require re-verifying UV correspondence and calibration versioning.
- **Bundle & Rendering Notes:** The frontend production build currently ships Three.js in a single bundle (`~1.2 MB` raw / `~335 KB` gzip) without route/chunk splitting yet; procedural geometry uses simple ribbed/cuff approximations rather than high-poly cloth simulation.
- **Provisional Export & Deferred Contracts:** Export formats, 3D export rendering strategy, asynchronous export artifact delivery, backend `Idempotency-Key` persistence/retention (required before duplicate-submission protection can be considered implemented and verified), and stakeholder confirmation of provisional blank-garment quotation eligibility remain open pending technical evaluation and review.
