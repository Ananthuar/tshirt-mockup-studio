# T-Shirt Mockup and Customization Studio

An internship prototype web application designed for interactive 2D and 3D T-shirt mockup visualization, artwork placement, print-quality validation, AI-assisted artwork preparation, project management, and quotation requests.

This prototype is inspired by [https://kwoh.space/mockup](https://kwoh.space/mockup) as a functional and visual reference. It is an independent project with no official affiliation with the reference application.

---

## Features and Implementation Status

> **Status Note:** Core backend persistence, image storage/validation, interactive 2D/3D T-shirt customization studio, and real CPU AI background removal (`rembg` / `u2net`) & image resolution enhancement (`Real-ESRGAN v3` via `spandrel` + CPU PyTorch) are **implemented** on `main` (through Task 21). Design export, quotation requests, and multi-user authentication remain **planned** for subsequent milestones per the approved [Software Requirements Specification](docs/SRS.md).

### Implemented (Through Task 21)
- **Interactive 3D Garment Visualization:** Orbit and zoom around an original procedural 3D short-sleeve crew-neck T-shirt model (provisional size M physical reference) using Three.js and React Three Fiber.
- **Interactive 2D Design Editor:** Drag, corner-resize (with optional aspect-ratio lock), rotate, and lock/unlock artwork in a calibrated 2D print canvas synchronized in real time with the 3D garment preview.
- **Independent Multi-Surface Customization:** Customize **front**, **back**, **left sleeve**, and **right sleeve** surfaces independently via dedicated UV print meshes and shared Zustand store state.
- **Artwork Upload and Storage:** Upload static PNG, JPEG, and WebP artwork with server-side signature/pixel-limit validation, EXIF orientation measurement, true alpha-channel transparency detection, and immutable preservation of original files.
- **AI-Powered Background Removal (`rembg` · `u2net`):** Run real CPU ONNX inference on original uploads (`POST /api/v1/artworks/{id}/remove-background`) to generate verified transparent PNG variants with before/after preview, explicit Accept/Reject controls, immutable lineage, and undo/redo support.
- **AI-Powered Image Resolution Enhancement (`Real-ESRGAN v3` · `2×` / `4×`):** Run real tiled CPU super-resolution via `spandrel` + CPU PyTorch (`POST /api/v1/artworks/{id}/upscale`) on original or accepted `background_removed` variants while preserving alpha transparency, before/after DPI comparison at unchanged physical cm, resolution-vs-detail notice, and Accept/Reject controls.
- **Garment Colour Customization:** Select preset fabric swatches or custom `#RRGGBB` hex colours reflected immediately on the 3D garment.
- **Lighting, Camera, and Turntable Controls:** Switch between **Studio** and **Cinematic** lighting modes, jump to surface camera presets, and configure turntable rotation (**Off**, **Slow**, **Normal**, **Fast**).
- **Physical Print Dimensions and Reference Positioning:** View and edit print dimensions in centimetres (`ROUND_HALF_UP`) and garment reference offsets (below front/back collar or sleeve shoulder seam).
- **DPI and Printable-Area Validation:** Compute unrounded minimum-axis effective DPI, flag provisional low-resolution warnings (`< 150 DPI`), calculate exact rotated out-of-bounds percentage via Sutherland-Hodgman clipping, and cross-check via `POST /api/v1/projects/{project_id}/validate`.
- **Project Persistence and Soft Archival:** Create draft projects, save all four independent surface placements atomically (`PUT /api/v1/projects/{project_id}`), reload saved projects, and soft-archive projects non-destructively (`DELETE /api/v1/projects/{project_id}`).
- **Undo and Redo:** Reversible editing history with single-gesture grouping across drag, resize, rotation, and accepted AI variant swaps.

### Planned (Upcoming Milestones)
- **Design Export:** Export customized garment designs *(formats and rendering strategy provisional pending evaluation)*.
- **Quotation Requests:** Submit customer quotation requests capturing an immutable backend snapshot of the submitted design *(provisionally allowing plain blank-garment quotations pending stakeholder confirmation)*.

---

## Technology Stack

| Area | Technologies |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS v4, Three.js, React Three Fiber, Zustand, `oxlint`, Node `node --test` |
| **Backend** | Python `3.12.16`, FastAPI `0.166.0`, Uvicorn `0.56.0`, Pydantic `2.14.4`, `pydantic-settings` `2.16.4`, `unittest` |
| **Database & Storage** | PostgreSQL `18.7` (isolated Conda prefix), SQLAlchemy `2.1.10`, `psycopg[binary]` `3.3.10`, Alembic `1.20.1`, backend-managed file storage |
| **Image Processing & AI** | Pillow `13.0.0`, `opencv-python-headless` `5.1.0.95`, NumPy `2.5.5`, `rembg[cpu]` `2.0.92`, `onnxruntime` `1.32.0`, `spandrel` `0.4.2`, `torch` `2.15.0+cpu`, `torchvision` `0.29.2+cpu` |
| **Development Tools** | Git, npm, project-local Python virtual environment (`backend/.venv`) |

> **AI Implementation Note:** Real-ESRGAN super-resolution runs authentic official `xinntao/Real-ESRGAN` `realesr-general-x4v3.pth` weights via `spandrel==0.4.2` + CPU-only PyTorch (`torch==2.15.0+cpu`, `weights_only=True`) rather than the legacy `basicsr`/`realesrgan` package stack to maintain clean Python `3.12` / NumPy `2.5` compatibility without CUDA dependencies.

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
│   │   ├── api/                # REST routes (health, garments, projects, artworks, ai)
│   │   ├── core/               # Typed pydantic-settings config & unified error handling
│   │   ├── db/                 # SQLAlchemy engine, sessions, idempotent garment seed
│   │   ├── models/             # ORM models (garments, projects, artworks, surface_designs, quote_requests)
│   │   ├── schemas/            # Pydantic request/response contracts (incl. AI schemas)
│   │   └── services/           # FileStorage, ImageProcessing, AI runtimes/models, Garment, Project, Artwork, PrintValidation
│   ├── requirements.in
│   ├── requirements.txt
│   └── tests/                  # Isolated unittest integration, regression & real AI inference suite
├── docs/                       # Approved v1.0 SRS, Architecture, Database, API & Development Rules
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── src/
    │   ├── components/         # Header, GarmentViewer, DesignEditor, AI controls/preview, ProjectsModal
    │   ├── services/           # Typed API client & draft/upload/AI/save workflow orchestration
    │   ├── store/              # Production Zustand useDesignStore (4 slices + undo/redo + AI correlation)
    │   ├── types/              # Shared API & canonical design state types
    │   └── utils/              # Procedural 3D T-shirt geometry & print-validation engine
    └── tests/                  # Automated frontend studio unit tests (node --test)
```

Runtime directories (`backend/.venv/`, `backend/runtime/`, `backend/pgdata/`, `backend/storage/`, `backend/ai_models/`, `backend/backups/`, `backend/.env`, `frontend/node_modules/`, `frontend/dist/`) remain excluded from Git.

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

- **Current Phase:** Task 21 completed on `main` — Real CPU AI Background Removal (`rembg` / `u2net`) and AI Image Resolution Enhancement (`Real-ESRGAN v3` `2×`/`4×` via `spandrel` + CPU PyTorch) integrated end-to-end across backend, frontend, automated tests, and live browser verification.
- **Implemented Foundations:**
  - Version 1.0 project specifications: [Software Requirements Specification](docs/SRS.md), [System Architecture](docs/ARCHITECTURE.md), [Database Design](docs/DATABASE.md), [REST API Specification](docs/API.md), and [Development Rules and Engineering Guidelines](docs/DEVELOPMENT_RULES.md).
  - Backend (`backend/`): Python `3.12.16`, FastAPI `0.166.0`, typed `pydantic-settings`, explicit loopback CORS, unified error envelope, isolated project-local PostgreSQL `18.7`, SQLAlchemy `2.1.10`, Alembic `1.20.1` five-table schema, idempotent provisional size M garment seed, `FileStorageService`, `ImageProcessingService`, checksum-verified `AIModelManager`, thread-safe CPU `RembgBackgroundRemovalEngine` + tiled `RealEsrganUpscaleEngine`, `BackgroundRemovalService`, `ImageEnhancementService`, full `GET /api/v1/health` readiness, garment catalog endpoints, full project CRUD/save/soft-archive endpoints, `POST /api/v1/projects/{id}/validate`, artwork upload/retrieval endpoints, and `POST /api/v1/artworks/{id}/remove-background` & `/upscale`.
  - Frontend (`frontend/`): Desktop-first responsive 2D/3D studio with original procedural 4-surface 3D T-shirt (`GarmentViewer`), interactive 2D `DesignEditor`, production `useDesignStore` (4 slices, undo/redo, active-surface-independent `UploadContext` & `AIOperationContext`), colour customization, lighting/turntable/camera controls, `BackgroundRemover`, `ImageEnhancer` (`2×`/`4×`), `AIPreviewModal` before/after comparison with Accept/Reject, real-time DPI/bounds validation + server verification, and Save/Load/Archive project management.
- **Pending Milestones:**
  - Quotation request submission (`POST /api/v1/projects/{id}/quotes`, `GET /api/v1/quotes/{id}`) and finalized design export workflow (`POST /api/v1/projects/{id}/export`).
  - Target asynchronous job queue transition (`202 Accepted` + `GET /api/v1/jobs/{job_id}`) and mandatory pre-exposure authentication/authorization (`NFR-S5`).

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

### 6. AI Dependencies, Model Provisioning, Resource Limits, and Troubleshooting

#### Installing CPU-Only AI Dependencies
All backend dependencies—including CPU-only PyTorch (`+cpu` index, zero CUDA wheels), `onnxruntime`, `rembg[cpu]`, and `spandrel`—are pinned in `backend/requirements.txt`:

```bash
backend/.venv/bin/python -s -m pip install --only-binary=:all: -r backend/requirements.txt
```

#### Provisioning and Verifying Official AI Models
Download and cryptographically verify both official model weights into the gitignored `backend/ai_models/` directory (`AI_MODELS_DIR=./ai_models`):

```bash
PYTHONPATH=backend backend/.venv/bin/python -s -m app.services.ai_model_manager
```

| Feature | Model | Provenance & License | Size | Verified SHA-256 |
| :--- | :--- | :--- | :--- | :--- |
| **Background Removal** | `u2net.onnx` | `danielgatis/rembg` `v0.0.0` (`Apache-2.0`) | `175,997,641` B (`167.8 MiB`) | `8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491` |
| **Image Enhancement (`2×` / `4×`)** | `realesr-general-x4v3.pth` | `xinntao/Real-ESRGAN` `v0.2.5.0` (`BSD-3-Clause`) | `4,885,111` B (`4.66 MiB`) | `8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292` |

- **Safe Model Loading:** Both models are verified against expected byte size and SHA-256 before loading; Real-ESRGAN weights are loaded strictly with `torch.load(..., map_location="cpu", weights_only=True)` via `spandrel`.
- **Supported Enhancement Scales:** `2×` (default) and `4×`. Native `4×` runs tiled `realesr-general-x4v3` (`SRVGGNetCompact`); `2×` runs `4×` neural super-resolution followed by anti-aliased `INTER_LANCZOS4` downsampling to exact `2×` dimensions (matching official `RealESRGANer(outscale=2)`). Transparent PNG inputs bleed foreground RGB colors across transparent borders before inference and preserve the alpha channel cleanly.
- **Measured CPU Performance (Intel Core i5-1135G7, 4C/8T, 15 GiB RAM, 0 swap):**
  - Model init: `~0.33s` (`u2net` ONNX session, reused across requests), `~0.03s` (`realesr-general-x4v3`).
  - Background removal: `~0.57s` warm (`600×462`), `~2.14s` end-to-end including cold session init in browser (`360×270`).
  - Resolution enhancement (tiled `256px` / `16px` pad): `~1.02s` (`300×231 → 1200×924`), `~2.91s` (`400×400 → 800×800` 2×), `~3.73s` (`360×270 → 1440×1080` 4×), `~4.24s` (`600×462 → 2400×1848` 4×).
  - Combined peak RSS (both models loaded): `~1.42 GiB`.
- **Conservative Resource Limits (`backend/.env.example` defaults):**
  - `AI_MAX_CONCURRENCY=1`, `AI_CONCURRENCY_WAIT_TIMEOUT_SECONDS=60`, `AI_INFERENCE_TIMEOUT_SECONDS=120`, `AI_CPU_THREADS=4`
  - `AI_UPSCALE_TILE_SIZE=256`, `AI_UPSCALE_TILE_PAD=16`
  - `AI_MAX_BG_INPUT_PIXELS=16000000`, `AI_MAX_UPSCALE_INPUT_PIXELS=4000000`
  - `AI_MAX_OUTPUT_WIDTH_PX=8192`, `AI_MAX_OUTPUT_HEIGHT_PX=8192`, `AI_MAX_OUTPUT_PIXELS=25000000`, `AI_MAX_OUTPUT_BYTES=31457280` (30 MiB)
- **Troubleshooting:**
  - `503 AI_SERVICE_UNAVAILABLE`: Model weights are missing or failed SHA-256 verification. Run `PYTHONPATH=backend backend/.venv/bin/python -s -m app.services.ai_model_manager`.
  - `503 AI_SERVICE_BUSY`: Another CPU inference task currently holds the single concurrency slot (`AI_MAX_CONCURRENCY=1`). Wait for the active task to finish and retry.
  - `413 IMAGE_PIXEL_LIMIT_EXCEEDED`: Requested scale exceeds configured input/output pixel limits; switch from `4×` to `2×` or upload a smaller source image.
  - `409 INVALID_SOURCE_PROCESSING_TYPE`: Background removal requires an `original` upload; enhancement accepts `original` or `background_removed` (use **Undo** to revert to an eligible variant).

### 7. Start FastAPI and Frontend Studio

1. Ensure PostgreSQL is running, migrations are applied, the garment catalog is seeded, AI models are verified, and the storage root directory exists (`mkdir -p backend/storage/{originals,background_removed,enhanced,tmp}`).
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

#### Basic Studio and AI Workflow
1. Pick a garment colour swatch or custom hex colour in **Garment Colour**.
2. Choose **Front**, **Back**, **Left Sleeve**, or **Right Sleeve** in **Garment Surface** and upload a static PNG, JPEG, or WebP artwork (a draft project is automatically created on first upload).
3. For opaque uploads, click **Remove Background** in **AI Background Removal**, inspect the Before/After checkerboard preview, and click **Accept Result** (updates 2D & 3D immediately with one undoable history step) or **Reject (Keep Current)**.
4. For low-resolution uploads (original or accepted background-removed), choose **2×** or **4×** in **AI Resolution Enhance**, click **Enhance Resolution**, review pixel dimensions, recalculated DPI at unchanged physical cm, and the resolution-vs-detail notice, then **Accept** or **Reject**.
5. Drag, corner-resize, rotate, lock aspect ratio or placement, inspect print quality / **Verify API**, orbit/zoom the 3D garment, and use **Undo**/**Redo** across edits and AI variants.
6. Enter a project name and click **Save Project** to persist all four surfaces atomically; open **Projects** to reload or soft-archive saved projects.

### 8. Run Automated Tests and Frontend Checks

- **Backend integration, regression & real CPU AI tests** (ensure PostgreSQL is running and models are provisioned; strictly targets `tshirt_studio_test` and temporary storage directories — never `tshirt_studio_dev`):
  ```bash
  PYTHONPATH=backend backend/.venv/bin/python -s -m unittest discover -s backend/tests -v
  ```
- **Frontend lint, unit tests, TypeScript type-check, and production build:**
  ```bash
  npm --prefix frontend run lint
  npm --prefix frontend test
  npm --prefix frontend run build
  ```

### 9. Back Up and Restore the Database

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
- **AI Execution Mode & Quality Limitations:** Initial AI endpoints execute off the FastAPI event loop in a bounded single-concurrency worker (`AI_MAX_CONCURRENCY=1`, returning `201 Created` synchronously per `docs/API.md` Phase 1) rather than via a persistent async job queue (`202 Accepted` + `GET /api/v1/jobs/{job_id}`). AI upscaling (`Real-ESRGAN v3`) increases pixel resolution and recalculated effective DPI, but does not guarantee recovery of lost original detail or commercial print quality. Large inputs (`> 4 MP` for upscaling or outputs `> 25 MP` / `8192 px`) are rejected (`413`) to protect RAM on CPU-only hosts without swap.
- **Provisional Garment Calibration & Procedural Prototype Mesh:** The current procedural 3D crew-neck T-shirt (`frontend/src/utils/tshirtGeometry.ts`) and seeded size M calibration (`30×40 cm` torso, `10×10 cm` sleeves, `150 DPI` warning threshold) are provisional prototype approximations and are **not verified for commercial garment manufacturing**. Replacing the procedural mesh later with a calibrated glTF/GLB asset will require re-verifying UV correspondence and calibration versioning.
- **Bundle & Rendering Notes:** The frontend production build currently ships Three.js in a single bundle (`~1.2 MB` raw / `~335 KB` gzip) without route/chunk splitting yet; procedural geometry uses simple ribbed/cuff approximations rather than high-poly cloth simulation.
- **Provisional Export & Deferred Contracts:** Export formats, 3D export rendering strategy, asynchronous export artifact delivery, backend `Idempotency-Key` persistence/retention (required before duplicate-submission protection can be considered implemented and verified), and stakeholder confirmation of provisional blank-garment quotation eligibility remain open pending technical evaluation and review.
