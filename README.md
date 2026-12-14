# T-Shirt Mockup and Customization Studio

An interactive 2D and 3D web application for T-shirt customization, real-time garment visualization, physical print-quality validation, CPU-based AI artwork preparation, project management, design export, and quotation request capture.

> **Prototype Delivery Scope:** Developed as an internship prototype (feature-complete through all 13 approved functional requirements `FR01`–`FR13` plus multi-size `S`–`XXL` calibration, Apple Liquid Glass Light/Dark UI, thin-shell sculpted 3D garment geometry, garment-shaped 2D precision editor with live physical measurements, extended artwork coverage, and continuous 360-degree sleeve wrapping). This prototype runs strictly on **loopback (`127.0.0.1`) for isolated local single-user use** and is **not a production-ready commercial system**—authentication/authorization (`NFR-S5`), manufacturer-certified calibration, and asynchronous AI job queues remain mandatory gates before any public or commercial deployment.

This project is inspired by [https://kwoh.space/mockup](https://kwoh.space/mockup) as an independent functional and visual reference with no official affiliation.

---

## Project Overview

### Problem Statement
Custom apparel buyers and print teams frequently struggle with disconnect between flat graphic placement tools and how artwork actually wraps around a real garment. Common failure modes include uploading low-resolution images that print blurry, placing artwork over opaque rectangular backgrounds, misjudging physical size in centimetres across different garment sizes, and discovering boundary clipping only after files reach pre-press.

### Project Objectives
- Deliver a responsive, desktop-first creative studio combining a **real-time interactive 3D T-shirt preview** with a **garment-shaped 2D precision editor** synchronized via a single client state store.
- Provide **physical centimetre sizing and live placement measurements** across five T-shirt sizes (**S, M, L, XL, XXL**) while preserving physical artwork dimensions when switching sizes.
- Offer **server-verified print quality validation** (unrounded conservative effective DPI, low-resolution warnings, and rotated out-of-bounds coverage) alongside clear separation between **visual mockup freedom** and **calibrated manufacturing print boundaries**.
- Integrate **real local CPU AI tools** for background removal (`rembg`) and resolution enhancement (`Real-ESRGAN`) with immutable original upload preservation, interactive before/after comparison, and transparent disclaimers.
- Support **atomic multi-surface project persistence**, **immutable quotation snapshots**, and **calibrated ZIP print packs** plus **visual mockup sheet exports**.

---

## Application Screenshots

> All screenshots below are actual browser captures from the running local application (`1440×900`) using built-in studio sample artwork only.

### Studio Workspace — Light & Dark Liquid Glass Themes
| Light Theme (Optic White · Size M) | Dark Theme (Jet Black · Size M) |
| :---: | :---: |
| ![Main Studio Light Theme](docs/screenshots/01-studio-light.png) | ![Main Studio Dark Theme](docs/screenshots/02-studio-dark.png) |

### Independent Multi-Surface & Precision 2D Editing
| Back Customization & Garment Silhouette | Expanded 2D Precision Editor (Rotated + Live Measurements) |
| :---: | :---: |
| ![Front and Back Customization](docs/screenshots/03-front-back-customization.png) | ![Expanded Precision 2D Editor](docs/screenshots/04-precision-2d-editor.png) |

### Multi-Size Calibration & Continuous 360° Sleeve Wrapping
| Size XXL (Preserving Exact 18×18 cm Artwork) | Continuous 360° Sleeve Wrapping & Unwrapped 2D Sleeve Editor |
| :---: | :---: |
| ![Multi-Size XXL Customization](docs/screenshots/05-multi-size-comparison.png) | ![Continuous 360-Degree Sleeve Wrapping](docs/screenshots/06-sleeve-360-wrap.png) |

### Real AI Processing, Quotation & Export Workflows
| AI Background Removal Split Slider (`rembg · u2net`) | Production Quotation Modal | Design Export Modal (ZIP vs. Visual Mockup) |
| :---: | :---: | :---: |
| ![AI Background Removal Comparison](docs/screenshots/07-ai-comparison.png) | ![Quotation Modal](docs/screenshots/08-quotation-modal.png) | ![Export Modal](docs/screenshots/09-export-modal.png) |

---

## Key Features

### Original Functional Requirements (`FR01`–`FR13`)
- **Interactive 3D Garment Visualization (`FR01`):** Original Catmull-Clark subdivided thin-shell procedural cotton T-shirt (`frontend/src/utils/tshirtGeometry.ts`) with a welded ribbed crew-neck collar, natural oval sleeves, hollow folded cuffs and bottom hem, continuous cotton interior, PBR knit normal/roughness maps, cloth sheen, and soft studio/cinematic lighting. Full mouse-controlled 360° orbital rotation, scroll zoom, right-drag pan, damping, Reset View, and 12 smooth spherical camera preset transitions.
- **Artwork Upload & Immutable Preservation (`FR02`):** Upload static `PNG`, `JPEG`, and `WebP` files (plus built-in studio sample presets routed through the real upload pipeline) with server-side magic-byte/decode validation, decompression-bomb caps, EXIF orientation handling, true pixel-level alpha transparency detection (`alpha < 255`), and immutable preservation of original files.
- **Independent Four-Surface Customization (`FR03`):** Configure **Front**, **Back**, **Left Sleeve**, and **Right Sleeve** independently without cross-surface interference or bleed.
- **2D Precision Editor & Real-Time 3D Sync (`FR04`):** Drag, corner-resize, rotate, magnetically snap to center, nudge via keyboard arrows, zoom/expand, and lock aspect ratio or placement with zero per-frame backend API calls.
- **Garment Colour, Lighting & Turntable (`FR05`):** Preset fabric swatches and custom `#RRGGBB` hex colour picker, **Studio** and **Cinematic** lighting modes, and **Off / Slow / Normal / Fast** turntable rotation that automatically pauses during manual drag.
- **Physical Print Dimensions & Reference Measurements (`FR06`):** Real-time physical width/height (`cm`, normalized via 2-decimal `ROUND_HALF_UP`) and live planar/unwrapped clearances from collar/shoulder seam, left/right garment edges, bottom hem/cuff, and centerline.
- **DPI & Boundary Validation (`FR07`):** Conservative minimum-axis effective DPI evaluated unrounded against the provisional `150.0 DPI` warning threshold, plus exact Sutherland-Hodgman rotated bounding-box out-of-bounds percentage (`Verify API` cross-check supported).
- **AI Background Removal (`FR08`):** Real local CPU ONNX inference (`rembg` · `u2net.onnx`) generating verified transparent PNG variants from original uploads with interactive split-slider / side-by-side / zoom comparison and explicit Accept/Reject controls.
- **AI Resolution Enhancement (`FR09`):** Real tiled CPU super-resolution (`Real-ESRGAN v3` · `2×` / `4×` via `spandrel` + CPU PyTorch) supporting original or accepted `background_removed` artwork while preserving alpha transparency, displaying recalculated DPI at unchanged physical cm and an explicit resolution-vs-detail disclaimer.
- **Project Management (`FR10`):** Automatic draft creation on first upload, atomic 4-surface saving (`PUT /api/v1/projects/{id}`), project reload with unsaved-changes guards, and non-destructive soft archival (`DELETE /api/v1/projects/{id}`).
- **Undo & Redo (`FR11`):** Single-gesture history across drag, resize, rotation, garment colour/size switches, and accepted AI variants.
- **Design Export (`FR12`):** Synchronous binary downloads for **Print Surface Pack (ZIP)** (`150` or `300` DPI calibrated transparent RGBA PNGs clipped to manufacturing print bounds + `manifest.json` + `mockup_summary.png`) and **Visual Mockup Sheet (PNG)** (4-panel garment-shaped extended preview).
- **Quotation Requests (`FR13`):** Submits immutable backend-validated `design_snapshot` JSONB records (including unsaved edits and provisional blank-garment support) protected by durable PostgreSQL `Idempotency-Key` deduplication without altering saved projects, fabricating pricing, or claiming email delivery.

### Approved Enhancements Built on Top of `FR01`–`FR13`
- **Apple Liquid Glass-Inspired Light & Dark Themes:** Frosted translucent surfaces, crisp hairline borders, floating viewport controls, and accessible contrast across both appearances.
- **Multi-Size Provisional Calibration (`S`, `M`, `L`, `XL`, `XXL`):** Size-specific 3D garment geometry, 2D garment silhouettes, printable boundaries, exports, and validation; switching sizes preserves exact physical artwork width/height (`cm`), rotation, locks, and reference-relative offsets in one undoable step.
- **Extended Garment-Clipped Front/Back Mapping & Continuous 360° Sleeve Wrapping:** Artwork can extend freely beyond the recommended rectangular print box across the full exterior torso or wrap continuously 360° across the real sewn underarm seam of both sleeves via geodesic arc-length UV parameterization—while keeping calibrated manufacturing print validation and production ZIP clipping authoritative.

---

## Technology Stack

| Layer | Verified Prototype Stack |
| :--- | :--- |
| **Frontend** | React `19.3.1`, TypeScript `~7.0.2`, Vite `8.4.0`, Tailwind CSS `4.3.5`, Three.js `0.187.0`, `@react-three/fiber` `9.8.2`, Zustand `5.1.0`, `oxlint`, Node `node --test` |
| **Backend** | Python `3.12.16`, FastAPI `0.166.0`, Uvicorn `0.56.0`, Pydantic `2.14.4`, `pydantic-settings` `2.16.4`, Python `unittest` |
| **Database & ORM** | PostgreSQL `18.7`, SQLAlchemy `2.1.10`, `psycopg[binary]` `3.3.10`, Alembic `1.20.1` |
| **Image & AI (CPU)** | Pillow `13.0.0`, `opencv-python-headless` `5.1.0.95`, NumPy `2.5.5`, `rembg[cpu]` `2.0.92`, `onnxruntime` `1.32.0`, `spandrel` `0.4.2`, `torch` `2.15.0+cpu`, `torchvision` `0.29.2+cpu` |

> **Why `spandrel` + CPU PyTorch for Real-ESRGAN?** Loading official `xinntao/Real-ESRGAN` `realesr-general-x4v3.pth` weights through `spandrel` with `torch.load(..., map_location="cpu", weights_only=True)` maintains clean Python `3.12` / NumPy `2.5` compatibility with zero CUDA packages and safe tensor-only deserialization.

---

## System Architecture Overview

```mermaid
flowchart LR
    subgraph Browser["Frontend Studio (React + TS + Vite · 127.0.0.1:5173)"]
        Store["Zustand Design Store\n(4 Surfaces · Undo/Redo · Async Correlation)"]
        Editor["Garment-Shaped 2D Editor\n(Live cm Measurements · Unwrapped 360° Sleeves)"]
        Viewer["3D Garment Viewer\n(Three.js / R3F · Procedural Cotton Shell)"]
        Modals["AI Comparison · Projects · Quote · Export"]
        Editor <--> Store
        Viewer <--> Store
        Modals <--> Store
    end

    subgraph Backend["Backend API (FastAPI · 127.0.0.1:8000/api/v1)"]
        API["REST Routers & Pydantic Validation"]
        Services["Project · Artwork · Validation · Quote · Export Services"]
        AI["Bounded CPU AI Runtime\n(rembg u2net · Real-ESRGAN v3)"]
        API --> Services
        API --> AI
    end

    subgraph Data["Local Data Layer"]
        PG["PostgreSQL 18.7\n(5 Core Tables + idempotency_keys)"]
        FS["Backend File Storage\n(originals · background_removed · enhanced · tmp)"]
        Models["SHA-256 Verified AI Weights\n(backend/ai_models/)"]
    end

    Browser <-->|"REST JSON / Multipart / Binary\n(Loopback CORS)"| API
    Services <--> PG
    Services <--> FS
    AI <--> FS
    AI --> Models
```

For full architectural, schema, and API details (all preserved at Version `1.0`), see:
- [Software Requirements Specification](docs/SRS.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [Database Design](docs/DATABASE.md)
- [REST API Specification](docs/API.md)
- [Development Rules and Engineering Guidelines](docs/DEVELOPMENT_RULES.md)

Additional handover guides:
- [User Guide](docs/USER_GUIDE.md) — Step-by-step end-user manual
- [Installation and Handover Guide](docs/INSTALLATION.md) — Detailed setup, roles, migrations, AI provisioning, and troubleshooting
- [Final Project Summary](docs/PROJECT_SUMMARY.md) — Executive overview, `FR01`–`FR13` traceability matrix, engineering decisions, and test summary
- [Demonstration Guide](docs/DEMO_GUIDE.md) — Practical 5–8 minute founder demo script

---

## Provisional Multi-Size Calibration Reference (`S`–`XXL`)

Seeded idempotently by `backend/app/db/seed.py` (mirrored in `frontend/src/utils/garmentCalibration.ts`) using **flat garment measurements** (flat chest width pit-to-pit, **not** body chest circumference). **Provisional prototype calibration only — not manufacturer-certified.**

| Size | Flat Chest Width | Body Length (HPS) | Shoulder Width | Sleeve Length | Sleeve Opening | Collar Width | Front/Back Printable Box | Front/Back Collar Offset | Sleeve Printable Box (Shoulder Offset) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **S** | 48.0 cm | 69.0 cm | 43.5 cm | 20.0 cm | 16.5 cm | 17.0 cm | 28.0 × 38.0 cm | 6.5 / 5.5 cm | 9.5 × 9.5 cm (4.5 cm) |
| **M** *(default)* | 51.0 cm | 72.0 cm | 46.0 cm | 21.0 cm | 17.5 cm | 17.8 cm | 30.0 × 40.0 cm | 7.0 / 6.0 cm | 10.0 × 10.0 cm (5.0 cm) |
| **L** | 54.0 cm | 75.0 cm | 48.5 cm | 22.0 cm | 18.5 cm | 18.6 cm | 32.0 × 42.0 cm | 7.5 / 6.5 cm | 10.5 × 10.5 cm (5.5 cm) |
| **XL** | 57.0 cm | 78.0 cm | 51.0 cm | 23.0 cm | 19.5 cm | 19.4 cm | 34.0 × 44.0 cm | 8.0 / 7.0 cm | 11.0 × 11.0 cm (5.8 cm) |
| **XXL** | 60.0 cm | 81.0 cm | 53.5 cm | 24.0 cm | 20.5 cm | 20.2 cm | 36.0 × 46.0 cm | 8.5 / 7.5 cm | 11.5 × 11.5 cm (6.0 cm) |

---

## Repository Structure

```text
tshirt-mockup-studio/
├── .gitignore
├── README.md
├── backend/
│   ├── .env.example                 # Safe environment variable template (placeholders only)
│   ├── alembic.ini                  # Alembic configuration (credentials loaded from .env)
│   ├── alembic/versions/            # 92dfcc045fd4 (5 core tables) + c4e8a91f2b30 (idempotency_keys)
│   ├── app/
│   │   ├── api/                     # FastAPI routers (health, garments, projects, artworks, ai, exports, quotes)
│   │   ├── core/                    # Typed settings & unified error responses
│   │   ├── db/                      # SQLAlchemy engine, sessions, idempotent S–XXL catalog seed
│   │   ├── models/                  # ORM models (6 tables)
│   │   ├── schemas/                 # Pydantic request/response contracts
│   │   └── services/                # Storage, ImageProcessing, AIModelManager, AI runtime, Validation, Export, Quote
│   ├── requirements.in              # Direct pinned backend dependencies
│   ├── requirements.txt             # Complete resolved backend lockfile (CPU PyTorch index)
│   └── tests/                       # 42 isolated unittest cases (DB, storage, API, real CPU AI, quotes, exports)
├── docs/
│   ├── screenshots/                 # 9 optimized actual application screenshots
│   ├── SRS.md                       # Version 1.0 Software Requirements Specification
│   ├── ARCHITECTURE.md              # Version 1.0 System Architecture
│   ├── DATABASE.md                  # Version 1.0 Database Design
│   ├── API.md                       # Version 1.0 REST API Specification
│   ├── DEVELOPMENT_RULES.md         # Version 1.0 Engineering & Workflow Guidelines
│   ├── ACCEPTANCE_REPORT.md         # Core prototype acceptance audit record
│   ├── USER_GUIDE.md                # Beginner-friendly end-user manual
│   ├── INSTALLATION.md              # Reproducible installation & handover guide
│   ├── PROJECT_SUMMARY.md           # Executive summary & FR01–FR13 traceability matrix
│   └── DEMO_GUIDE.md                # 5–8 minute founder demonstration guide
└── frontend/
    ├── .env.example                 # Loopback VITE_API_BASE_URL template
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── src/
    │   ├── components/              # Header, GarmentViewer, DesignEditor, AI modals, QuoteModal, ExportModal, ProjectsModal
    │   ├── services/                # API client, asset cache, workflow orchestration
    │   ├── store/                   # Zustand useDesignStore
    │   ├── types/                   # TypeScript contracts
    │   └── utils/                   # tshirtGeometry, fabricMaterials, garmentCalibration, garmentMeasurements, printValidation
    └── tests/                       # 12 automated frontend unit & geometry tests (node --test)
```

Excluded from Git by `.gitignore`: `backend/.env`, `frontend/.env`, `backend/.venv/`, `backend/runtime/`, `backend/pgdata/`, `backend/storage/`, `backend/ai_models/`, `backend/backups/`, `frontend/node_modules/`, and `frontend/dist/`.

---

## Quick Start & Setup

> **Fresh-Machine Reproducibility Notice:** All setup, startup, and test commands below were verified on the project's Arch Linux development host (Python `3.12.16`, Node.js `v26.14.0`, npm `12.2.3`, project-local Conda PostgreSQL `18.7`). Portable fresh-machine installation instructions for standard system PostgreSQL are provided here and in [docs/INSTALLATION.md](docs/INSTALLATION.md), but **have not yet been independently verified on a second clean machine**.

### Prerequisites
- **Git**
- **Node.js** `26.x` (verified on `v26.14.0`, npm `12.2.3`; `frontend/package.json` declares `node: ^26.0.0`)
- **Python** `3.12.x` (verified on `3.12.16` with `venv` and `pip`)
- **PostgreSQL** `18.x` (or PostgreSQL `16+` with `pgcrypto` / `gen_random_uuid()` support; verified on `18.7`)
- **Hardware:** Modern WebGL-capable desktop browser and at least `~4–8 GiB` free RAM (`~1.42 GiB` peak backend RSS when both CPU AI models are loaded)

### 1. Install Dependencies
```bash
# Frontend dependencies (reproducible lockfile install)
npm --prefix frontend ci

# Backend Python virtual environment and pinned CPU-only dependencies
python3.12 -m venv backend/.venv
backend/.venv/bin/python -s -m pip install --upgrade pip
backend/.venv/bin/python -s -m pip install --only-binary=:all: -r backend/requirements.txt
```

### 2. Configure Environment Variables & Storage
```bash
cp backend/.env.example backend/.env
chmod 600 backend/.env
# Edit backend/.env and replace CHANGE_ME_* placeholders with strong local passwords

# Optional frontend override (defaults to http://127.0.0.1:8000/api/v1)
cp frontend/.env.example frontend/.env

# Create backend-managed storage directories
mkdir -p backend/storage/{originals,background_removed,enhanced,tmp}
```

### 3. Database Setup (Existing Arch Linux Host vs. Portable Setup)

- **Existing Arch Linux Dev Host (project-local Conda PostgreSQL in `backend/runtime/pg-env`):**
  ```bash
  backend/runtime/pg-env/bin/pg_ctl -D backend/pgdata -l backend/runtime/postgres.log -w start
  backend/runtime/pg-env/bin/pg_isready -h 127.0.0.1 -p 5432
  ```
- **Portable Fresh-Machine Setup (system PostgreSQL):** Start your local PostgreSQL service on `127.0.0.1:5432`, create least-privilege roles (`tshirt_studio_migrator` and `tshirt_studio_app`) plus databases (`tshirt_studio_dev` and `tshirt_studio_test`) as detailed in [docs/INSTALLATION.md](docs/INSTALLATION.md#4-postgresql-setup-roles-and-databases).

Then apply Alembic migrations and seed the provisional `S`–`XXL` garment catalog:
```bash
# Apply migrations to development and isolated test databases
backend/.venv/bin/alembic -c backend/alembic.ini upgrade head
backend/.venv/bin/alembic -c backend/alembic.ini -x target=test upgrade head

# Seed provisional S–XXL garment catalog (idempotent)
PYTHONPATH=backend backend/.venv/bin/python -s -m app.db.seed
```

### 4. Provision & Verify Official AI Models
Downloads `u2net.onnx` (`167.8 MiB`, Apache-2.0) and `realesr-general-x4v3.pth` (`4.66 MiB`, BSD-3-Clause) into gitignored `backend/ai_models/` and verifies exact byte size and SHA-256 checksums:
```bash
PYTHONPATH=backend backend/.venv/bin/python -s -m app.services.ai_model_manager
```

### 5. Start the Application (Loopback-Only)
Open two terminals from the repository root:

- **Terminal 1 — FastAPI Backend (`http://127.0.0.1:8000`):**
  ```bash
  backend/.venv/bin/python -s -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
  ```
  Health check: `curl http://127.0.0.1:8000/api/v1/health`

- **Terminal 2 — Vite Frontend Studio (`http://127.0.0.1:5173`):**
  ```bash
  npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
  ```
  Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/) in your browser.

### 6. Stop All Services Gracefully
1. Press `Ctrl+C` in the Vite and Uvicorn terminals.
2. Stop PostgreSQL:
   - **Existing Arch Linux local PG:**
     ```bash
     backend/runtime/pg-env/bin/pg_ctl -D backend/pgdata -m fast -w stop
     ```
   - **Portable system PostgreSQL:** `sudo systemctl stop postgresql` (or your OS service manager).

---

## Testing & Verification Commands

Ensure PostgreSQL is running and AI models are provisioned before running backend tests. Backend tests run exclusively against the isolated `tshirt_studio_test` database and temporary storage directories (never `tshirt_studio_dev`).

```bash
# Backend schema drift check & full 42-test regression suite (including real CPU AI inference)
backend/.venv/bin/alembic -c backend/alembic.ini check
PYTHONPATH=backend backend/.venv/bin/python -s -m unittest discover -s backend/tests -v

# Frontend automated tests (12 tests), linter, strict TypeScript check, and production build
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build
```

---

## Known Limitations

- **Provisional Garment Measurements:** Seeded `S`–`XXL` flat-garment dimensions, sleeve wrap circumferences, and the `150.0 DPI` threshold are provisional prototype calibrations and are **not manufacturer-certified** for commercial cutting or printing.
- **Visual Mockup Coverage vs. Production Printing:** Extended front/back artwork coverage and continuous 360-degree exterior sleeve wrapping in the 2D/3D studio and `mockup_sheet_png` are visual previews; standard DTG/screen printing processes typically remain bounded to the recommended manufacturing print box, and `print_bundle_zip` clips strictly to those calibrated print bounds.
- **Planar vs. Curved Fabric Distances:** Live 2D editor annotations report planar (or unwrapped sleeve) centimetre clearances rather than exact 3D curved cloth tension geodesics.
- **Local Single-User Scope (`NFR-S5` Deferred):** Server-side authentication, authorization, and user ownership enforcement are **not implemented** in this prototype. Never bind servers to `0.0.0.0` or expose this prototype on a shared or public network before implementing `NFR-S5`.
- **CPU AI Inference Latency & Caps:** AI endpoints execute synchronously off the FastAPI event loop (`201 Created`) with `AI_MAX_CONCURRENCY=1` on CPU (measured `~0.6–2.1 s` for background removal, `~1.0–4.2 s` for tiled upscaling on an Intel Core i5-1135G7). Very large inputs (`> 4 MP` for upscaling or outputs `> 25 MP` / `8192 px`) are rejected (`413`) to prevent memory exhaustion on CPU-only machines.
- **AI Upscaling Detail Disclaimer:** Super-resolution increases pixel count and recalculated DPI, but **cannot guarantee recovery of lost original detail** or commercial print sharpness.
- **No Automated Commercial Pricing or Outbound Email:** Quotation requests store immutable server-validated design snapshots in PostgreSQL for manual review; the prototype does not compute commercial pricing or send confirmation emails.
- **Single Artwork per Surface (`A1`) & Unverified Clean-Machine Install:** Each garment surface currently holds one active placement (`UNIQUE (project_id, surface)`), and fresh-machine installation on a second clean OS has not yet been tested.

---

## Future Improvements

- **Mandatory Pre-Exposure Security (`NFR-S5`):** User authentication, role-based authorization (`401`/`403`), project ownership scoping, and admin quotation review endpoints.
- **Manufacturer Calibration & Physical Verification:** Replace provisional `S`–`XXL` calibrations with verified garment vendor spec sheets and optionally add alpha-trimmed out-of-bounds validation.
- **Phase 2 Asynchronous AI & Export Workers:** Transition AI endpoints to `202 Accepted` + `GET /api/v1/jobs/{job_id}` backed by persistent worker queues (`processing_jobs` or Redis/Celery) for multi-user concurrency and optional GPU acceleration.
- **Multi-Layer Artwork & Text Tools:** Relax `UNIQUE (project_id, surface)` to support multiple layered graphics, typography layers, and blend controls per surface.
- **Cloud Storage & Additional Garments:** Swap local `FileStorageService` for S3-compatible object storage and extend the garment catalog beyond crew-neck T-shirts (hoodies, sweatshirts, long-sleeve tees).
