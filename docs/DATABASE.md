# T-Shirt Mockup and Customization Studio — Database Design

**Version:** 1.0  
**Project Type:** Internship Prototype  
**Baseline References:** `docs/SRS.md` (Version 1.0), `docs/ARCHITECTURE.md` (Version 1.0), `docs/API.md` (Version 1.0)

---

## 1. Database Overview

The **T-Shirt Mockup and Customization Studio** uses **PostgreSQL** as its relational database, **SQLAlchemy** as the ORM layer, and **Alembic** for versioned schema migrations (`NFR-M2`).

Persistence follows the storage separation defined in `docs/ARCHITECTURE.md` (`A5`):

- **PostgreSQL** stores structured relational metadata for garments, customization projects, uploaded and processed artwork records, independent per-surface placements, and submitted quotation requests (`NFR-R3`).
- **Backend-managed file storage** stores binary assets (original uploads, background-removed transparent PNGs, upscaled enhanced images, and exported designs if persisted under the finalized export strategy) accessed strictly through the backend **File Storage Service** (`NFR-S4`, `NFR-R1`).

This document defines the **five-table core schema baseline** (`garments`, `projects`, `artworks`, `surface_designs`, and `quote_requests`). Proposed persistence extensions (such as authorization/ownership tables, persistent background jobs, or export records) are evaluated separately in Section 8 and are not added to the core baseline.

> **Security Scope Notice (`NFR-S5`, `A7`):** This initial five-table schema may be used for **isolated, local single-user development only**. Full authentication and authorization metadata is a **mandatory implementation gate** before exposing the application to other users or networks.

---

## 2. Core Database Tables

### 2.1 `garments`

Catalog and physical calibration definitions for supported garments. Under `C1` and extended provisional multi-size support (`C2`), the idempotent catalog seed (`backend/app/db/seed.py`) seeds five immutable v1 provisional flat-garment calibration records for `Classic Crew-Neck T-Shirt` across sizes **`S`, `M`, `L`, `XL`, and `XXL`** (preserving existing Size `M` v1 untouched for backward compatibility; no DDL migration required because `UNIQUE (name, size, calibration_version)` already supports multi-size revisions).

- **Columns:** `id`, `name`, `size`, `calibration_version`, `model_url`, `surface_config` (`JSONB`).
- **Surface Configuration (`surface_config`):** Structured JSONB configuration storing `calibration_status` (`"provisional"` / `"uncalibrated"` / `"calibrated"`), `garment_reference` (flat garment chest width pit-to-pit—not circumference—body length, shoulder width, sleeve length, sleeve opening width, collar width/dip, and armhole drop in cm), `print_validation` DPI thresholds, and per-surface (`front`, `back`, `left_sleeve`, `right_sleeve`) printable-area dimensions (cm) and garment reference points (`collar` for front/back, `shoulder_seam` for sleeves, `FR06`, `A3`, `A6`). All seeded S–XXL values are clearly labeled as provisional software-prototyping estimates, unverified for commercial manufacturing.
- **Calibration Immutability & Revisioning:** Once a `garments` record is referenced by any saved project or by any submitted quotation snapshot (including quotations submitted from unsaved backend `draft` projects), its calibration (`surface_config` and `model_url`) is treated as **immutable** so existing placements, physical measurements, and DPI validations are never silently invalidated. **Archiving a previously saved project does not remove the immutability protection of its referenced garment calibration.** Any revised calibration must be inserted as a **new `garments` record** with an incremented `calibration_version`, enforced uniquely across `(name, size, calibration_version)`. When a user explicitly switches garment size on an active project and saves (`PUT /api/v1/projects/{project_id}` with `garment_id`), only `projects.garment_id` is updated to point to the chosen immutable `garments` record; historical `garments` rows and `quote_requests.design_snapshot` records remain untouched.

### 2.2 `projects`

Stores garment customization projects (`FR10`) and garment-level customization settings (`FR05`).

