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

- **Current Phase:** Documentation and repository baseline ready for initial commit review.
- **Application Code:** Implementation has **not** started; no frontend or backend features are implemented or tested yet.
- **Completed Milestones:**
  - Prepared Version 1.0 project specifications: [Software Requirements Specification](docs/SRS.md), [System Architecture](docs/ARCHITECTURE.md), [Database Design](docs/DATABASE.md), [REST API Specification](docs/API.md), and [Development Rules and Engineering Guidelines](docs/DEVELOPMENT_RULES.md).
  - Configured the root `.gitignore` for frontend, backend, database runtime, and provisional AI cache exclusions.
  - Completed and verified the Version 1.0 cross-document consistency pass aligning all specifications and repository configuration.
- **Upcoming Milestones:**
  1. Review and create the initial documentation baseline Git commit.
  2. Verify frontend runtime and dependency compatibility.
  3. Initialize and test the frontend application.
  4. Verify backend runtime and dependency compatibility.
  5. Initialize and test the backend application.
  6. Perform dedicated AI library compatibility and feasibility testing before implementing AI features.

---

## Installation and Running the Project

Verified installation, configuration, and execution instructions will be added here after frontend and backend initialization is complete and tested.

- **Recorded Host Development Environment (Unverified Against Project Dependencies):** Arch Linux (`fish` shell), Node.js `v26.13.0`, npm `12.2.2`, Python `3.13.9`, Git `2.56.0`.
- **Finalized Project Runtime Requirements:** Pending compatibility testing—do not assume the recorded host versions are finalized project runtime requirements, particularly for Python AI libraries.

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