- **Columns:** `id`, `garment_id`, `name`, `garment_color`, `status`, `created_at`, `updated_at`.
- **Draft, Saved, and Archived Lifecycle (`status`):**
  - Approved values: `draft` (default), `saved`, and `archived`.
  - To support strict `NOT NULL` project scoping on `artworks.project_id`, the backend automatically creates a `draft` project row before or upon the user's first artwork upload.
  - Explicit project saving (`FR10`) transitions `status` from `draft` to `saved` (and records the user's chosen project `name`).
  - **Soft Archival (`archived`):** For the initial prototype, project deletion (`DELETE /api/v1/projects/{project_id}`) transitions `status` to `archived` rather than permanently deleting database rows or binary artwork files. Archived projects are excluded from normal listings (`saved` listed by default), return `404 Not Found` on authorized `GET /projects/{project_id}`, block editing, artwork uploads, AI processing, validation, export, and new quotations (`409 Conflict`, `PROJECT_ARCHIVED`), and preserve all original uploads, processed variants, surface configurations, referenced garment calibration immutability, and submitted quotations (including authorized quotation and quotation-asset retrieval).
  - **Detailed-Design Considerations:** Draft retrieval/resumption flows, abandoned draft retention policies, project restoration (unarchiving), and future controlled permanent purge of non-quoted archived projects remain deferred to detailed design.
- **Viewer Preferences:** Lighting mode (`Studio`/`Cinematic`) and turntable settings (`Off`/`Slow`/`Normal`/`Fast`) remain in frontend state initially and are not persisted in `projects` (evaluated as an optional extension in Section 8).

### 2.3 `artworks`

Unified metadata table for every uploaded original artwork and every AI-processed variant (`FR02`, `FR08`, `FR09`).

- **Columns:** `id`, `project_id`, `parent_artwork_id` (nullable self-referencing foreign key), `storage_key`, `width_px`, `height_px`, `has_transparency`, `processing_type`, `created_at`.
- **Proposed `processing_type` values:** `original`, `background_removed`, `enhanced`.
- **Conceptual Mapping to `ARCHITECTURE.md`:**
  - `activeVariantId` maps to `surface_designs.artwork_id` (the currently active `artworks` row placed on a surface).
  - `originalAssetId` maps to the **root original artwork ancestor** obtained by walking `parent_artwork_id` to the ancestor row where `processing_type = 'original'` and `parent_artwork_id IS NULL`.
- **Immutable Lineage & Original Preservation:** Original uploaded images (`processing_type = 'original'`, `parent_artwork_id IS NULL`) are preserved immutably (`C3`, `NFR-R1`). Every AI background removal or upscaling operation inserts a new `artworks` row backed by a separate stored file, with `parent_artwork_id` referencing the **immediate source artwork** (supporting chained operations such as `original` → `background_removed` → `enhanced` as well as `original` → `enhanced`). **Artwork lineage and core metadata (`project_id`, `parent_artwork_id`, `processing_type`, `storage_key`, `width_px`, `height_px`, `has_transparency`) are immutable after creation**, preventing cyclic relationships or accidental tampering with processing history.
- **Transparency Semantics (`has_transparency`):** `has_transparency` indicates whether the stored image actually contains **at least one non-opaque pixel (alpha < 255)**—not merely the presence of an alpha channel whose pixels are all fully opaque (`alpha = 255`). This ensures solid-background RGBA PNGs are accurately recognized as candidates for background removal (`FR02`, `FR08`) and that genuine transparency is verified and preserved during upscaling (`FR09`).

### 2.4 `surface_designs`

Stores independent artwork placement and transform configuration for each customized surface of a project (`FR03`, `FR04`, `FR06`).

- **Columns:** `id`, `project_id`, `artwork_id`, `surface`, `position_x`, `position_y`, `width_cm`, `height_cm`, `rotation`, `locked`.
- **Supported `surface` values:** `front`, `back`, `left_sleeve`, `right_sleeve`.
- **Coordinate, Anchor, Precision, and Rotation Conventions (Aligned with `ARCHITECTURE.md` §3.2, Subject to Model Calibration):**
  - `position_x`, `position_y`: Normalized 2D surface coordinates with proposed top-left origin `(0, 0)` and bottom-right `(1, 1)` of the calibrated printable area, anchored at the **geometric center** of the artwork bounding box. Coordinates reject `NaN` and infinite values but are **not** restricted to `[0, 1]` so out-of-bounds placement and validation (`FR07`) remain supported.
  - `width_cm`, `height_cm`: Physical print dimensions in centimetres (size M reference), persisted at exact 2-decimal-place precision (`0.01 cm` = `0.1 mm`).
  - `rotation`: Proposed **clockwise rotation in degrees**, normalized consistently to the half-open interval **`[0.0, 360.0)`** around the artwork center anchor (`0.0` = upright).
- **Single-Artwork-per-Surface Constraint (`A1`):** Initially enforces `UNIQUE (project_id, surface)` under provisional engineering assumption `A1`. Surfaces with no placed artwork have no row in `surface_designs`.

### 2.5 `quote_requests`

Stores submitted customer quotation requests (`FR13`) together with an immutable design snapshot.

- **Columns:** `id`, `project_id`, `customer_name`, `email`, `quantity`, `notes`, `design_snapshot` (`JSONB`), `status`, `created_at`.
- **Detailed-Design Status:** The customer fields (`customer_name`, `email`, `quantity`, `notes`) and quotation status values (proposed: `submitted`, `reviewed`, `quoted`, `closed`) are **proposed detailed-design choices** rather than rigid SRS mandates.
- **Project Requirement, Blank-Garment Eligibility & Snapshot Independence:** Submitting a quotation requires an **existing non-archived backend project** (enforced by application/API validation), while `quote_requests.project_id` remains nullable with `ON DELETE SET NULL` strictly as a future controlled-purge safeguard. Submitting a quotation **does not implicitly save or modify `projects` or `surface_designs`**. `design_snapshot` (`JSONB`) captures the submitted garment colour, per-surface placements (provisionally allowing blank-garment quotations where all four surfaces are explicitly `null` without inventing artwork DPI or printable-area warnings; pending stakeholder confirmation), artwork metadata, and **relevant garment calibration information** (`garment_id`, `name`, `size`, `calibration_version`, and relevant `surface_config`) independently of subsequent project edits or archival. `design_snapshot` is immutable after creation while allowing future authorized `status` transitions.

---

## 3. Column Specifications

### 3.1 `garments`

| Column | PostgreSQL Type | Key | Nullable | Default | Constraints | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | `NOT NULL` | `gen_random_uuid()` | Primary key | Unique garment calibration record identifier. |
| `name` | `VARCHAR(120)` | UK (`name`, `size`, `calibration_version`) | `NOT NULL` | — | `CHECK (length(trim(name)) > 0)` | Human-readable garment name (e.g., Classic T-Shirt). |
| `size` | `VARCHAR(16)` | UK (`name`, `size`, `calibration_version`) | `NOT NULL` | `'M'` | `CHECK (length(trim(size)) > 0)` | Physical reference size label (`'S'`, `'M'`, `'L'`, `'XL'`, `'XXL'`; defaults to `'M'`, `C2`). |
| `calibration_version` | `INTEGER` | UK (`name`, `size`, `calibration_version`) | `NOT NULL` | `1` | `CHECK (calibration_version >= 1)` | Monotonic revision identifier allowing immutable calibration history per `(name, size)`. |
| `model_url` | `TEXT` | — | `NOT NULL` | — | `CHECK (length(trim(model_url)) > 0)` | Reference/key to the 3D garment model asset (`A3`). |
| `surface_config` | `JSONB` | — | `NOT NULL` | — | `CHECK (jsonb_typeof(surface_config) = 'object')` | Per-surface printable dimensions (cm), UV/coordinate calibration, and garment reference points (`FR06`, `A6`). Validated structurally in application layer. |

### 3.2 `projects`

| Column | PostgreSQL Type | Key | Nullable | Default | Constraints | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | `NOT NULL` | `gen_random_uuid()` | Primary key | Unique customization project identifier. |
| `garment_id` | `UUID` | FK | `NOT NULL` | — | `REFERENCES garments(id) ON DELETE RESTRICT` | Links project to its immutable garment calibration record. |
| `name` | `VARCHAR(160)` | — | `NOT NULL` | `'Untitled Project'` | `CHECK (length(trim(name)) > 0)` | User-facing project title (`FR10`). |
| `garment_color` | `VARCHAR(7)` | — | `NOT NULL` | `'#FFFFFF'` | `CHECK (garment_color ~ '^#[0-9A-Fa-f]{6}$')` | Selected hex garment colour (`FR05`). |
| `status` | `VARCHAR(16)` | — | `NOT NULL` | `'draft'` | `CHECK (status IN ('draft', 'saved', 'archived'))` | Distinguishes automatically created working drafts, explicitly saved projects, and soft-archived projects (`FR10`). |
| `created_at` | `TIMESTAMPTZ` | — | `NOT NULL` | `NOW()` | — | Project creation timestamp (UTC-aware). |
| `updated_at` | `TIMESTAMPTZ` | — | `NOT NULL` | `NOW()` | `CHECK (updated_at >= created_at)` | Timestamp of last project update (maintained by application/ORM). |

### 3.3 `artworks`

| Column | PostgreSQL Type | Key | Nullable | Default | Constraints | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK, UK (`project_id`, `id`) | `NOT NULL` | `gen_random_uuid()` | Primary key; composite unique with `project_id` | Unique artwork or processed variant identifier. |
| `project_id` | `UUID` | FK, UK (`project_id`, `id`) | `NOT NULL` | — | `REFERENCES projects(id) ON DELETE RESTRICT` | Owning project (enforces strict project isolation; immutable after insert). |
| `parent_artwork_id` | `UUID` | FK | `NULL` | `NULL` | Composite FK `(project_id, parent_artwork_id) REFERENCES artworks(project_id, id) ON DELETE RESTRICT`; `CHECK (parent_artwork_id IS DISTINCT FROM id)` | Immediate source artwork for derived variants (`NULL` for `original`; immutable after insert). |
| `storage_key` | `TEXT` | UK | `NOT NULL` | — | `UNIQUE`; `CHECK (length(trim(storage_key)) > 0 AND storage_key NOT LIKE '/%' AND storage_key NOT LIKE '%..%' AND storage_key NOT LIKE '%\\%')` | Server-generated relative storage key within backend-managed storage (supplementary DB check; backend path containment remains mandatory). |
| `width_px` | `INTEGER` | — | `NOT NULL` | — | `CHECK (width_px > 0)` | Raster width in pixels (used for horizontal DPI calculation). |
| `height_px` | `INTEGER` | — | `NOT NULL` | — | `CHECK (height_px > 0)` | Raster height in pixels (used for vertical DPI calculation). |
| `has_transparency` | `BOOLEAN` | — | `NOT NULL` | — | — | `TRUE` only if the stored image contains at least one non-opaque pixel (`alpha < 255`), not merely an opaque alpha channel. |
| `processing_type` | `VARCHAR(32)` | — | `NOT NULL` | `'original'` | `CHECK (processing_type IN ('original', 'background_removed', 'enhanced'))`; lineage nullability check with `parent_artwork_id` | Classifies original upload vs. AI-processed variant (immutable after insert). |
| `created_at` | `TIMESTAMPTZ` | — | `NOT NULL` | `NOW()` | — | Timestamp when the upload or processed variant was recorded. |

### 3.4 `surface_designs`

| Column | PostgreSQL Type | Key | Nullable | Default | Constraints | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | `NOT NULL` | `gen_random_uuid()` | Primary key | Unique surface placement identifier. |
| `project_id` | `UUID` | FK, UK (`project_id`, `surface`) | `NOT NULL` | — | `REFERENCES projects(id) ON DELETE CASCADE`; composite FK `(project_id, artwork_id) REFERENCES artworks(project_id, id) ON DELETE RESTRICT` | Owning project; guarantees referenced artwork belongs to the same project. |
| `artwork_id` | `UUID` | FK | `NOT NULL` | — | Part of composite FK `(project_id, artwork_id) REFERENCES artworks(project_id, id) ON DELETE RESTRICT` | Active artwork or processed variant placed on this surface (maps to `activeVariantId`). |
| `surface` | `VARCHAR(16)` | UK (`project_id`, `surface`) | `NOT NULL` | — | `CHECK (surface IN ('front', 'back', 'left_sleeve', 'right_sleeve'))` | Garment surface identifier (`FR03`). |
| `position_x` | `DOUBLE PRECISION` | — | `NOT NULL` | `0.5` | `CHECK (position_x <> 'NaN'::double precision AND position_x > '-Infinity'::double precision AND position_x < 'Infinity'::double precision)` | Normalized horizontal center coordinate (top-left origin; rejects `NaN`/infinite values without clamping to `[0, 1]`). |
| `position_y` | `DOUBLE PRECISION` | — | `NOT NULL` | `0.5` | `CHECK (position_y <> 'NaN'::double precision AND position_y > '-Infinity'::double precision AND position_y < 'Infinity'::double precision)` | Normalized vertical center coordinate (top-left origin; rejects `NaN`/infinite values without clamping to `[0, 1]`). |
| `width_cm` | `NUMERIC(8, 2)` | — | `NOT NULL` | — | `CHECK (width_cm <> 'NaN'::numeric AND width_cm > 0 AND width_cm < 'Infinity'::numeric)` | Physical print width in centimetres (`FR06`; 2 decimal places). |
| `height_cm` | `NUMERIC(8, 2)` | — | `NOT NULL` | — | `CHECK (height_cm <> 'NaN'::numeric AND height_cm > 0 AND height_cm < 'Infinity'::numeric)` | Physical print height in centimetres (`FR06`; 2 decimal places). |
| `rotation` | `DOUBLE PRECISION` | — | `NOT NULL` | `0.0` | `CHECK (rotation <> 'NaN'::double precision AND rotation >= 0.0 AND rotation < 360.0)` | Clockwise rotation angle in degrees normalized to `[0.0, 360.0)` around the artwork center (`FR04`). |
| `locked` | `BOOLEAN` | — | `NOT NULL` | `FALSE` | — | Prevents unintended 2D/numeric transform modifications when `TRUE` (`FR04`). |

### 3.5 `quote_requests`

| Column | PostgreSQL Type | Key | Nullable | Default | Constraints | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK | `NOT NULL` | `gen_random_uuid()` | Primary key | Unique quotation request identifier. |
| `project_id` | `UUID` | FK | `NULL` | — | `REFERENCES projects(id) ON DELETE SET NULL` | Reference to originating project (required by application validation on submission; nullable as future controlled-purge safeguard). |
| `customer_name` | `VARCHAR(160)` | — | `NOT NULL` | — | `CHECK (length(trim(customer_name)) > 0)` | Customer contact name *(proposed detailed-design field)*. |
| `email` | `VARCHAR(254)` | — | `NOT NULL` | — | `CHECK (length(trim(email)) > 3 AND position('@' in email) > 1)` | Customer contact email *(proposed detailed-design field; full validation in FastAPI/Pydantic)*. |
| `quantity` | `INTEGER` | — | `NOT NULL` | — | `CHECK (quantity > 0)` | Requested garment print quantity *(proposed detailed-design field)*. |
| `notes` | `TEXT` | — | `NULL` | `NULL` | — | Optional customer requirements or instructions *(proposed detailed-design field)*. |
| `design_snapshot` | `JSONB` | — | `NOT NULL` | — | `CHECK (jsonb_typeof(design_snapshot) = 'object')` | Immutable snapshot of submitted garment, calibration, placements, and artwork metadata. Validated structurally in application layer. |
| `status` | `VARCHAR(32)` | — | `NOT NULL` | `'submitted'` | `CHECK (status IN ('submitted', 'reviewed', 'quoted', 'closed'))` | Quotation workflow status *(proposed detailed-design states)*. |
| `created_at` | `TIMESTAMPTZ` | — | `NOT NULL` | `NOW()` | — | Submission timestamp (UTC-aware). |

### 3.6 Important Data Type, Precision, and Normalization Decisions

- **`UUID` Primary Keys:** Chosen over sequential integers to prevent trivial sequential ID enumeration and simplify correlation across frontend, backend, and storage keys. *(UUIDs do not provide authorization; see Section 7.)*
- **`TIMESTAMPTZ` for Timestamps:** Stores UTC-aware timestamps to avoid timezone inconsistencies across environments.
- **`VARCHAR` + `CHECK` Instead of PostgreSQL `ENUM`:** Used for `projects.status`, `artworks.processing_type`, `surface_designs.surface`, and `quote_requests.status` so allowed values can evolve cleanly in Alembic migrations without PostgreSQL `ENUM` alteration limitations.
- **`INTEGER` for `garments.calibration_version`:** Monotonic positive integers (`1, 2, 3, ...`) sort deterministically without string-ordering edge cases and pair cleanly with `UNIQUE (name, size, calibration_version)`.
- **`NUMERIC(8, 2)` and Rounding Convention for Physical Dimensions (`width_cm`, `height_cm`) and DPI:** Stores exact base-10 centimetre values to **2 decimal places** (`0.01 cm` = `0.1 mm` granularity, representable positive range `0.01..999999.99`). To maintain strict frontend–backend consistency, both frontend (`PrintControls` / save serialization) and backend (Pydantic / `Decimal` / `Print Validation Service`) round physical dimensions to 2 decimal places using **round-half-up** (`ROUND_HALF_UP`) and validate bounds **after rounding** (rejecting values such as `0.004` that round to `0.00` or `999999.995` that round to `1000000.00`). Horizontal and vertical DPI are calculated from normalized physical dimensions and authoritative pixel dimensions; conservative `effective_dpi` uses the **minimum of the unrounded horizontal and vertical DPI values**, threshold comparisons use **unrounded `effective_dpi`**, API/UI-displayed DPI values round to 2 decimal places (`ROUND_HALF_UP`), and calibration-dependent outputs return `null` when calibration or thresholds are unavailable.
- **`DOUBLE PRECISION` for Normalized Coordinates and Rotation:** Matches IEEE 754 geometry used by the 2D canvas editor and Three.js / React Three Fiber without decimal quantization overhead. Because PostgreSQL allows `'NaN'`, `'Infinity'`, and `'-Infinity'` in both `DOUBLE PRECISION` and `NUMERIC`, explicit `CHECK` constraints reject non-finite values on all numeric placement and physical dimension columns.
- **Canonical Rotation Normalization (`[0.0, 360.0)`):** Both frontend and backend normalize clockwise angles via `((angle % 360) + 360) % 360` (coercing `-0.0` to `0.0`) before persistence and validation. UI controls may accept signed user input (e.g., `-45°`) and normalize it canonically to `315.0°`.
- **`JSONB` for `surface_config` and `design_snapshot`:** Binary JSON validates JSON syntax on write and accommodates evolving calibration schemas and self-contained quotation snapshots. **PostgreSQL `CHECK (jsonb_typeof(...) = 'object')` verifies only that the root value is a JSON object and does not replace application-level schema validation** (enforced via Pydantic schemas in FastAPI, `NFR-S1`).

---

## 4. Relationships and Integrity

### 4.1 Entity Relationships

1. **Garment to Project (`garments 1 : 0..N projects`):** One immutable garment calibration record can be referenced by many projects; each project references exactly one garment record. Calibration referenced by saved projects (even if later archived) or submitted quotation snapshots (including from unsaved drafts) remains immutable; revised garment calibrations are stored as new `garments` rows with a higher `calibration_version`.
2. **Project to Artwork (`projects 1 : 0..N artworks`):** Every original upload and AI-processed variant belongs strictly to one project (`artworks.project_id NOT NULL`), supported by automatic backend `draft` project creation before or upon initial artwork upload.
3. **Project to Surface Design (`projects 1 : 0..N surface_designs`):** A project configures up to four independent surfaces (`front`, `back`, `left_sleeve`, `right_sleeve`) under provisional assumption `A1`.
4. **Artwork to Surface Design (`artworks 1 : 0..N surface_designs`):** Each placed surface references one active `artworks` record (`surface_designs.artwork_id`). Multiple surfaces within the same project may reference the same artwork record without duplicating stored files.
5. **Project to Quotation (`projects 0..1 : 0..N quote_requests`):** Submitting a quotation requires an existing backend project, and a single project may have multiple quotation requests submitted over time.
6. **Self-Referencing Artwork Lineage (`artworks 0..1 : 0..N artworks`):** An `original` upload has `parent_artwork_id = NULL`. Derived variants reference their immediate source artwork via `parent_artwork_id`, forming an immutable, append-only lineage tree (e.g., `original` → `background_removed` → `enhanced`, or `original` → `enhanced`).

### 4.2 Enforcing Cross-Project and Lineage Integrity

Standard single-column foreign keys cannot prevent cross-project references at the database layer. Integrity is enforced directly in PostgreSQL combined with append-only lineage rules:

1. **Composite Unique Key on `artworks`:** `UNIQUE (project_id, id)` (`uq_artworks_project_id_id`).
2. **Prevent Cross-Project Surface Placements:** `surface_designs` defines:
   `FOREIGN KEY (project_id, artwork_id) REFERENCES artworks (project_id, id) ON DELETE RESTRICT`
   guaranteeing that a surface design cannot reference artwork belonging to another project.
3. **Prevent Cross-Project Artwork Lineage:** `artworks` defines a composite self-referencing foreign key:
   `FOREIGN KEY (project_id, parent_artwork_id) REFERENCES artworks (project_id, id) ON DELETE RESTRICT`
   Under PostgreSQL's default `MATCH SIMPLE` semantics, `parent_artwork_id = NULL` is permitted for `original` uploads, while any non-null `parent_artwork_id` must exist in `artworks` with the exact same `project_id`.
4. **Lineage Consistency & Immutability:**
   - `CHECK (parent_artwork_id IS DISTINCT FROM id)` blocks direct self-cycles.
   - `CHECK ((processing_type = 'original' AND parent_artwork_id IS NULL) OR (processing_type IN ('background_removed', 'enhanced') AND parent_artwork_id IS NOT NULL))` guarantees originals have no parent and derived variants always point to their immediate source.
   - **Immutability After Creation:** Once an `artworks` row is inserted, `project_id`, `parent_artwork_id`, `processing_type`, `storage_key`, `width_px`, `height_px`, and `has_transparency` are immutable (enforced by the backend service/ORM layer and optionally backed by a PostgreSQL `BEFORE UPDATE` guard trigger in detailed design), eliminating multi-hop cycles and protecting processing history.

### 4.3 Proposed Foreign Key Deletion Policies and Quotation Protection

Deletion policies prioritize preserving original uploads (`C3`, `NFR-R1`) and protecting submitted quotation records and their referenced assets (`FR13`, `NFR-R3`):

| Child Table & FK | Referenced Table | Proposed `ON DELETE` Policy | Rationale |
| :--- | :--- | :--- | :--- |
| `projects.garment_id` | `garments(id)` | `RESTRICT` | Prevents deleting any garment calibration record referenced by projects. |
| `artworks.project_id` | `projects(id)` | `RESTRICT` | Prevents cascading project deletion from destroying preserved original uploads or artwork rows referenced by quotations. |
| `artworks (project_id, parent_artwork_id)` | `artworks (project_id, id)` | `RESTRICT` | Prevents deleting an original or intermediate source artwork while derived variants depend on it. |
| `surface_designs.project_id` | `projects(id)` | `CASCADE` | Placement rows have no standalone lifecycle outside their project once artwork dependencies are explicitly cleared; safely blocked by `artworks.project_id RESTRICT` while artworks exist. |
| `surface_designs (project_id, artwork_id)` | `artworks (project_id, id)` | `RESTRICT` | Prevents deleting any artwork currently placed on a garment surface. |
| `quote_requests.project_id` | `projects(id)` | `SET NULL` | Retained as a future controlled-purge safeguard so submitted quotation records and their `design_snapshot` are never cascaded away. |

**Initial Prototype Soft Archival and Permanent-Deletion Guard:**
- For the initial prototype, `DELETE /api/v1/projects/{project_id}` performs **soft archival** (`projects.status = 'archived'`) rather than executing SQL `DELETE`, preserving all `projects`, `artworks`, `surface_designs`, and `quote_requests` rows and binary assets intact. The `ON DELETE` foreign key policies above act as database-level defense in depth for any future controlled-purge workflow.
- Although `quote_requests.project_id` uses `ON DELETE SET NULL` for future controlled-purge support, **for the initial prototype, permanent deletion of any project (and any artwork belonging to a project) referenced by a submitted quotation is blocked**, and `DELETE /api/v1/artworks/{artwork_id}` is reserved and disabled (`409 Conflict`, `ARTWORK_DELETION_DISABLED`) for all committed artworks (including derived variants).
- **Important JSONB Limitation:** References stored inside `quote_requests.design_snapshot` (`JSONB`) are **not** enforced by PostgreSQL foreign keys and do **not** automatically protect `artworks` rows or binary files on disk. Dedicated quotation asset pinning, copying, and long-term retention mechanisms remain open for future detailed design (Section 10.1).

---

## 5. Validation and Indexing

### 5.1 Constraints Summary

- **Primary Keys:** `id` on all five core tables.
- **Unique Constraints:**
  - `uq_garments_name_size_calibration_version` on `garments (name, size, calibration_version)` — supports immutable calibration revisions per garment and size.
  - `uq_artworks_project_id_id` on `artworks (project_id, id)` — backs composite cross-project foreign keys and project-scoped lookups.
  - `uq_artworks_storage_key` on `artworks (storage_key)` — guarantees unique relative storage keys per artwork row.
  - `uq_surface_designs_project_surface` on `surface_designs (project_id, surface)` — enforces provisional single-artwork-per-surface assumption `A1`.
- **Check Constraints:**
  - Positive calibration version: `garments.calibration_version >= 1`.
  - Valid project status: `projects.status IN ('draft', 'saved', 'archived')`; `projects.updated_at >= projects.created_at`.
  - Positive image pixel dimensions: `artworks.width_px > 0`, `artworks.height_px > 0`.
  - Positive finite physical print dimensions: `width_cm` and `height_cm` strictly `> 0`, `< 'Infinity'::numeric`, and `<> 'NaN'::numeric`.
  - Finite normalized coordinates without printable-area clamping: `position_x` and `position_y` explicitly reject `'NaN'`, `'Infinity'`, and `'-Infinity'` while allowing out-of-bounds values outside `[0, 1]` (`FR07`).
  - Normalized finite rotation: `rotation <> 'NaN'::double precision AND rotation >= 0.0 AND rotation < 360.0`.
  - Valid surfaces & processing types: `surface IN ('front', 'back', 'left_sleeve', 'right_sleeve')`; `processing_type IN ('original', 'background_removed', 'enhanced')`.
  - Lineage integrity: `parent_artwork_id IS DISTINCT FROM id` and strict pairing between `processing_type` and `parent_artwork_id` nullability.
  - Supplementary relative storage key guard: `storage_key` non-empty, no leading `/`, no `..`, no `\` *(supplementary only; does not replace backend path validation and root containment checks)*.
  - Quotation checks: `quantity > 0`; `status IN ('submitted', 'reviewed', 'quoted', 'closed')` *(proposed detailed-design values)*.
  - Top-level JSON object checks: `jsonb_typeof(surface_config) = 'object'` and `jsonb_typeof(design_snapshot) = 'object'` *(supplementary only; does not replace Pydantic schema validation)*.

### 5.2 Indexing Strategy (Aligned with Composite Foreign Keys, Zero Redundancy)

PostgreSQL automatically creates B-tree indexes for every `PRIMARY KEY` and `UNIQUE` constraint. Every foreign key—including both composite cross-project foreign keys—is backed by a non-redundant index:

| Table | Implicit Indexes (PK / Unique) | Proposed Additional Explicit Indexes | Alignment & Justification |
| :--- | :--- | :--- | :--- |
| `garments` | `PK (id)`, `UK (name, size, calibration_version)` | *(None)* | Covers primary lookups and selecting the latest `calibration_version` for a given `(name, size)`. |
| `projects` | `PK (id)` | `idx_projects_garment_id (garment_id)`<br>`idx_projects_status_updated_at (status, updated_at DESC)` | Covers FK checks on `garment_id`, listing `saved` projects by most recently updated while excluding `archived` projects (`FR10`), and querying abandoned `draft` projects by age. |
| `artworks` | `PK (id)`, `UK (project_id, id)`, `UK (storage_key)` | `idx_artworks_parent_project (parent_artwork_id, project_id) WHERE parent_artwork_id IS NOT NULL` | `UK (project_id, id)` covers `FK (project_id) -> projects(id)` and project-scoped queries (avoiding a redundant `artworks(project_id)` index). `UK (storage_key)` supports orphan reconciliation. The composite partial index `(parent_artwork_id, project_id)` aligns directly with composite self-FK `(project_id, parent_artwork_id) -> artworks(project_id, id)` for `ON DELETE RESTRICT` checks and child-lineage lookups without indexing `NULL` originals. |
| `surface_designs` | `PK (id)`, `UK (project_id, surface)` | `idx_surface_designs_artwork_project (artwork_id, project_id)` | `UK (project_id, surface)` covers `FK (project_id) -> projects(id)` and loading all surfaces of a project (avoiding a redundant `surface_designs(project_id)` index). The composite index `(artwork_id, project_id)` aligns directly with composite FK `(project_id, artwork_id) -> artworks(project_id, id)` for `ON DELETE RESTRICT` checks and active-artwork usage lookups. |
| `quote_requests` | `PK (id)` | `idx_quote_requests_project_id (project_id) WHERE project_id IS NOT NULL`<br>`idx_quote_requests_status_created_at (status, created_at DESC)` | Covers `FK (project_id) -> projects(id)` (including quotation-existence checks blocking project deletion and future `ON DELETE SET NULL`), plus status-filtered quotation queues ordered by newest first. |

### 5.3 Avoiding Persistence of Derived Values

Derived print validation metrics (`horizontal_dpi`, `vertical_dpi`, conservative `effective_dpi`, low-resolution warning flags, out-of-bounds artwork percentage, and collar/reference-point offsets in cm) are **not stored as columns** on `surface_designs`. They are computed dynamically from `artworks (width_px, height_px)`, `surface_designs`, and `garments.surface_config` so mutable surface records never hold stale validation figures.

---

## 6. File Storage and Asset Lifecycle

### 6.1 Storage Key Contract and Containment Safeguards

- `artworks.storage_key` stores only **server-generated relative storage keys** organized under backend-managed category prefixes (for example, `originals/<uuid>.png`, `background_removed/<uuid>.png`, or `enhanced/<uuid>.png`). Provisional local runtime storage and database/AI directories excluded in `.gitignore` (`/backend/storage/`, `/storage/`, `/backend/pgdata/`, `/backend/backups/`, `/backend/runtime/`, `/backend/ai_models/`, `/backend/.cache/`) remain provisional until finalized during backend setup.
- Clients never supply storage paths and never see absolute host filesystem paths (`NFR-S4`).
- Database `CHECK` constraints on `storage_key` are strictly **supplementary safeguards**. The backend **File Storage Service** must always enforce server-side key generation, path normalization/canonicalization, and strict storage-root containment checks (`resolved_path` must remain inside the configured storage root) before every read, write, or delete.

### 6.2 Original Preservation and Variant Lineage

- Uploading an image writes an immutable file under `originals/` and inserts an `artworks` row (`processing_type = 'original'`, `parent_artwork_id = NULL`, `C3`, `NFR-R1`).
- Background removal (`FR08`) reads the original asset, writes a new transparent PNG under `background_removed/`, and inserts a child `artworks` row referencing the original via `parent_artwork_id` (with `has_transparency` verified by inspecting pixel alpha values).
- Image upscaling (`FR09`) reads either an original upload or an accepted `background_removed` variant, preserves transparency when present, writes a new file under `enhanced/`, and inserts a child `artworks` row referencing its immediate source via `parent_artwork_id`.
- Accepting a variant updates frontend design state first while keeping physical print dimensions (`width_cm` and `height_cm`) unchanged unless resized by the user; **explicit project saving (`PUT /api/v1/projects/{project_id}`)** persists the updated `surface_designs.artwork_id`, leaving prior `artworks` rows and binary files intact.

### 6.3 Conservative Asset Retention (Undo/Redo and Quotation Protection)

For the initial prototype, **conservative asset retention is favoured over aggressive automatic cleanup**:

- **Committed Originals & Disabled Initial Artwork Deletion:** Committed `original` uploads (`processing_type = 'original'`) are preserved and must **never** be automatically deleted (`C3`, `NFR-R1`). In the initial prototype, `DELETE /api/v1/artworks/{artwork_id}` is reserved and disabled (`409 Conflict`, `ARTWORK_DELETION_DISABLED`) for **all** committed artworks (including derived variants); clearing a surface in the UI or rejecting an AI preview never invokes permanent artwork deletion.
- **Active Undo/Redo Sessions (`FR11`):** Derived variants (`background_removed`, `enhanced`) that are rejected, replaced, or undone may still be referenced by a user's active frontend `past`/`future` undo/redo stacks and remain preserved under conservative retention.
- **Soft Archival & Submitted Quotation Protection (`FR13`):** Project deletion (`DELETE /api/v1/projects/{project_id}`) soft-archives projects (`status = 'archived'`), preserving all original uploads, derived variants, surface configurations, and submitted quotations intact (including authorized quotation and quotation-asset retrieval). Permanent deletion of quoted projects and their referenced assets remains blocked initially. Because `quote_requests.design_snapshot` (`JSONB`) does not create database-level foreign keys to `artworks` or binary files, any future controlled-purge or cleanup routine must explicitly verify that an asset is not referenced by any quotation snapshot before removal.

### 6.4 Failure Recovery, In-Progress Isolation, and Uncertain Commit Handling

Because PostgreSQL transactions do not automatically roll back filesystem writes (`ARCHITECTURE.md` §6.3), the backend applies strict write-ordering and recovery rules:

1. **Isolating In-Progress Operations:** All new uploads and AI outputs write first to a dedicated temporary staging area (e.g., `tmp/<operation_id>.part`) separate from committed category prefixes (`originals/`, `background_removed/`, `enhanced/`), and promote atomically to their final `storage_key` only after binary validation succeeds.
2. **Failed File Write:** If writing or validating the staged file fails, delete only the staged temporary file and abort before opening/committing the PostgreSQL insert.
3. **Confirmed Database Rollback / Rejection:** If PostgreSQL returns a definite rollback or constraint error after promoting the new file to its final `storage_key`, perform best-effort compensating deletion of that newly written uncommitted file only (never touching previously committed assets) and log any cleanup error for operator review.
4. **Uncertain Database Commit Outcome:** If the outcome of `COMMIT` is **uncertain** (for example, due to a database connection drop, network partition, or statement timeout after `COMMIT` was sent), the backend must **not immediately delete the newly written file**. Deleting the file when the transaction actually committed would create a broken `artworks` row pointing to a missing binary. Instead:
   - Leave the promoted file intact and log the `storage_key`, `project_id`, and correlation ID for reconciliation.
   - Once database connectivity is restored (or during reconciliation), query PostgreSQL for `artworks.storage_key`: if committed, retain the file; if confirmed absent after the safety window, classify it as an orphaned uncommitted file.
5. **Distinguishing In-Progress Files from Genuine Orphans:** Any future orphan-reconciliation sweep must exclude the temporary staging area for active operations, apply a conservative **minimum file-age grace period** well beyond maximum upload/AI execution time, re-verify `storage_key` absence in PostgreSQL (and absence from quotation snapshots), and favour quarantine/logging before permanent deletion.

---

## 7. Security and Access Control

The database schema and persistence layer must support confirmed security requirement `NFR-S5` (protecting saved projects, artwork files, and customer quotation information against unauthorized access):

- **Mandatory Pre-Exposure Gate:** Full authentication and authorization enforcement is a **mandatory implementation gate** before exposing the application to other users or networks. The initial five-table schema without ownership tables is restricted strictly to **isolated, local single-user development only**.
- **UUIDs and Project-Scoped Foreign Keys Are Not Authorization:** While `UUID` primary keys deter trivial sequential enumeration and composite project-scoped foreign keys enforce relational integrity between projects, **neither UUIDs nor foreign keys constitute user authorization**. Every endpoint accessing `projects`, `artworks`, `surface_designs`, binary files, or `quote_requests` must perform server-side authorization checks once the authorization mechanism (`A7`) is defined in detailed design.
- **Protection of Customer Quotation Information:** `quote_requests` contains customer PII (`customer_name`, `email`, `notes`) alongside business/design specifications. Access to view or list `quote_requests` must be restricted to authorized roles/owners defined in detailed design and never exposed publicly.
- **Database Access Hygiene (`NFR-S2`, `NFR-S3`):** Database credentials are supplied exclusively via environment variables using least-privilege PostgreSQL accounts, and all database access uses parameterized SQLAlchemy queries.

---

## 8. Proposed Database Extensions

The following persistence extensions were evaluated against `docs/SRS.md` and `docs/ARCHITECTURE.md`. None are silently added to the five-table core baseline; each is classified with its justification, trade-offs, and recommended implementation phase.

| Proposed Extension | Classification | Justification | Trade-offs | Recommended Implementation Phase |
| :--- | :--- | :--- | :--- | :--- |
| **Project Ownership & Access Metadata** *(e.g., `users` + `projects.owner_id`, or role/access tables)* | **Mandatory Pre-Exposure Gate** | Required to enforce confirmed security requirement `NFR-S5` across projects, artwork files, and customer quotations before any multi-user or networked exposure. | Adds authentication/authorization schema complexity; intentionally kept unresolved until `A7` is finalized in detailed design. | **Mandatory gate before any multi-user or networked deployment** (after isolated local single-user development). |
| **Persistent Background Job Records** *(e.g., `processing_jobs` table)* | **Conditional / Target-Architecture Essential** | Required when `rembg` and Real-ESRGAN move beyond initial synchronous feasibility testing to asynchronous background workers needing durable status (`queued`, `processing`, `completed`, `failed`), polling, and crash recovery (`NFR-P2`, `NFR-R2`). | Unnecessary schema and worker overhead during initial synchronous AI compatibility testing (`C6`). | **AI Async Transition Phase** — add via Alembic migration after AI compatibility/hardware testing confirms the background job design. |
| **Export Records** *(e.g., `design_exports` table)* | **Conditional / Deferred Pending `FR12` Strategy** | Needed if generated design exports are stored on disk (`exported designs` category) for asynchronous downloads, re-downloads, access checks, and orphan tracking. | Unnecessary if exports are generated and streamed ephemerally on demand without server-side retention. | **Export Implementation Phase (`FR12`)** — add only if finalized export formats and 3D export strategy require persisted export artifacts. |
| **Viewer Preference Persistence** *(e.g., `lighting_mode`, `turntable_speed` on `projects`)* | **Optional / Deferred** | Would allow restoring Studio/Cinematic lighting and turntable speed per saved project (`FR05`). | Mixes transient viewing preferences with core print design data; not required by `SRS.md`, and easily added later as two small checked columns if desired. | **Optional / Post-Prototype Polish** — keep lighting and turntable preferences in frontend state initially. |
| **Validation Summary Persistence** *(stored DPI, low-res warnings, out-of-bounds %)* | **Not Recommended on Live Tables (Optional Inside Immutable `design_snapshot`)** | Computing print validation dynamically from source pixel dimensions, physical cm, and `garments.surface_config` avoids stale cached values on mutable `surface_designs`. Capturing computed validation metrics inside immutable `quote_requests.design_snapshot` JSONB at submission time can assist quotation reviewers without duplicating live state. | Persisting derived values on mutable tables introduces divergence risk whenever placements or calibration change. | **Do not add to `surface_designs`**; include point-in-time authoritative validation figures (with `null` where uncalibrated) inside `quote_requests.design_snapshot` JSONB during `FR13` implementation. |
| **Idempotency-Key Persistence** *(e.g., `idempotency_keys` table or cache store)* | **Deferred / Required Before Claiming Backend Idempotency** | Required to enforce server-side `Idempotency-Key` deduplication and conflict detection (`409 Conflict`) on `POST /projects` and `POST /projects/{id}/quotes` (`API.md` §10). | Adds storage and TTL cleanup complexity; exact persistence mechanism and retention period remain unresolved. | **Must be resolved before affected endpoint idempotency contracts are considered implemented and verified** (not added to the five-table core baseline). |
| **Optimistic Concurrency Metadata** *(e.g., project `version` column or `ETag` token)* | **Deferred (Multi-Client Future Evaluation)** | Prevents lost updates if multiple browser tabs or collaborators later edit the same project concurrently (`API.md` §3). | Unnecessary during initial single-user local development where saves are serialized per project on the frontend. | **Deferred** — evaluate before enabling concurrent multi-client project editing (not added to the five-table core baseline). |

---

## 9. Entity Relationship Diagram

```mermaid
erDiagram
    GARMENTS {
        uuid id PK
        varchar name UK
        varchar size UK
        integer calibration_version UK
        text model_url
        jsonb surface_config
    }

    PROJECTS {
        uuid id PK
        uuid garment_id FK
        varchar name
        varchar garment_color
        varchar status
        timestamptz created_at
        timestamptz updated_at
    }

    ARTWORKS {
        uuid id PK
        uuid project_id FK
        uuid parent_artwork_id FK
        text storage_key UK
        integer width_px
        integer height_px
        boolean has_transparency
        varchar processing_type
        timestamptz created_at
    }

    SURFACE_DESIGNS {
        uuid id PK
        uuid project_id FK
        uuid artwork_id FK
        varchar surface UK
        double_precision position_x
        double_precision position_y
        numeric width_cm
        numeric height_cm
        double_precision rotation
        boolean locked
    }

    QUOTE_REQUESTS {
        uuid id PK
        uuid project_id FK
        varchar customer_name
        varchar email
        integer quantity
        text notes
        jsonb design_snapshot
        varchar status
        timestamptz created_at
    }

    GARMENTS ||--o{ PROJECTS : "calibrates"
    PROJECTS ||--o{ ARTWORKS : "owns"
    ARTWORKS |o--o{ ARTWORKS : "immediate source of"
    PROJECTS ||--o{ SURFACE_DESIGNS : "configures"
    ARTWORKS ||--o{ SURFACE_DESIGNS : "active on"
    PROJECTS |o--o{ QUOTE_REQUESTS : "quoted by"
```

*(Schema-level constraints reflected in Sections 3–5: `GARMENTS` enforces `UNIQUE (name, size, calibration_version)`; `PROJECTS` enforces `status IN ('draft', 'saved', 'archived')`; `ARTWORKS` enforces `UNIQUE (project_id, id)` backing composite foreign keys from `SURFACE_DESIGNS (project_id, artwork_id)` and self-referencing `ARTWORKS (project_id, parent_artwork_id)`; `SURFACE_DESIGNS` enforces `UNIQUE (project_id, surface)` under provisional assumption `A1`.)*

---

## 10. Open Decisions, Assumptions, and Cross-Document Alignment

### 10.1 Unresolved Technical Decisions and Assumptions

| Topic | Classification | Details & Open Questions |
| :--- | :--- | :--- |
| **Authentication and Authorization (`NFR-S5`, `A7`)** | Unresolved mandatory gate | Exact user/session/token/role architecture and ownership schema required before multi-user or networked exposure. |
| **Draft Retention, Project Restoration & Permanent Purge** | Unresolved detailed-design decision | Draft retrieval/resumption flows, abandoned draft expiration, unarchiving (`archived` → `saved`), and future controlled permanent purge of non-quoted archived projects. |
| **Asset Retention, Undo Grace Windows & Orphan Recovery Policy** | Unresolved operational decision | Exact minimum file-age grace period for orphan reconciliation, manual vs. scheduled reconciliation workflow, and long-term retention policy for unplaced derived variants (while `DELETE /artworks/{id}` remains disabled initially). |
| **Exact Physical Calibration Data (`A3`, `A6`)** | Unresolved calibration decision | Exact JSONB schema and numeric calibration values inside `garments.surface_config` (size M printable-area dimensions per surface, UV bounds, collar and sleeve reference points, low-resolution DPI warning threshold, and transparent-pixel out-of-bounds rule). |
| **Quotation Snapshot Schema, Blank-Garment Quotes & Long-Term Asset Retention (`FR13`)** | Unresolved detailed-design / provisional business decision | Final `quote_requests.design_snapshot` JSONB schema, stakeholder confirmation of provisional blank-garment quotation eligibility (all four surfaces `null`), and dedicated quotation asset pinning, copying, or archival retention beyond the initial permanent-deletion block. |
| **Background Job Persistence (`NFR-P2`, `C6`)** | Unresolved architecture decision | Whether asynchronous AI processing will track jobs via a PostgreSQL `processing_jobs` table or an external job broker once `rembg` / Real-ESRGAN compatibility is verified. |
| **Export Persistence & 3D Export Strategy (`FR12`)** | Unresolved architecture decision | Exact export formats, 3D export generation strategy, async export artifact delivery, and whether exports are streamed ephemerally or persisted with a `design_exports` table. |
| **Idempotency Persistence & Multi-Client Concurrency** | Unresolved implementation / deferred decision | Storage backend and TTL for `Idempotency-Key` records (required before claiming backend idempotency) and future optimistic concurrency control for multi-client editing. |
| **Provisional Single-Artwork-per-Surface Scope (`A1`)** | Provisional engineering assumption | `UNIQUE (project_id, surface)` enforces one placement per surface initially; multi-artwork support per surface would relax this unique constraint and introduce layer ordering in a future Alembic migration. |
| **Quotation Fields and Statuses (`FR13`)** | Proposed detailed-design choice | `customer_name`, `email`, `quantity`, `notes`, and status values (`submitted`, `reviewed`, `quoted`, `closed`) remain provisional pending stakeholder confirmation. |

### 10.2 Documentation Alignment Status

During the Version 1.0 documentation consistency pass, this database specification was aligned with `docs/SRS.md`, `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/DEVELOPMENT_RULES.md`, and `.gitignore` (incorporating soft archival/`archived` project status, disabled initial artwork deletion, calibration immutability across archived projects and draft quotations, post-rounding physical dimension validation, provisional runtime storage path alignment, and deferred idempotency/concurrency evaluations without altering the five-table core schema).
