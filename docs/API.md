# T-Shirt Mockup and Customization Studio — REST API Specification

**Version:** 1.0  
**Project Type:** Internship Prototype  
**Baseline References:** `docs/SRS.md` (Version 1.0), `docs/ARCHITECTURE.md` (Version 1.0), `docs/DATABASE.md` (Version 1.0)

> **Illustrative Values Notice:** Numeric dimensions, DPI figures, and garment calibration values shown in request and response examples throughout this document are **illustrative placeholders only**. Exact size M physical measurements, garment reference offsets, low-resolution DPI warning thresholds, transparent-pixel out-of-bounds rules, and upload size limits remain unresolved pending calibration and technical testing (`A6`, `C6`).

---

## 1. API Overview

The backend exposes a versioned REST API implemented with **Python** and **FastAPI**, backed by **PostgreSQL / SQLAlchemy / Alembic** and backend-managed file storage.

### Core API Conventions

- **Base Path Prefix:** `/api/v1` (all 19 proposed endpoints in Section 2 are mounted under `/api/v1`).
- **Content Types:**
  - `application/json` for structured requests and responses.
  - `multipart/form-data` for artwork image uploads (`FR02`).
  - Controlled binary responses (`image/png`, `image/jpeg`, `image/webp`, or export MIME types) for authorized asset retrieval and downloads (`NFR-S4`, `NFR-S5`).
- **Identifiers:** Standard lowercase RFC 4122 **UUID** strings (`uuid`).
- **Timestamps:** UTC **ISO 8601** strings with timezone suffix (e.g., `"2026-12-08T17:30:00Z"`).
- **Field Naming Convention:** Consistent **`snake_case`** across all JSON request/response fields and query parameters, matching Python/Pydantic models and PostgreSQL column names in `docs/DATABASE.md`. *(Frontend TypeScript/Zustand adapters map camelCase store keys to API `snake_case` fields cleanly, including `activeVariantId` ↔ `artwork_id` and `originalAssetId` ↔ `original_artwork_id`.)*
- **Validation:** All path parameters, query parameters, headers, and JSON payloads are validated server-side with **Pydantic** before invoking backend services (`NFR-S1`).
- **Security Baseline (`NFR-S5`, `A7`):** Initial implementation targets an **isolated, local single-user development environment bound strictly to loopback interfaces** (`127.0.0.1` / `localhost`). Implementing server-side authentication and authorization is a **mandatory implementation gate** before exposing the API to other users or networks.

---

## 2. Endpoint Specifications

All paths below use the `/api/v1` base prefix.

### Shared Reusable Schema Primitives

- **`SurfaceName`**: `"front" | "back" | "left_sleeve" | "right_sleeve"`
- **`ProcessingType`**: `"original" | "background_removed" | "enhanced"`
- **`ProjectStatus`**: `"draft" | "saved" | "archived"`
- **`QuoteStatus`** *(provisional detailed-design values)*: `"submitted" | "reviewed" | "quoted" | "closed"`
- **`JobStatus`** *(target async architecture)*: `"queued" | "processing" | "completed" | "failed"`
- **`UploadContext`** *(for artwork uploads — no `source_artwork_id` exists yet)*:
  - `project_id` (`uuid`)
  - `surface` (`SurfaceName`)
  - `operation_id` (`string`, client-generated correlation token)
- **`AIOperationContext`** *(for AI processing — additionally binds the source artwork or variant)*:
  - `project_id` (`uuid`)
  - `surface` (`SurfaceName`)
  - `source_artwork_id` (`uuid`, originating artwork or accepted variant ID)
  - `operation_id` (`string`, client-generated correlation token)
  - *(Editor-initiated uploads and AI operations **require** originating context; standalone low-level feasibility tests may treat correlation fields as optional when testing endpoints outside the editor. Switching `activeSurface` alone never invalidates an otherwise valid operation; see Section 5.3.)*
- **`SurfacePlacementInput`**:
  - `artwork_id` (`uuid`, required)
  - `position_x` (`number`, finite float, required; unclamped normalized top-left center coordinate)
  - `position_y` (`number`, finite float, required; unclamped normalized top-left center coordinate)
  - `width_cm` (`number`, finite positive decimal, validated **after** `ROUND_HALF_UP` rounding to 2 decimal places: `0.01 <= rounded <= 999999.99`, required)
  - `height_cm` (`number`, finite positive decimal, validated **after** `ROUND_HALF_UP` rounding to 2 decimal places: `0.01 <= rounded <= 999999.99`, required)
  - `rotation` (`number`, finite float normalized clockwise to `[0.0, 360.0)`, required)
  - `locked` (`boolean`, required)
- **`SurfacesMap`**: Object requiring all four keys `front`, `back`, `left_sleeve`, `right_sleeve`, where each value is either a placement object or `null` when no artwork is placed on that surface.
- **`ArtworkMetadata`**: `id`, `project_id`, `parent_artwork_id` (`uuid | null`), `original_artwork_id` (`uuid`, resolved root original ancestor), `processing_type`, `width_px`, `height_px`, `has_transparency` (`boolean`, `true` iff at least one pixel has `alpha < 255`), `file_url` (`"/api/v1/artworks/{id}/file"`), `created_at`. *(Never includes `storage_key` or host filesystem paths.)*

> **Consistent Illustrative Assets Used Across Examples Below:**
> - `33333333-3333-4333-8333-333333333331`: `original` (`600 x 462` px, `has_transparency: false`, created `2026-12-08T17:32:00Z`)
> - `33333333-3333-4333-8333-333333333332`: `background_removed` child of `...3331` (`600 x 462` px, `has_transparency: true`, created `2026-12-08T17:33:10Z`)
> - `33333333-3333-4333-8333-333333333333`: `enhanced` (4x) child of `...3332` (`2400 x 1848` px, `has_transparency: true`, created `2026-12-08T17:34:18Z`)

---

### 2.1 Health

#### `GET /api/v1/health`

- **Purpose:** Verify backend service liveness and readiness of critical dependencies (PostgreSQL connectivity and backend storage root accessibility) without exposing internal configuration.
- **Related Requirements:** `NFR-R2`.
- **Path / Query Parameters:** None.
- **Request Schema:** None.
- **Response Schema (`200 OK`):** `{ "status": "ok", "database": "ok", "storage": "ok", "timestamp": "<iso8601>" }`.
- **Example Response (`200 OK`):**
  ```json
  {
    "status": "ok",
    "database": "ok",
    "storage": "ok",
    "timestamp": "2026-12-08T17:30:00Z"
  }
  ```
- **Status Codes:** `200 OK`, `503 Service Unavailable` (database or storage root unreachable).
- **Validation Rules:** None.
- **Access-Control Requirements:** Public health endpoint; must never expose credentials, database URLs, or host paths.
- **Side Effects:** None.

---

### 2.2 Garments

#### `GET /api/v1/garments`

- **Purpose:** List garment catalog records and their calibration metadata in canonical apparel size order (`S`, `M`, `L`, `XL`, `XXL`, then alphabetical). Returns all five seeded provisional flat-garment T-shirt calibrations (`S`–`XXL`, with `M` as the default initial reference, `C1`, `C2`).
- **Related Requirements:** `FR01`, `FR06`.
- **Query Parameters:**
  - `size` (`string`, optional): Filter by garment size (e.g., `M`).
  - `latest_only` (`boolean`, optional, default `true`): When `true`, returns only the highest `calibration_version` per `(name, size)`.
- **Request Schema:** None.
- **Response Schema (`200 OK`):** `{ "items": [ GarmentRecord ] }`, where each record contains `id`, `name`, `size`, `calibration_version`, `model_url`, `surface_config`.
- **Example Response (`200 OK`, Illustrative):**
  ```json
  {
    "items": [
      {
        "id": "11111111-1111-4111-8111-111111111111",
        "name": "Classic T-Shirt",
        "size": "M",
        "calibration_version": 1,
        "model_url": "/assets/models/tshirt-m-v1.glb",
        "surface_config": {
          "calibration_status": "uncalibrated",
          "surfaces": {
            "front": null,
            "back": null,
            "left_sleeve": null,
            "right_sleeve": null
          }
        }
      }
    ]
  }
  ```
- **Status Codes:** `200 OK`, `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** `latest_only` must be boolean; `size` if supplied must be non-blank (`<= 16` chars).
- **Access-Control Requirements:** Read-only catalog access.
- **Side Effects:** None.

#### `GET /api/v1/garments/{garment_id}`

- **Purpose:** Retrieve a specific immutable garment calibration record (including historical `calibration_version` rows referenced by saved projects—even if later archived—or by submitted quotation snapshots, including quotations submitted from unsaved backend `draft` projects).
- **Related Requirements:** `FR01`, `FR06`.
- **Path Parameters:** `garment_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema:** None.
- **Response Schema (`200 OK`):** Single `GarmentRecord` (`id`, `name`, `size`, `calibration_version`, `model_url`, `surface_config`).
- **Status Codes:** `200 OK`, `404 Not Found`, `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** `garment_id` must be a valid UUID.
- **Access-Control Requirements:** Read-only catalog access.
- **Side Effects:** None.

---

### 2.3 Projects

#### `POST /api/v1/projects`

- **Purpose:** Create a new backend project record initialized with `status = "draft"` (ensuring a backend project exists before or upon the first artwork upload, or when explicitly starting a new project).
- **Related Requirements:** `FR02`, `FR05`, `FR10`.
- **Path / Query Parameters:** None.
- **Optional Header:** `Idempotency-Key` (`string`, optional; see Section 10 for intended server-side deduplication semantics).
- **Request Schema (`application/json`, optional fields):**
  - `garment_id` (`uuid`, optional; defaults to the latest `calibration_version` of the initial size M T-shirt).
  - `name` (`string`, optional, default `"Untitled Project"`, trimmed length `1..160`).
  - `garment_color` (`string`, optional, default `"#FFFFFF"`, regex `^#[0-9A-Fa-f]{6}$`).
- **Response Schema (`201 Created`):** Full project object with `status: "draft"`, empty `surfaces` (`front: null`, `back: null`, `left_sleeve: null`, `right_sleeve: null`), `artworks: []`, `created_at`, `updated_at`.
- **Example Request & Response (`201 Created`, Illustrative):**
  ```json
  // Request
  {
    "garment_color": "#1E293B"
  }
  ```
  ```json
  // Response
  {
    "id": "22222222-2222-4222-8222-222222222222",
    "garment_id": "11111111-1111-4111-8111-111111111111",
    "calibration_version": 1,
    "name": "Untitled Project",
    "garment_color": "#1E293B",
    "status": "draft",
    "surfaces": {
      "front": null,
      "back": null,
      "left_sleeve": null,
      "right_sleeve": null
    },
    "artworks": [],
    "created_at": "2026-12-08T17:31:00Z",
    "updated_at": "2026-12-08T17:31:00Z"
  }
  ```
- **Status Codes:** `201 Created`, `400 Bad Request`, `401 Unauthorized`, `404 Not Found` (unknown `garment_id`), `409 Conflict` (`IDEMPOTENCY_KEY_CONFLICT` if key reused with different payload), `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** `garment_id` must exist in `garments`; `name` non-blank `<= 160` chars; `garment_color` valid `#RRGGBB`.
- **Access-Control Requirements:** Requires authorized caller once `NFR-S5` auth gate is implemented; associates project with caller ownership.
- **Side Effects:** Inserts a `projects` row with `status = 'draft'`.

#### `GET /api/v1/projects`

- **Purpose:** List customization projects. Returns `status = "saved"` projects by default ordered by `updated_at DESC`, excluding `archived` projects from normal listings.
- **Related Requirements:** `FR10`.
- **Query Parameters:**
  - `status` (`"saved" | "draft"`, optional, default `"saved"` — `archived` projects are excluded from normal listings; draft listing/resumption behaviour remains a detailed-design consideration).
  - `limit` (`integer`, optional, default `20`, range `1..100`).
  - `offset` (`integer`, optional, default `0`, `>= 0`).
- **Request Schema:** None.
- **Response Schema (`200 OK`):** `{ "items": [ ProjectSummary ], "total": <int>, "limit": <int>, "offset": <int> }`, where `ProjectSummary` includes `id`, `garment_id`, `name`, `garment_color`, `status`, `configured_surfaces` (`SurfaceName[]`), `created_at`, `updated_at`.
- **Status Codes:** `200 OK`, `401 Unauthorized`, `403 Forbidden`, `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** `status` must be valid allowed filter value; `limit` and `offset` within bounds.
- **Access-Control Requirements:** Must return only non-archived projects the caller is authorized to view (`NFR-S5`).
- **Side Effects:** None.

#### `GET /api/v1/projects/{project_id}`

- **Purpose:** Retrieve complete project state, including garment calibration reference, all four surface placements, and associated artwork metadata/lineage for restoring the 2D/3D studio or reconciling state after an uncertain save outcome.
- **Related Requirements:** `FR03`, `FR04`, `FR05`, `FR06`, `FR10`.
- **Path Parameters:** `project_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema:** None.
- **Response Schema (`200 OK`):** Full project object containing `id`, `garment_id`, `calibration_version`, `name`, `garment_color`, `status`, `surfaces` (`SurfacesMap` where each active placement includes `id`, `artwork_id`, `original_artwork_id`, `position_x`, `position_y`, `width_cm`, `height_cm`, `rotation`, `locked`), `artworks` (`ArtworkMetadata[]`), `created_at`, `updated_at`.
- **Example Response (`200 OK`, Illustrative):**
  ```json
  {
    "id": "22222222-2222-4222-8222-222222222222",
    "garment_id": "11111111-1111-4111-8111-111111111111",
    "calibration_version": 1,
    "name": "Summer Logo Tee",
    "garment_color": "#1E293B",
    "status": "saved",
    "surfaces": {
      "front": {
        "id": "44444444-4444-4444-8444-444444444444",
        "artwork_id": "33333333-3333-4333-8333-333333333332",
        "original_artwork_id": "33333333-3333-4333-8333-333333333331",
        "position_x": 0.5,
        "position_y": 0.35,
        "width_cm": 18.5,
        "height_cm": 14.25,
        "rotation": 0.0,
        "locked": false
      },
      "back": null,
      "left_sleeve": null,
      "right_sleeve": null
    },
    "artworks": [
      {
        "id": "33333333-3333-4333-8333-333333333331",
        "project_id": "22222222-2222-4222-8222-222222222222",
        "parent_artwork_id": null,
        "original_artwork_id": "33333333-3333-4333-8333-333333333331",
        "processing_type": "original",
        "width_px": 600,
        "height_px": 462,
        "has_transparency": false,
        "file_url": "/api/v1/artworks/33333333-3333-4333-8333-333333333331/file",
        "created_at": "2026-12-08T17:32:00Z"
      },
      {
        "id": "33333333-3333-4333-8333-333333333332",
        "project_id": "22222222-2222-4222-8222-222222222222",
        "parent_artwork_id": "33333333-3333-4333-8333-333333333331",
        "original_artwork_id": "33333333-3333-4333-8333-333333333331",
        "processing_type": "background_removed",
        "width_px": 600,
        "height_px": 462,
        "has_transparency": true,
        "file_url": "/api/v1/artworks/33333333-3333-4333-8333-333333333332/file",
        "created_at": "2026-12-08T17:33:10Z"
      }
    ],
    "created_at": "2026-12-08T17:31:00Z",
    "updated_at": "2026-12-08T17:35:00Z"
  }
  ```
- **Status Codes:** `200 OK`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found` (unknown project, or archived project unavailable for normal editing to an authorized caller; must never disclose archived-project existence to unauthorized callers), `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** `project_id` must be a valid UUID.
- **Access-Control Requirements:** Caller must be authorized to read this project (`NFR-S5`). Response uses `Cache-Control: private, no-store`.
- **Side Effects:** None.

#### `PUT /api/v1/projects/{project_id}`

- **Purpose:** Perform a full atomic save of a non-archived project's editable fields and all four garment surface configurations, transitioning a `draft` project to `saved`.
- **Related Requirements:** `FR03`, `FR04`, `FR05`, `FR06`, `FR10`.
- **Path Parameters:** `project_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema (`application/json`):**
  - `garment_id` (`uuid`, optional): When supplied, verifies the target `garments` calibration record exists (`404 Not Found` otherwise) and atomically updates `projects.garment_id` on save without mutating any immutable `garments` rows or historical quotation snapshots.
  - `name` (`string`, required, trimmed `1..160` chars).
  - `garment_color` (`string`, required, `#RRGGBB`).
  - `surfaces` (`SurfacesMap`, required; must explicitly include `front`, `back`, `left_sleeve`, and `right_sleeve`, each either `SurfacePlacementInput` or `null`).
  - *(Lighting mode and turntable settings remain frontend-only initially and are omitted from persistence payloads.)*
- **Response Schema (`200 OK`):** Full updated project object with `status: "saved"` and refreshed `updated_at`.
- **Example Request (`application/json`, Illustrative):**
  ```json
  {
    "name": "Summer Logo Tee",
    "garment_color": "#1E293B",
    "surfaces": {
      "front": {
        "artwork_id": "33333333-3333-4333-8333-333333333332",
        "position_x": 0.5,
        "position_y": 0.35,
        "width_cm": 18.5,
        "height_cm": 14.25,
        "rotation": 355.0,
        "locked": false
      },
      "back": null,
      "left_sleeve": null,
      "right_sleeve": null
    }
  }
  ```
- **Status Codes:** `200 OK`, `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict` (project is `archived`, or cross-project `artwork_id`), `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:**
  - Project must not have `status == "archived"` (`409 Conflict`, `PROJECT_ARCHIVED`).
  - All four surface keys must be present (see Section 3).
  - Every referenced `artwork_id` must belong to `project_id`.
  - `position_x`, `position_y` must be finite floats (unclamped to support out-of-bounds placement).
  - `width_cm`, `height_cm` must be finite and valid **after** `ROUND_HALF_UP` rounding to 2 decimal places (`0.01 <= rounded <= 999999.99`), rejecting values that round to `0.00` or exceed `NUMERIC(8, 2)`.
  - `rotation` must be finite and normalized to `[0.0, 360.0)`.
- **Access-Control Requirements:** Caller must be authorized to update this project (`NFR-S5`).
- **Side Effects:** Atomically updates `projects` (`garment_id` if provided, `name`, `garment_color`, `status = 'saved'`, `updated_at`), upserts active `surface_designs`, and deletes `surface_designs` rows set to `null` without deleting `artworks` rows or binary files and without mutating `garments` calibration rows or existing `quote_requests` snapshots. Idempotent with respect to the intended saved design state even though `updated_at` may advance.

#### `DELETE /api/v1/projects/{project_id}`

- **Purpose:** Soft-archive a project (`status = "archived"`) rather than permanently deleting database rows or binary artwork files.
- **Related Requirements:** `FR10`, `FR13`, `NFR-R1`, `NFR-R3`.
- **Path Parameters:** `project_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema:** None.
- **Response Schema:** Empty body (`204 No Content`).
- **Status Codes:** `204 No Content`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** `project_id` must be a valid UUID.
- **Access-Control Requirements:** Caller must be authorized to archive this project (`NFR-S5`).
- **Side Effects & Archival Rules:**
  - Transitions `projects.status` to `'archived'` and updates `updated_at` while **preserving all original uploads, processed variants, `surface_designs`, referenced garment calibration immutability, and `quote_requests` intact**.
  - Repeating `DELETE /api/v1/projects/{project_id}` by an authorized caller on an already-`archived` project is harmless and returns `204 No Content`.
  - Archived projects are excluded from normal `GET /api/v1/projects` listings. For authorized requests against an archived project, `GET /api/v1/projects/{project_id}` returns `404 Not Found`, while `PUT /projects/{id}`, `POST /projects/{id}/artworks`, AI processing endpoints, `POST /projects/{id}/validate`, `POST /projects/{id}/export`, and `POST /projects/{id}/quotes` return `409 Conflict` (`PROJECT_ARCHIVED`). Archival checks must never bypass authentication, authorization, or ownership checks, and must never disclose archived-project existence to unauthorized callers.
  - Authorized quotation retrieval (`GET /api/v1/quotes/{quote_id}`) and quotation-related artwork retrieval (`GET /api/v1/artworks/{artwork_id}` and `/file`) remain fully preserved.
  - Permanent project purge (always blocking quoted projects and their assets) and project restoration are deferred to future detailed design.

---

### 2.4 Artwork

#### `POST /api/v1/projects/{project_id}/artworks`

- **Purpose:** Upload an original artwork image (transparent PNG or ordinary image) scoped to an existing non-archived backend project (`draft` or `saved`).
- **Related Requirements:** `FR02`, `FR03`, `NFR-S1`, `NFR-R1`.
- **Path Parameters:** `project_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema (`multipart/form-data`):**
  - `file` (binary file part, required).
  - `surface` (`SurfaceName`, required for editor-initiated uploads; optional only during low-level standalone feasibility tests; echoed back in response and does **not** automatically mutate `surface_designs`).
  - `operation_id` (`string`, required for editor-initiated uploads; optional only during low-level standalone feasibility tests; echoed back for async staleness verification).
- **Response Schema (`201 Created`):** `ArtworkMetadata` plus `context` (`UploadContext`: `{ "project_id", "surface", "operation_id" }`).
- **Example Response (`201 Created`, Illustrative):**
  ```json
  {
    "id": "33333333-3333-4333-8333-333333333331",
    "project_id": "22222222-2222-4222-8222-222222222222",
    "parent_artwork_id": null,
    "original_artwork_id": "33333333-3333-4333-8333-333333333331",
    "processing_type": "original",
    "width_px": 600,
    "height_px": 462,
    "has_transparency": false,
    "file_url": "/api/v1/artworks/33333333-3333-4333-8333-333333333331/file",
    "created_at": "2026-12-08T17:32:00Z",
    "context": {
      "project_id": "22222222-2222-4222-8222-222222222222",
      "surface": "front",
      "operation_id": "op-upload-01"
    }
  }
  ```
- **Status Codes:** `201 Created`, `400 Bad Request` (corrupt/unreadable image or decompression-bomb violation), `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict` (`PROJECT_ARCHIVED`), `413 Content Too Large`, `415 Unsupported Media Type` (unsupported format or animated/multi-frame image), `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** Server verifies actual file content (magic bytes + Pillow decode, never trusting client MIME declarations), restricts to static `PNG`, `JPEG`, and static `WebP`, rejects animated/multi-frame images, enforces configurable raw size and decoded pixel / decompression-bomb limits, resolves EXIF-oriented effective `width_px`/`height_px`, and checks actual pixel alpha (`alpha < 255`) for `has_transparency`.
- **Access-Control Requirements:** Caller must be authorized to modify `project_id` (`NFR-S5`).
- **Side Effects:** Stages original file in temp directory → promotes atomically to server-generated relative `storage_key` under `originals/` → inserts immutable `artworks` row (`processing_type = 'original'`, `parent_artwork_id = NULL`), following `DATABASE.md` §6.4 uncertain-commit safety rules.

#### `GET /api/v1/artworks/{artwork_id}`

- **Purpose:** Retrieve metadata and immutable lineage references for an artwork or AI-processed variant.
- **Related Requirements:** `FR02`, `FR08`, `FR09`.
- **Path Parameters:** `artwork_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema:** None.
- **Response Schema (`200 OK`):** `ArtworkMetadata` (`storage_key` and host paths strictly omitted).
- **Status Codes:** `200 OK`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** `artwork_id` must be a valid UUID.
- **Access-Control Requirements:** Caller must be authorized to access the artwork's owning project or an associated quotation (`NFR-S5`); remains accessible for authorized quotation assets even when the originating project is `archived`. Response uses `Cache-Control: private, no-store`.
- **Side Effects:** None.

#### `GET /api/v1/artworks/{artwork_id}/file`

- **Purpose:** Stream the binary image file for `artwork_id` securely through the backend **File Storage Service**.
- **Related Requirements:** `FR02`, `FR08`, `FR09`, `NFR-S4`, `NFR-S5`.
- **Path Parameters:** `artwork_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema:** None.
- **Response Schema (`200 OK`):** Binary image stream with conservative security headers:
  - `Content-Type`: server-verified MIME type (`image/png`, `image/jpeg`, `image/webp`)
  - `X-Content-Type-Options: nosniff`
  - `Cache-Control: private, no-store` *(conservative initial caching policy for private user and quotation assets)*
- **Status Codes:** `200 OK`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** `artwork_id` must be a valid UUID; **File Storage Service** enforces path canonicalization and strict storage-root containment before reading.
- **Access-Control Requirements:** Caller must be authorized for the owning project or an authorized quotation referencing the asset (`NFR-S5`); remains accessible for quotation-related assets even if the project is `archived`.
- **Side Effects:** None.

#### `DELETE /api/v1/artworks/{artwork_id}` *(Reserved Endpoint — Disabled in Initial Prototype)*

- **Purpose:** Reserved contract for future retention-compliant artwork deletion. **In the initial prototype, permanent deletion of committed artwork records and files (including derived variants) is disabled** to enforce original preservation (`C3`, `NFR-R1`), quotation protection, and conservative undo/redo asset retention (`DATABASE.md` §6.3).
- **Related Requirements:** `NFR-R1`, `C3`, `FR11`, `FR13`.
- **Path Parameters:** `artwork_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema:** None.
- **Response Schema (Initial Prototype — `409 Conflict`):** Structured conflict error explaining the conservative retention restriction.
- **Example Response (Initial Prototype `409 Conflict`):**
  ```json
  {
    "error": {
      "code": "ARTWORK_DELETION_DISABLED",
      "message": "Permanent deletion of committed artwork records and files is disabled in the initial prototype to preserve original uploads, active undo/redo variants, and quotation-referenced assets."
    }
  }
  ```
- **Status Codes:** `409 Conflict` (initial prototype), `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `422 Unprocessable Content`; (`204 No Content` reserved for future policy-governed deletion).
- **Future Eligibility Guards (Retained for Later Phases):** Even if enabled in a future phase, deletion must still return `409 Conflict` if the artwork is an `original` upload (`C3`/`NFR-R1`), placed on any `surface_designs` row (`ON DELETE RESTRICT`), referenced as `parent_artwork_id` by derived variants (`ON DELETE RESTRICT`), referenced by or belonging to a project with submitted `quote_requests`, or within an active undo/redo retention grace window.
- **Access-Control Requirements:** Caller must be authorized to modify the owning project (`NFR-S5`).
- **Side Effects:** None in initial prototype. Clearing a surface in the UI or rejecting an AI preview must **never** call `DELETE /api/v1/artworks/{artwork_id}`.

---

### 2.5 AI Processing

Both AI endpoints follow a **phased execution contract** (`ARCHITECTURE.md` §7.1):
- **Initial Synchronous Feasibility Phase:** Executes backend inference (offloaded from the FastAPI async event loop) and returns `201 Created` directly with before/after preview references and originating context.
- **Target Asynchronous Job Architecture:** Enqueues a background job and returns `202 Accepted` with `job_id`, `status: "queued"`, `poll_url`, and originating context.

#### `POST /api/v1/artworks/{artwork_id}/remove-background`

- **Purpose:** Run AI-powered background removal (`rembg`, subject to compatibility testing) on an `original` artwork to produce a separate transparent PNG variant while preserving the original upload.
- **Related Requirements:** `FR08`, `NFR-P2`, `NFR-R1`.
- **Path Parameters:** `artwork_id` (`uuid`, required; must have `processing_type == "original"`).
- **Query Parameters:** None.
- **Request Schema (`application/json`):**
  - `project_id` (`uuid`, required for editor-initiated requests; optional only in low-level feasibility tests; if provided, must match `artwork.project_id`).
  - `surface` (`SurfaceName`, required for editor-initiated requests; optional only in low-level feasibility tests).
  - `operation_id` (`string`, required for editor-initiated requests; optional only in low-level feasibility tests).
- **Response Schema:**
  - **Initial Synchronous Mode (`201 Created`):** `{ "source_artwork": ArtworkMetadata, "result_artwork": ArtworkMetadata, "context": AIOperationContext }`.
  - **Target Async Mode (`202 Accepted`):** `{ "job_id": "<uuid>", "job_type": "remove_background", "status": "queued", "poll_url": "/api/v1/jobs/<uuid>", "context": AIOperationContext, "created_at": "<iso8601>" }`.
- **Example Response (Initial Synchronous Mode `201 Created`, Illustrative):**
  ```json
  {
    "source_artwork": {
      "id": "33333333-3333-4333-8333-333333333331",
      "project_id": "22222222-2222-4222-8222-222222222222",
      "parent_artwork_id": null,
      "original_artwork_id": "33333333-3333-4333-8333-333333333331",
      "processing_type": "original",
      "width_px": 600,
      "height_px": 462,
      "has_transparency": false,
      "file_url": "/api/v1/artworks/33333333-3333-4333-8333-333333333331/file",
      "created_at": "2026-12-08T17:32:00Z"
    },
    "result_artwork": {
      "id": "33333333-3333-4333-8333-333333333332",
      "project_id": "22222222-2222-4222-8222-222222222222",
      "parent_artwork_id": "33333333-3333-4333-8333-333333333331",
      "original_artwork_id": "33333333-3333-4333-8333-333333333331",
      "processing_type": "background_removed",
      "width_px": 600,
      "height_px": 462,
      "has_transparency": true,
      "file_url": "/api/v1/artworks/33333333-3333-4333-8333-333333333332/file",
      "created_at": "2026-12-08T17:33:10Z"
    },
    "context": {
      "project_id": "22222222-2222-4222-8222-222222222222",
      "surface": "front",
      "source_artwork_id": "33333333-3333-4333-8333-333333333331",
      "operation_id": "op-bg-01"
    }
  }
  ```
- **Status Codes:** `201 Created` (sync phase), `202 Accepted` (async target), `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict` (`PROJECT_ARCHIVED`, `CROSS_PROJECT_ARTWORK`, or `INVALID_SOURCE_PROCESSING_TYPE`), `422 Unprocessable Content`, `500 Internal Server Error`, `503 Service Unavailable`.
- **Validation Rules:** Source artwork must exist, belong to a non-archived project (matching `project_id` if provided), and have `processing_type == "original"`. Does **not** require `artwork_id` to already be saved in `surface_designs`. Enforces configurable output resource limits.
- **Access-Control Requirements:** Caller must be authorized to modify the owning project (`NFR-S5`).
- **Side Effects:** Writes transparent PNG under `background_removed/` (respecting EXIF orientation) and inserts an immutable child `artworks` row (`parent_artwork_id = artwork_id`, `processing_type = 'background_removed'`). Does **not** alter `surface_designs` or the original upload.

#### `POST /api/v1/artworks/{artwork_id}/upscale`

- **Purpose:** Run AI-powered image upscaling (`Real-ESRGAN`, subject to compatibility testing) on either an `original` artwork or an accepted `background_removed` variant (even if that accepted variant currently exists only in unsaved frontend state), preserving original uploads and alpha transparency when present.
- **Related Requirements:** `FR09`, `C5`, `NFR-P2`, `NFR-R1`.
- **Path Parameters:** `artwork_id` (`uuid`, required; must have `processing_type` in `{"original", "background_removed"}`).
- **Query Parameters:** None.
- **Request Schema (`application/json`):**
  - `project_id` (`uuid`, required for editor-initiated requests; optional only in low-level feasibility tests; must match `artwork.project_id` if provided).
  - `surface` (`SurfaceName`, required for editor-initiated requests; optional only in low-level feasibility tests).
  - `operation_id` (`string`, required for editor-initiated requests; optional only in low-level feasibility tests).
  - `physical_width_cm` (`number`, optional finite positive decimal validated after `ROUND_HALF_UP` to 2 decimals; must be paired with `physical_height_cm`).
  - `physical_height_cm` (`number`, optional finite positive decimal validated after `ROUND_HALF_UP` to 2 decimals; must be paired with `physical_width_cm`).
- **Response Schema:**
  - **Initial Synchronous Mode (`201 Created`):** `{ "source_artwork": ArtworkMetadata, "result_artwork": ArtworkMetadata, "dpi_comparison": { "before_horizontal_dpi", "before_vertical_dpi", "before_effective_dpi", "after_horizontal_dpi", "after_vertical_dpi", "after_effective_dpi" } | null, "quality_notice": "Upscaling increases pixel resolution and recalculated effective DPI, but does not guarantee recovery of original image detail or print quality.", "context": AIOperationContext }`.
  - **Target Async Mode (`202 Accepted`):** `{ "job_id": "<uuid>", "job_type": "upscale", "status": "queued", "poll_url": "/api/v1/jobs/<uuid>", "context": AIOperationContext, "created_at": "<iso8601>" }`.
- **Example Request & Response (Target Async Mode `202 Accepted`, Illustrative):**
  ```json
  // Request (upscaling accepted background_removed variant ...3332 at 18.50 x 14.25 cm)
  {
    "project_id": "22222222-2222-4222-8222-222222222222",
    "surface": "front",
    "operation_id": "op-upscale-01",
    "physical_width_cm": 18.5,
    "physical_height_cm": 14.25
  }
  ```
  ```json
  // Response (202 Accepted - Target Async Architecture)
  {
    "job_id": "55555555-5555-4555-8555-555555555555",
    "job_type": "upscale",
    "status": "queued",
    "poll_url": "/api/v1/jobs/55555555-5555-4555-8555-555555555555",
    "context": {
      "project_id": "22222222-2222-4222-8222-222222222222",
      "surface": "front",
      "source_artwork_id": "33333333-3333-4333-8333-333333333332",
      "operation_id": "op-upscale-01"
    },
    "created_at": "2026-12-08T17:34:00Z"
  }
  ```
- **Status Codes:** `201 Created` (sync phase), `202 Accepted` (async target), `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict` (`PROJECT_ARCHIVED`, `CROSS_PROJECT_ARTWORK`, or `INVALID_SOURCE_PROCESSING_TYPE` e.g. already `enhanced`), `422 Unprocessable Content`, `500 Internal Server Error`, `503 Service Unavailable`.
- **Validation Rules:** Source artwork must exist, belong to a non-archived project, and have `processing_type` of `"original"` or `"background_removed"`. **Must NOT require `artwork_id` to already be referenced by a persisted `surface_designs` row** (accepted variants may exist only in unsaved frontend state). Enforces configurable maximum input/output pixel and byte limits for AI outputs.
- **Access-Control Requirements:** Caller must be authorized to modify the owning project (`NFR-S5`).
- **Side Effects:** Writes upscaled output under `enhanced/` (preserving alpha transparency when `source_artwork.has_transparency == true` and respecting EXIF orientation) and inserts an immutable child `artworks` row (`parent_artwork_id = artwork_id`, `processing_type = 'enhanced'`). Does **not** alter `surface_designs` or the original upload.

---

### 2.6 Target Asynchronous Job Architecture

#### `GET /api/v1/jobs/{job_id}`

- **Purpose:** Poll the status and outcome of an asynchronous AI processing background job without blocking the frontend UI.
- **Related Requirements:** `FR08`, `FR09`, `NFR-P2`, `NFR-R2`.
- **Path Parameters:** `job_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema:** None.
- **Response Schema (`200 OK`):**
  - `job_id` (`uuid`)
  - `job_type` (`"remove_background" | "upscale"` — asynchronous `"export"` job result delivery remains an unresolved export-specific contract; see Section 7)
  - `status` (`"queued" | "processing" | "completed" | "failed"`)
  - `context` (`AIOperationContext`)
  - `source_artwork` (`ArtworkMetadata | null`)
  - `result_artwork` (`ArtworkMetadata | null`, populated when `status == "completed"` for AI jobs)
  - `dpi_comparison` (`{ "before_horizontal_dpi", "before_vertical_dpi", "before_effective_dpi", "after_horizontal_dpi", "after_vertical_dpi", "after_effective_dpi" } | null`, for upscale jobs when physical dimensions were supplied)
  - `quality_notice` (`string | null`, populated for upscale jobs)
  - `error` (`{ "code": "<string>", "message": "<string>" } | null`, populated when `status == "failed"`)
  - `created_at`, `updated_at`, `completed_at` (`iso8601 | null`)
- **Example Response (`200 OK` — Completed Upscale Job of `...3332` `600x462` → `...3333` `2400x1848` at `18.50 x 14.25 cm`, Illustrative):**
  ```json
  {
    "job_id": "55555555-5555-4555-8555-555555555555",
    "job_type": "upscale",
    "status": "completed",
    "context": {
      "project_id": "22222222-2222-4222-8222-222222222222",
      "surface": "front",
      "source_artwork_id": "33333333-3333-4333-8333-333333333332",
      "operation_id": "op-upscale-01"
    },
    "source_artwork": {
      "id": "33333333-3333-4333-8333-333333333332",
      "project_id": "22222222-2222-4222-8222-222222222222",
      "parent_artwork_id": "33333333-3333-4333-8333-333333333331",
      "original_artwork_id": "33333333-3333-4333-8333-333333333331",
      "processing_type": "background_removed",
      "width_px": 600,
      "height_px": 462,
      "has_transparency": true,
      "file_url": "/api/v1/artworks/33333333-3333-4333-8333-333333333332/file",
      "created_at": "2026-12-08T17:33:10Z"
    },
    "result_artwork": {
      "id": "33333333-3333-4333-8333-333333333333",
      "project_id": "22222222-2222-4222-8222-222222222222",
      "parent_artwork_id": "33333333-3333-4333-8333-333333333332",
      "original_artwork_id": "33333333-3333-4333-8333-333333333331",
      "processing_type": "enhanced",
      "width_px": 2400,
      "height_px": 1848,
      "has_transparency": true,
      "file_url": "/api/v1/artworks/33333333-3333-4333-8333-333333333333/file",
      "created_at": "2026-12-08T17:34:18Z"
    },
    "dpi_comparison": {
      "before_horizontal_dpi": 82.38,
      "before_vertical_dpi": 82.35,
      "before_effective_dpi": 82.35,
      "after_horizontal_dpi": 329.51,
      "after_vertical_dpi": 329.4,
      "after_effective_dpi": 329.4
    },
    "quality_notice": "Upscaling increases pixel resolution and recalculated effective DPI, but does not guarantee recovery of original image detail or print quality.",
    "error": null,
    "created_at": "2026-12-08T17:34:00Z",
    "updated_at": "2026-12-08T17:34:18Z",
    "completed_at": "2026-12-08T17:34:18Z"
  }
  ```
- **Status Codes:** `200 OK`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** `job_id` must be a valid UUID.
- **Access-Control Requirements:** Caller must be authorized to access the job's originating project (`NFR-S5`). Response uses `Cache-Control: private, no-store`.
- **Side Effects:** None (safe, idempotent polling). *(Note: Persistent job storage—`processing_jobs` table vs. external broker—is not finalized; `DATABASE.md` §8, §10.1.)*

---

### 2.7 Print Validation

#### `POST /api/v1/projects/{project_id}/validate`

- **Purpose:** Authoritatively evaluate physical placement dimensions, DPI indicators, low-resolution warnings, and out-of-bounds coverage using trusted backend artwork pixel metadata and the project's immutable garment calibration. Supports validating unsaved frontend placement changes without modifying persisted `surface_designs`.
- **Related Requirements:** `FR06`, `FR07`.
- **Path Parameters:** `project_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema (`application/json`, optional override):**
  - `garment_id` (`uuid`, optional): Validates placements against the specified catalog `garments` calibration record without mutating `projects.garment_id` (supports live unsaved garment size switching).
  - `surfaces` (`SurfacesMap`, optional): Validates supplied unsaved placements when provided; validates persisted `surface_designs` when omitted.
- **Response Schema (`200 OK`):**
  - `project_id`, `garment_id`, `calibration_version`
  - `calibration_available` (`boolean`): `true` when the garment's `surface_config` contains calibrated surface bounds and reference points; `false` when physical calibration is pending.
  - `surfaces`: object keyed by `front`, `back`, `left_sleeve`, `right_sleeve` (`SurfaceValidationResult | null`), each containing:
    - `artwork_id`, `width_px`, `height_px`, `width_cm`, `height_cm`, `rotation`
    - `horizontal_dpi`, `vertical_dpi`, `effective_dpi` (`min(horizontal_dpi, vertical_dpi)`, always computable from trusted pixels and cm, displayed rounded to 2 decimal places `ROUND_HALF_UP`)
    - `low_resolution_warning` (`boolean | null` — **`null`** when low-DPI warning threshold is unconfigured; never falsely reports `false`)
    - `out_of_bounds_percentage` (`number | null` — **`null`** when surface printable bounds are uncalibrated)
    - `reference_offsets_cm` (`object | null` — **`null`** when garment reference calibration is unavailable)
    - `warnings` (`string[]`, e.g., `"CALIBRATION_UNAVAILABLE"`, `"DPI_THRESHOLD_UNCONFIGURED"`, or calibrated print warnings)
- **Example Request & Response (`200 OK`, Illustrative — Uncalibrated Threshold/Bounds Representation):**
  ```json
  // Request (validating unsaved placement using enhanced variant ...3333)
  {
    "surfaces": {
      "front": {
        "artwork_id": "33333333-3333-4333-8333-333333333333",
        "position_x": 0.5,
        "position_y": 0.35,
        "width_cm": 18.5,
        "height_cm": 14.25,
        "rotation": 0.0,
        "locked": false
      },
      "back": null,
      "left_sleeve": null,
      "right_sleeve": null
    }
  }
  ```
  ```json
  // Response (exact DPI from 2400x1848 px at 18.50x14.25 cm; uncalibrated fields honestly null)
  {
    "project_id": "22222222-2222-4222-8222-222222222222",
    "garment_id": "11111111-1111-4111-8111-111111111111",
    "calibration_version": 1,
    "calibration_available": false,
    "surfaces": {
      "front": {
        "artwork_id": "33333333-3333-4333-8333-333333333333",
        "width_px": 2400,
        "height_px": 1848,
        "width_cm": 18.5,
        "height_cm": 14.25,
        "rotation": 0.0,
        "horizontal_dpi": 329.51,
        "vertical_dpi": 329.4,
        "effective_dpi": 329.4,
        "low_resolution_warning": null,
        "out_of_bounds_percentage": null,
        "reference_offsets_cm": null,
        "warnings": [
          "CALIBRATION_UNAVAILABLE",
          "DPI_THRESHOLD_UNCONFIGURED"
        ]
      },
      "back": null,
      "left_sleeve": null,
      "right_sleeve": null
    }
  }
  ```
- **Status Codes:** `200 OK`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict` (`PROJECT_ARCHIVED` for authorized requests against an archived project, or `CROSS_PROJECT_ARTWORK`), `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** Project must exist and not be `archived` (enforced after authorization checks); same finite coordinate, post-rounding `width_cm`/`height_cm` (`0.01..999999.99`), `[0.0, 360.0)` rotation, and same-project `artwork_id` rules as `PUT /projects/{project_id}`.
- **Access-Control Requirements:** Caller must be authorized to read `project_id` (`NFR-S5`).
- **Side Effects:** None (pure validation; never modifies `projects` or `surface_designs`).

---

### 2.8 Design Export

#### `POST /api/v1/projects/{project_id}/export`

- **Purpose:** Generate an exportable customized garment design output for the project, supporting current unsaved frontend placement changes without mutating persisted `surface_designs`.
- **Related Requirements:** `FR12`.
- **Path Parameters:** `project_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema (`application/json`, provisional pending `FR12` technical evaluation):**
  - `design` (optional override object: `{ "garment_id": "<uuid>" (optional), "garment_color": "#RRGGBB", "surfaces": SurfacesMap }`; if omitted, exports persisted project state; `garment_id` evaluates size-specific physical canvas dimensions and manifest notices without mutating `projects.garment_id`).
  - `export_options` (optional provisional object: `{ "format": "print_bundle_zip" | "mockup_sheet_png", "dpi": 150 | 300 }`):
    - **`print_bundle_zip`**: Renders transparent per-surface RGBA PNGs clipped strictly to the active garment size's calibrated manufacturing printable boundaries (`printable_width_cm × printable_height_cm` at `150` or `300` DPI), plus `manifest.json` and `mockup_summary.png`.
    - **`mockup_sheet_png`**: Renders a 4-panel garment-shaped visual mockup sheet displaying extended artwork coverage clipped to each garment surface—including unwrapped 360-degree exterior sleeve panels with underarm seam wrapping—alongside the recommended manufacturing printable boundary guide, explicitly labeled as a visual preview distinct from clipped production ZIP print files (full-surface or full-wrap visual coverage does not guarantee manufacturing feasibility across all print processes).
- **Response Schema (Provisional):**
  - **Option A — Synchronous Binary Download (`200 OK`):** Direct binary stream (`Content-Disposition: attachment; filename="..."`, server-determined `Content-Type`, `Cache-Control: private, no-store`), requiring no server-side export table.
  - **Option B — Provisional Asynchronous Export (`202 Accepted`):** Returns `job_id`, `job_type: "export"`, `status: "queued"`, and `poll_url`. *(How a completed asynchronous export job provides its downloadable artifact—such as a dedicated download link or export record—is an **unresolved export-specific contract** pending technical evaluation; see Section 7 and Section 12.2.)*
- **Example Request (`application/json`, Illustrative):**
  ```json
  {
    "design": {
      "garment_color": "#1E293B",
      "surfaces": {
        "front": {
          "artwork_id": "33333333-3333-4333-8333-333333333333",
          "position_x": 0.5,
          "position_y": 0.35,
          "width_cm": 18.5,
          "height_cm": 14.25,
          "rotation": 0.0,
          "locked": false
        },
        "back": null,
        "left_sleeve": null,
        "right_sleeve": null
      }
    }
  }
  ```
- **Status Codes:** `200 OK` (sync binary), `202 Accepted` (provisional async export), `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict` (`PROJECT_ARCHIVED` for authorized requests against an archived project, or `CROSS_PROJECT_ARTWORK`), `422 Unprocessable Content`, `500 Internal Server Error`, `503 Service Unavailable`.
- **Validation Rules:** Project must exist and not be `archived` (enforced after authorization checks); every referenced `artwork_id` must belong to `project_id`; placement/colour rules match `PUT /projects/{project_id}`.
- **Access-Control Requirements:** Caller must be authorized to read `project_id` (`NFR-S5`).
- **Side Effects:** Never modifies `projects` or `surface_designs`. Server-side export file/metadata persistence remains unresolved pending technical evaluation.

---

### 2.9 Quotation

#### `POST /api/v1/projects/{project_id}/quotes`

- **Purpose:** Submit a customer quotation request referencing an existing non-archived backend project and capturing an authoritative, immutable `design_snapshot` (`JSONB`) generated on the backend from the submitted current design state (including unsaved changes) **without implicitly saving or modifying `projects` or `surface_designs`**.
- **Related Requirements:** `FR13`, `FR06`, `FR07`, `NFR-S1`, `NFR-S5`, `NFR-R3`.
- **Path Parameters:** `project_id` (`uuid`, required; existing non-archived backend project required).
- **Query Parameters:** None.
- **Optional Header:** `Idempotency-Key` (`string`, optional; see Section 10 for server-side deduplication semantics).
- **Request Schema (`application/json`):**
  - `customer_name` (`string`, required, trimmed `1..160` chars) *(provisional detailed-design field)*.
  - `email` (`string`, required, valid email format, `<= 254` chars) *(provisional detailed-design field)*.
  - `quantity` (`integer`, required, `> 0`) *(provisional detailed-design field)*.
  - `notes` (`string | null`, optional) *(provisional detailed-design field)*.
  - `design` (required object `{ "garment_id": "<uuid>" (optional), "garment_color": "#RRGGBB", "surfaces": SurfacesMap }`): Current frontend design state so unsaved changes (including an unsaved garment size switch via optional `garment_id`) are explicitly captured in the immutable `design_snapshot` without mutating `projects.garment_id` or `surface_designs`. Provisionally allows blank-garment quotations where all four surfaces in `surfaces` are `null` (pending stakeholder confirmation); empty surfaces are explicitly represented as `null` in `design_snapshot` without inventing artwork DPI or printable-area warnings. *(Client-supplied validation fields are never trusted.)*
- **Response Schema (`201 Created`):** Quotation record (`id`, `project_id`, `customer_name`, `email`, `quantity`, `notes`, `status: "submitted"`, `design_snapshot`, `created_at`).
- **Example Request & Response (`201 Created`, Illustrative):**
  ```json
  // Request (submitting unsaved state referencing enhanced artwork ...3333)
  {
    "customer_name": "Alex Rivera",
    "email": "alex@example.com",
    "quantity": 50,
    "notes": "Prefer soft-hand water-based ink if suitable.",
    "design": {
      "garment_color": "#1E293B",
      "surfaces": {
        "front": {
          "artwork_id": "33333333-3333-4333-8333-333333333333",
          "position_x": 0.5,
          "position_y": 0.35,
          "width_cm": 18.5,
          "height_cm": 14.25,
          "rotation": 0.0,
          "locked": false
        },
        "back": null,
        "left_sleeve": null,
        "right_sleeve": null
      }
    }
  }
  ```
  ```json
  // Response (201 Created, Illustrative)
  {
    "id": "66666666-6666-4666-8666-666666666666",
    "project_id": "22222222-2222-4222-8222-222222222222",
    "customer_name": "Alex Rivera",
    "email": "alex@example.com",
    "quantity": 50,
    "notes": "Prefer soft-hand water-based ink if suitable.",
    "status": "submitted",
    "design_snapshot": {
      "garment": {
        "garment_id": "11111111-1111-4111-8111-111111111111",
        "name": "Classic T-Shirt",
        "size": "M",
        "calibration_version": 1,
        "surface_config": {
          "calibration_status": "uncalibrated",
          "surfaces": {
            "front": null,
            "back": null,
            "left_sleeve": null,
            "right_sleeve": null
          }
        }
      },
      "garment_color": "#1E293B",
      "surfaces": {
        "front": {
          "artwork_id": "33333333-3333-4333-8333-333333333333",
          "original_artwork_id": "33333333-3333-4333-8333-333333333331",
          "processing_type": "enhanced",
          "width_px": 2400,
          "height_px": 1848,
          "has_transparency": true,
          "position_x": 0.5,
          "position_y": 0.35,
          "width_cm": 18.5,
          "height_cm": 14.25,
          "rotation": 0.0,
          "locked": false,
          "validation": {
            "calibration_available": false,
            "horizontal_dpi": 329.51,
            "vertical_dpi": 329.4,
            "effective_dpi": 329.4,
            "low_resolution_warning": null,
            "out_of_bounds_percentage": null,
            "reference_offsets_cm": null
          }
        },
        "back": null,
        "left_sleeve": null,
        "right_sleeve": null
      }
    },
    "created_at": "2026-12-08T17:40:00Z"
  }
  ```
- **Status Codes:** `201 Created`, `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict` (`PROJECT_ARCHIVED`, `CROSS_PROJECT_ARTWORK`, or `IDEMPOTENCY_KEY_CONFLICT`), `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** Project must exist and not be `archived`; valid email, non-blank `customer_name`, `quantity > 0`, valid `garment_color`, explicit 4-surface `design.surfaces`, every `artwork_id` belonging to `project_id`, and all numeric placement/dimension rules per Section 6.
- **Access-Control Requirements:** Caller must be authorized for `project_id` (`NFR-S5`).
- **Side Effects:** Inserts an immutable `quote_requests` row (`status = 'submitted'`, backend-generated `design_snapshot`). Does **not** modify `projects` or `surface_designs`. Preserves the referenced garment calibration immutably (including for quotations submitted from unsaved backend `draft` projects) and protects all referenced assets and the originating project from permanent deletion.

#### `GET /api/v1/quotes/{quote_id}`

- **Purpose:** Retrieve a submitted quotation request and its immutable `design_snapshot` (remaining accessible even if the originating project is later archived).
- **Related Requirements:** `FR13`, `NFR-S5`.
- **Path Parameters:** `quote_id` (`uuid`, required).
- **Query Parameters:** None.
- **Request Schema:** None.
- **Response Schema (`200 OK`):** Quotation object (same shape as `POST /api/v1/projects/{project_id}/quotes` response; never exposes `storage_key` or host paths).
- **Status Codes:** `200 OK`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `422 Unprocessable Content`, `500 Internal Server Error`.
- **Validation Rules:** `quote_id` must be a valid UUID.
- **Access-Control Requirements:** Strictly restricted to the submitting owner or authorized quotation review role once `NFR-S5` auth gate is implemented; customer PII (`customer_name`, `email`, `notes`) must never be publicly readable. Response uses `Cache-Control: private, no-store`.
- **Side Effects:** None. *(Administrative quotation listing `GET /api/v1/quotes` and authorized status transition endpoints remain deferred until authorization roles are defined.)*

---

## 3. Project Lifecycle

Aligned with approved `docs/DATABASE.md` decisions and the soft-archival policy:

1. **Automatic Draft Creation (`POST /api/v1/projects`):** Because `artworks.project_id` is `NOT NULL`, the frontend automatically ensures a backend `projects` row (`status = "draft"`) exists before the first artwork upload (or before explicit save/validation/export/quotation).
2. **Preventing Duplicate Drafts:** The frontend coalesces concurrent initialization triggers through a single in-flight promise, paired with backend `Idempotency-Key` support (Section 10) to prevent duplicate draft projects across concurrent requests or retries.
3. **Explicit Save Transition (`PUT /api/v1/projects/{project_id}`):** Explicit saving transitions `projects.status` from `"draft"` to `"saved"`, persisting `name`, `garment_color`, and all four surfaces atomically.
4. **Full Four-Surface Save Semantics:** `PUT /api/v1/projects/{project_id}` requires an explicit `surfaces` object containing all four keys (`front`, `back`, `left_sleeve`, `right_sleeve`). A placement object upserts that surface's `surface_designs` row; `null` deletes that `surface_designs` row without deleting `artworks` rows or binary files. Omitting any surface key fails with `422 Unprocessable Content`, preventing accidental erasure of untouched surfaces.
5. **Save Failure Outcomes & Concurrency Safety:**
   - **Confirmed transaction rollback** (`409` / `422` / `500` returned by backend): Saved DB state is unchanged; frontend preserves unsaved Zustand state and displays the error (`NFR-R2`).
   - **Successful transaction commit** (`200 OK` received): DB reflects the submitted state.
   - **Uncertain commit outcome** (lost HTTP response, timeout, or network failure): PostgreSQL **may have committed or rolled back**—a network error does **not** guarantee rollback. The frontend preserves local unsaved state, flags save state as uncertain, and reconciles server state via `GET /api/v1/projects/{project_id}` before retrying.
   - **Stale Save Protection & Serialization:** Save requests are serialized per project on the frontend (at most one in-flight `PUT` per project). Each save tags the frontend's monotonic `localRevision`; if the user makes newer edits while a save is in flight, the returning `200 OK` from the older save **must not overwrite newer frontend edits or mark newer changes as saved**.
   - **Future Optimistic Concurrency Control:** Multi-client editing concurrency (e.g., `ETag` / `If-Match` or version tokens) is noted for future evaluation without adding database columns to the core schema.
   - **PUT Idempotency:** `PUT /api/v1/projects/{project_id}` is idempotent with respect to the intended saved design state (`name`, `garment_color`, `status = "saved"`, and `surfaces`), even though operational timestamps (`updated_at`) may advance.
6. **Soft Archival (`DELETE /api/v1/projects/{project_id}`):** Transitions `status` to `"archived"`, returns `204 No Content` (harmless if repeated), excludes the project from normal listings, returns `404 Not Found` on authorized `GET /projects/{id}`, blocks `PUT /projects/{id}`, uploads, AI processing, `POST /validate`, `POST /export`, and `POST /quotes` with `409 Conflict` (`PROJECT_ARCHIVED`) for authorized callers (without disclosing archived-project existence to unauthorized callers), and preserves all original uploads, variants, placements, referenced garment calibration immutability, and authorized quotation/asset access. Restoration and permanent purge workflows are deferred.
7. **Project Listing & Frontend-Only Viewer Preferences:** `GET /api/v1/projects` returns `"saved"` projects by default (`archived` excluded); draft resumption and abandoned draft retention remain detailed-design considerations. Lighting and turntable preferences stay in frontend state initially.

---

## 4. Artwork Upload and Retrieval

- **Multipart Upload (`POST /api/v1/projects/{project_id}/artworks`):** Streams raw binary uploads via `multipart/form-data`.
- **Proposed Supported Input Formats:** Static **`PNG`** (including transparent PNG), **`JPEG`**, and static **`WebP`**.
- **Server-Side Content Verification & Image Safety (`NFR-S1`):**
  - Never trust client-declared `Content-Type` headers or filename extensions; verify magic bytes and decode fully with Pillow server-side.
  - **Decompression-Bomb & Decoded Pixel Protection:** Enforce configurable maximum raw upload bytes (`413 Content Too Large`) **and** configurable maximum decoded width, height, and total pixel count (e.g., Pillow `MAX_IMAGE_PIXELS` + pre-decode header checks) before full decompression *(exact limits are configurable environment parameters pending hardware testing, not invented constants)*.
  - **Reject Animated / Multi-Frame Images:** Detect multi-frame/animated PNG (APNG), animated WebP, or GIF containers (`is_animated` / `n_frames > 1`) and reject with `415 Unsupported Media Type`.
  - **Safe EXIF Orientation Handling:** Inspect EXIF orientation tags (`ImageOps.exif_transpose` logic) when recording effective `width_px` and `height_px` and when feeding inputs to AI pipelines, while preserving the exact original uploaded file bytes under `originals/` so stored metadata, browser rendering, 3D textures, and AI outputs agree on image orientation.
  - **AI Output Resource Limits:** Enforce configurable maximum output pixel dimensions and output byte limits on `rembg` and Real-ESRGAN results.
- **Transparency & Original Preservation:** `has_transparency` is `true` only when at least one pixel has `alpha < 255`. Original uploads are stored immutably under server-generated relative `storage_key` paths in `originals/` (`C3`, `NFR-R1`).
- **Unified `artworks` Lineage Mapping:** `activeVariantId` maps to `surface_designs.artwork_id`; `originalAssetId` maps to `original_artwork_id` (resolved root `original` ancestor).
- **Controlled Retrieval & Conservative Caching (`NFR-S4`, `NFR-S5`):** Never expose `storage_key` or absolute host paths. Serve images solely via `GET /api/v1/artworks/{artwork_id}/file` with path canonicalization, storage-root containment, `X-Content-Type-Options: nosniff`, and conservative `Cache-Control: private, no-store` initially.

---

## 5. AI Processing Contracts

### 5.1 Background Removal (`FR08`) vs. Image Upscaling (`FR09`)

| Aspect | Background Removal (`POST /artworks/{id}/remove-background`) | Image Upscaling (`POST /artworks/{id}/upscale`) |
| :--- | :--- | :--- |
| **Proposed Library** | `rembg` *(subject to compatibility testing, `C6`)* | Real-ESRGAN + Pillow/OpenCV alpha handling *(subject to compatibility testing, `C6`)* |
| **Allowed Source `processing_type`** | `"original"` only (rejects `"background_removed"` / `"enhanced"` with `409 Conflict`). | `"original"` **or** `"background_removed"` (rejects `"enhanced"` with `409 Conflict`). |
| **Unsaved Accepted Variant Support** | Source artwork need not be saved in `surface_designs` yet. | Accepts an accepted `"background_removed"` variant even when it exists **only in unsaved frontend state** (never requires a persisted `surface_designs` row). |
| **Output & Transparency** | Transparent PNG (`has_transparency` verified by pixel alpha inspection). | Preserves transparency (`has_transparency = true`) when upscaling transparent PNG artwork. |
| **Lineage & Immutability** | New immutable `artworks` row (`parent_artwork_id = source_id`, `processing_type = "background_removed"`), separate file under `background_removed/`. | New immutable `artworks` row (`parent_artwork_id = source_id`, `processing_type = "enhanced"`), separate file under `enhanced/`. |
| **User Review UX** | Side-by-side preview (`source_artwork` vs. `result_artwork`) with **Accept / Reject**. | Before/after comparison, updated pixel dimensions, recalculated conservative effective DPI at unchanged physical cm, explicit resolution vs. detail-recovery notice (`C5`), and **Accept / Reject**. |

### 5.2 Phased Execution: Initial Synchronous vs. Target Asynchronous Jobs

1. **Initial Synchronous Feasibility Phase:** During early `rembg` / Real-ESRGAN compatibility and hardware verification (`C6`), AI endpoints may execute synchronously in worker threads and return `201 Created` directly.
2. **Target Asynchronous Job Architecture:** Long-running AI operations return **`202 Accepted`** with `job_id`, `status: "queued"`, `poll_url: "/api/v1/jobs/{job_id}"`, and echoed `context`. Clients poll `GET /api/v1/jobs/{job_id}` across `queued` → `processing` → `completed` | `failed`, receiving `result_artwork` on completion or a structured `{ code, message }` error on failure (`NFR-P2`).
   - *(Persistent job table design—PostgreSQL `processing_jobs` vs. external broker—is not finalized; `DATABASE.md` §8, §10.1.)*

### 5.3 Context Verification and Variant Acceptance Semantics

- **Originating Context Requirements (Uploads vs. AI Processing):**
  - **Editor-initiated artwork uploads** require `UploadContext` (`project_id`, `surface`, `operation_id`)—no `source_artwork_id` exists prior to upload.
  - **Editor-initiated AI operations** require `AIOperationContext` (`project_id`, `surface`, `source_artwork_id`, `operation_id`) to additionally verify the originating source artwork or accepted variant.
  - **Low-level standalone feasibility tests** (outside the editor UI) may omit optional correlation metadata (`surface`, `operation_id`) when testing image processing directly.
  - **Active-Surface Independence:** Switching `activeSurface` alone **never invalidates** an otherwise valid upload or AI operation. Before applying an upload or displaying/accepting an AI result, the frontend verifies the **originating surface's state** (`surfaces[context.surface]`) rather than requiring `context.surface == activeSurface`: confirming `project_id` matches the active non-archived project, `operation_id` has not been superseded, and (for AI operations) the artwork on `surfaces[context.surface]` still matches `source_artwork_id`. Stale results caused by artwork replacement, project switches, superseding operations, or archival are safely discarded.
- **State Transition Semantics:** Accepting a variant changes **frontend design state** (updating `activeVariantId`, pixel dimensions, and pushing an undoable snapshot while keeping physical print cm unchanged on upscale unless the user resizes). **Only explicit project saving (`PUT /api/v1/projects/{project_id}`) persists that placement to `surface_designs`.** Validation (`POST /validate`), export (`POST /export`), and quotation submission (`POST /quotes`) consume the submitted design **without updating `surface_designs`**.
- **Rejection Behaviour:** Rejecting a preview discards only local UI state and **never deletes** the stored `artworks` row or binary file (`DATABASE.md` §6.3).

---

## 6. Print Validation

`POST /api/v1/projects/{project_id}/validate` provides authoritative server-side validation for persisted or unsaved frontend placement state, while interactive editing (drag, resize, rotate) evaluates identical formulas purely client-side without per-event API requests (`NFR-P1`, `NFR-P3`).

### Shared Precision, Formula, and Calibration Rules

- **Trusted Inputs:** Pixel dimensions (`width_px`, `height_px`) come strictly from PostgreSQL `artworks`; garment calibration comes strictly from the project's immutable `garments` row (`garment_id`, `calibration_version`, `surface_config`).
- **Coordinate, Anchor, and Rotation Conventions (`DATABASE.md` §3.6):**
  - Normalized top-left `(0, 0)` to bottom-right `(1, 1)` surface coordinates, finite floats unclamped to allow out-of-bounds placement.
  - Geometric center artwork anchor point.
  - Clockwise rotation normalized to `[0.0, 360.0)`.
- **Post-Rounding Physical Dimension Validation:** `width_cm` and `height_cm` reject `NaN`/`±Infinity`, round to **2 decimal places using `ROUND_HALF_UP`**, and are validated **after rounding** so values rounding to `0.00` (e.g., `0.004` → `0.00`, while `0.005` → `0.01` is accepted) or exceeding `NUMERIC(8, 2)` after rounding (e.g., `999999.995` → `1000000.00`, while `999999.994` → `999999.99` is accepted) are rejected with `422 Unprocessable Content`.
- **DPI Formulas & Display Rounding:**
  - `horizontal_dpi = (width_px * 2.54) / width_cm` (computed using normalized `width_cm` and authoritative `width_px`)
  - `vertical_dpi = (height_px * 2.54) / height_cm` (computed using normalized `height_cm` and authoritative `height_px`)
  - `effective_dpi = min(horizontal_dpi, vertical_dpi)` (calculated as the **minimum of the unrounded horizontal and vertical DPI values**)
  - Threshold comparisons evaluate against **unrounded `effective_dpi`** (once thresholds are calibrated); API-returned and UI-displayed DPI values round consistently to **2 decimal places (`ROUND_HALF_UP`)**. *(JSON numeric serialization omits trailing fractional zeros such as `329.4` for `329.40`, while UI presentation formats to two decimal places.)*
- **Unavailable Calibration Handling:** When garment calibration bounds, reference points, or low-DPI warning thresholds are unconfigured (`A6`), calibration-dependent outputs (`low_resolution_warning`, `out_of_bounds_percentage`, `reference_offsets_cm`) **must return `null`** accompanied by explicit status flags (`calibration_available: false`, warning codes such as `CALIBRATION_UNAVAILABLE` / `DPI_THRESHOLD_UNCONFIGURED`) rather than inventing measurements or reporting misleading `false` / `0.0` flags.
- **Unresolved Calibration Items:** Exact size M printable-area dimensions, garment reference coordinates per surface, low-DPI warning thresholds, and transparent-pixel treatment in out-of-bounds calculations remain explicitly unresolved (`A6`).

---

## 7. Design Export

`POST /api/v1/projects/{project_id}/export` defines a provisional export entry point for `FR12`:

- **Unsaved State Support:** Accepts optional current `design` overrides (`garment_color` + `surfaces`), validating same-project artwork ownership without modifying `projects` or `surface_designs`.
- **Synchronous vs. Provisional Asynchronous Modes:**
  - Lightweight 2D/print outputs may stream synchronously (`200 OK`, `Content-Disposition: attachment`, `Cache-Control: private, no-store`).
  - Heavy or multi-asset exports may eventually adopt asynchronous jobs (`202 Accepted` + `GET /api/v1/jobs/{job_id}`).
- **Unresolved Export-Specific Contracts:** Exact export formats, 3D rendering strategy (client WebGL capture vs. server-side rendering), server-side export persistence (`design_exports`), and **how a completed asynchronous export job provides its downloadable artifact** remain explicitly unresolved until `FR12` technical evaluation.

---

## 8. Quotation Requests

`POST /api/v1/projects/{project_id}/quotes` and `GET /api/v1/quotes/{quote_id}` implement `FR13`:

- **Existing Non-Archived Project & Provisional Blank-Garment Eligibility:** Requires an existing backend `project_id` with `status != "archived"`, valid garment and colour, valid positive quantity, and required customer fields. Provisionally allows plain coloured T-shirt quotations where all four surfaces are `null` (recorded as a provisional business decision pending stakeholder confirmation); empty surfaces are explicitly represented as `null` in `design_snapshot` without inventing artwork DPI or printable-area warnings.
- **Provisional Customer Fields:** `customer_name`, `email`, `quantity`, `notes` (provisional detailed-design choices).
- **Unsaved Design Submission Without Side Effects:** Accepts the current frontend `design` payload (`garment_color` + `surfaces`) so unsaved edits are quoted accurately rather than substituting an older saved version. Submitting a quotation **does not modify `projects` or `surface_designs`**.
- **Authoritative Immutable Snapshot (`design_snapshot` JSONB):** Backend validates all placements and same-project `artwork_id`s, retrieves trusted `artworks` metadata and the immutable `garments` calibration record (`garment_id`, `name`, `size`, `calibration_version`, `surface_config`—preserving calibration immutability even when quoting from an unsaved backend `draft` project), computes authoritative validation results wherever calibration is available (ignoring client validation claims and returning `null` for uncalibrated fields), and persists the immutable `design_snapshot`.
- **Immutability & Future Status Workflow:** `design_snapshot` is strictly immutable after creation, while authorized future workflows may transition `quote_requests.status` (`submitted` → `reviewed` → `quoted` → `closed`).
- **Protection & Deferred Admin Listing:** Referenced projects and artworks are protected from permanent deletion (soft archival preserves all quotation data and authorized asset access). Administrative quotation listing (`GET /api/v1/quotes`) is deferred until authorization roles are defined (`NFR-S5`, `A7`).

---

## 9. Error Handling

### 9.1 Unified Error Response Envelope

All `4xx` and `5xx` responses return a consistent JSON structure without exposing stack traces, internal filesystem paths, SQL fragments, or secrets (`NFR-R2`):

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [
      {
        "field": "surfaces.front.width_cm",
        "message": "Must be a finite decimal between 0.01 and 999999.99 after rounding to two decimal places."
      }
    ]
  }
}
```

- `error.code`: Stable uppercase `SNAKE_CASE` identifier (e.g., `VALIDATION_ERROR`, `RESOURCE_NOT_FOUND`, `PROJECT_ARCHIVED`, `ARTWORK_DELETION_DISABLED`, `CROSS_PROJECT_ARTWORK`, `INVALID_SOURCE_PROCESSING_TYPE`, `IDEMPOTENCY_KEY_CONFLICT`, `UNSUPPORTED_MEDIA_TYPE`, `FILE_TOO_LARGE`, `INVALID_IMAGE_FILE`, `IMAGE_PIXEL_LIMIT_EXCEEDED`, `AI_SERVICE_UNAVAILABLE`, `INTERNAL_SERVER_ERROR`).
- `error.message`: Safe human-readable summary.
- `error.details`: Optional array of `{ "field", "message" }` items for validation errors.

### 9.2 Aligning FastAPI Validation Errors

Custom FastAPI exception handlers align `RequestValidationError`, `HTTPException`, and unhandled `Exception` to the unified envelope:

- `RequestValidationError` converts Pydantic `loc` tuples (stripping `"body"`/`"query"`/`"path"` prefixes and joining nested fields with `.`) into `error.details[]`, returning `422 Unprocessable Content` with `error.code = "VALIDATION_ERROR"`.
- Service/domain exceptions map deterministically to status codes and machine-readable `error.code` values.
- Unhandled exceptions log full diagnostics server-side only and return a safe generic `500 Internal Server Error`.

### 9.3 HTTP Status Code Usage

| Status Code | Usage in This API |
| :--- | :--- |
| **`200 OK`** | Successful reads (`GET`), full project saves (`PUT`), validation (`POST /validate`), sync export downloads (`POST /export`), and job status polling (`GET /jobs/{id}`). |
| **`201 Created`** | Draft project creation (`POST /projects`), artwork uploads (`POST /projects/{id}/artworks`), Phase 1 sync AI variants, and quotation submissions (`POST /projects/{id}/quotes`). |
| **`202 Accepted`** | Target async AI processing (`remove-background`, `upscale`) or provisional async export jobs. |
| **`204 No Content`** | Successful project archival (`DELETE /projects/{id}`, including repeated archival of an already-archived project) and reserved future artwork deletion. |
| **`400 Bad Request`** | Malformed syntax, invalid multipart framing, unreadable/corrupt image bytes, or decompression-bomb violations. |
| **`401 Unauthorized`** | Missing, invalid, or expired credentials *(enforced once mandatory pre-exposure auth gate is implemented)*. |
| **`403 Forbidden`** | Authenticated caller lacks permission for the requested project, artwork, job, or quotation *(enforced once auth gate is implemented)*. |
| **`404 Not Found`** | Resource ID does not exist, archived project requested via authorized `GET /projects/{project_id}`, or resource hidden from unauthorized callers per detailed security design (never disclosing archived-project existence to unauthorized callers). |
| **`409 Conflict`** | Referential or state conflicts: authorized `PUT`, upload, AI, `validate`, `export`, or `quotes` requests against an `archived` project (`PROJECT_ARCHIVED`), `ARTWORK_DELETION_DISABLED`, cross-project `artwork_id`, `INVALID_SOURCE_PROCESSING_TYPE`, or `IDEMPOTENCY_KEY_CONFLICT`. |
| **`413 Content Too Large`** | Upload exceeds configurable maximum raw byte size or decoded pixel limits. |
| **`415 Unsupported Media Type`** | Wrong request `Content-Type`, disallowed image format, or animated/multi-frame image upload. |
| **`422 Unprocessable Content`** | Pydantic/domain validation errors (invalid UUID, missing surface key on `PUT`, non-finite coordinate, post-rounding `width_cm`/`height_cm` out of `0.01..999999.99`, invalid hex colour, invalid email, `quantity <= 0`). |
| **`500 Internal Server Error`** | Unexpected backend, database, or file storage failures (generic safe message only). |
| **`503 Service Unavailable`** | Database/storage unreachable on `/health`, or AI runtime/worker temporarily unavailable. |

---

## 10. Security and Reliability

- **Isolated Local Scope & Loopback Binding:** During initial isolated local single-user development, bind the backend server strictly to loopback interfaces (`127.0.0.1` / `localhost`, never `0.0.0.0`).
- **Mandatory Pre-Exposure Auth Gate (`NFR-S5`, `A7`):** Server-side authentication and authorization are a **mandatory implementation gate** before any shared or network-exposed deployment. **UUIDs never constitute authorization.** Exact auth mechanism remains unresolved pending detailed design.
- **CORS Disclaimer:** Configure FastAPI CORS with explicit environment-driven frontend origins (never wildcard `*` with credentials). **CORS is a browser policy only and is never a substitute for authentication or authorization.**
- **Request, Upload & Storage Hardening (`NFR-S1`, `NFR-S4`):** Server-side Pydantic validation, magic-byte/Pillow content verification, decompression-bomb and animated-image rejection, EXIF-orientation consistency, AI output limits, server-generated relative `storage_key`s with storage-root containment, `X-Content-Type-Options: nosniff`, and conservative `Cache-Control: private, no-store` on private endpoints/assets.
- **Project Isolation & Quotation Privacy:** Composite FK enforcement prevents cross-project artwork references; customer PII and `design_snapshot` payloads are strictly restricted to authorized callers.
- **Server-Side Idempotency Semantics (`POST /projects`, `POST /projects/{id}/quotes`):**
  - Frontend request coalescing improves UX but **cannot guarantee backend deduplication** across retries, reloads, or lost responses.
  - Intended backend `Idempotency-Key` contract (once implemented and tested):
    1. Repeated requests with the **same key and equivalent payload** return the **original operation result**.
    2. Reusing the **same key with a different payload** returns **`409 Conflict`** (`IDEMPOTENCY_KEY_CONFLICT`).
    3. Keys are **scoped to caller identity and operation** (method + route).
    4. **Concurrent duplicate requests** with the same key are serialized server-side so they never create duplicate resources.
  - Exact idempotency storage backend and key retention window remain unresolved and **must be resolved before the affected endpoint idempotency contracts (`POST /projects`, `POST /projects/{id}/quotes`) can be considered implemented and verified**. Do not claim duplicate-submission protection is operational merely because the header is documented.
- **Retry Considerations for Uploads & AI Operations:**
  - *Artwork uploads:* Non-idempotent by default; on uncertain network errors, reconcile via `GET /projects/{id}` before retrying to avoid duplicate `original` files.
  - *AI processing:* Expensive compute; guard against duplicate clicks on the frontend, prefer target `202 Accepted` + idempotent `GET /jobs/{job_id}` polling, and evaluate server-side in-flight AI deduplication during async transition.
- **Save Concurrency & Failure Recovery:** Distinguish confirmed rollback vs. uncertain commit outcomes (`PUT` network failure does not imply rollback), preserve local state and reconcile via `GET /projects/{id}`, serialize saves per project with `localRevision` stale-response protection, and apply `DATABASE.md` §6.4 temp-staging and uncertain-commit file recovery rules.
- **Safe Deletion:** Soft archival (`DELETE /projects/{id}`) preserves all records and quotation assets; `DELETE /artworks/{id}` is disabled (`409 Conflict`) in the initial prototype.

---

## 11. API Workflow Diagrams

### 11.1 Draft Project Creation and Artwork Upload

```mermaid
sequenceDiagram
    participant User
    participant Frontend as Frontend (Zustand + ArtworkUploader)
    participant API as FastAPI API (/api/v1)
    participant Storage as File Storage Service
    participant DB as PostgreSQL

    User->>Frontend: Select static PNG, JPEG, or WebP on surface (e.g. front)
    alt No backend project_id exists yet
        Frontend->>Frontend: Coalesce concurrent draft init via single in-flight promise
        Frontend->>API: POST /api/v1/projects (optional Idempotency-Key)
        API->>DB: Insert projects row (status = 'draft', latest size M garment)
        DB-->>API: Committed draft project
        API-->>Frontend: 201 Created (project_id, status = 'draft')
        Frontend->>Frontend: Store project_id in Zustand
    end
    Frontend->>Frontend: Capture UploadContext (project_id, surface, operation_id — no source_artwork_id yet)
    Frontend->>API: POST /api/v1/projects/{project_id}/artworks (multipart file + context)
    API->>DB: Verify project exists and status != 'archived'
    API->>API: Verify magic bytes, Pillow decode, static format, pixel limits, EXIF orientation, pixel alpha
    API->>Storage: Stage temp file and promote to server-generated originals/ storage_key
    API->>DB: Insert immutable artworks row (processing_type = 'original', parent = null)
    DB-->>API: Committed artwork metadata (if commit uncertain, leave file for reconciliation)
    API-->>Frontend: 201 Created (ArtworkMetadata with file_url, echoed context)
    Frontend->>Frontend: Verify project_id active and operation_id not superseded (surface switch alone does not invalidate)
    Frontend->>Frontend: Attach artwork to originating surface (undoable) and update 2D/3D views
```

### 11.2 Project Saving and Retrieval

```mermaid
sequenceDiagram
    participant User
    participant Frontend as Frontend (Header + Zustand)
    participant API as FastAPI API (/api/v1)
    participant DB as PostgreSQL

    Note over User,DB: Saving Project (Serialized per project, tracks localRevision)
    User->>Frontend: Click Save Project (name, garment_color, all 4 surfaces)
    Frontend->>Frontend: Capture saveRevision = localRevision (queue if another PUT is in flight)
    Frontend->>API: PUT /api/v1/projects/{project_id} (explicit 4-surface map)
    API->>API: Validate schema, finite coords, post-rounding cm (0.01..999999.99), [0, 360) rotation
    API->>DB: Begin transaction; verify project not archived and artwork_ids belong to project_id
    alt Confirmed rollback / validation error
        DB-->>API: Rollback transaction
        API-->>Frontend: 409 / 422 / 500 unified error envelope
        Frontend->>User: Preserve unsaved Zustand state and display error
    else Network timeout / lost response (uncertain commit outcome)
        Note over Frontend,DB: PostgreSQL may have committed or rolled back
        Frontend->>User: Preserve local state, flag uncertain save, reconcile via GET before retry
    else Confirmed commit
        API->>DB: Update projects (status = 'saved'), upsert active surfaces, delete null surfaces
        DB-->>API: Commit transaction
        API-->>Frontend: 200 OK (saved project response)
        alt localRevision == saveRevision
            Frontend->>Frontend: Mark project clean and update saved metadata
        else Newer edits occurred while PUT was in flight
            Frontend->>Frontend: Do NOT overwrite newer edits or falsely mark clean
        end
    end

    Note over User,DB: Retrieving a Saved Project
    User->>Frontend: Open saved project
    Frontend->>API: GET /api/v1/projects/{project_id}
    API->>DB: Fetch project, garment calibration_version, surface_designs, artworks
    DB-->>API: Project bundle
    API-->>Frontend: 200 OK (Cache-Control: private, no-store)
    Frontend->>Frontend: Hydrate Zustand, reset undo/redo stacks, invalidate prior async ops
    Frontend->>API: GET /api/v1/artworks/{artwork_id}/file
    API-->>Frontend: 200 OK (binary stream, private, no-store, nosniff)
```

### 11.3 Synchronous AI Processing (Initial Feasibility Phase)

```mermaid
sequenceDiagram
    participant User
    participant Frontend as BackgroundRemover / ImageEnhancer
    participant API as FastAPI AI Endpoint
    participant Storage as File Storage Service
    participant DB as PostgreSQL

    User->>Frontend: Request background removal (original) or upscaling (original or unsaved accepted bg-removed)
    Frontend->>Frontend: Capture required AIOperationContext (project_id, surface, source_artwork_id, operation_id)
    Frontend->>API: POST /api/v1/artworks/{artwork_id}/remove-background or /upscale
    API->>DB: Verify artwork exists, project not archived, valid source processing_type
    Note over API,DB: Does NOT require source variant to be persisted in surface_designs yet
    API->>Storage: Read preserved source binary via validated storage_key
    API->>API: Run rembg or Real-ESRGAN (EXIF-oriented, preserving alpha, output resource limits)
    API->>Storage: Stage and promote output to separate category storage_key (original untouched)
    API->>DB: Insert immutable child artworks row (parent_artwork_id = source artwork_id)
    DB-->>API: Committed variant row
    API-->>Frontend: 201 Created (source_artwork, result_artwork, dpi_comparison, quality_notice, context)
    Frontend->>Frontend: Verify project_id, originating surface artwork == source_artwork_id, and operation_id (surface switch alone stays valid)
    alt Context valid
        Frontend->>User: Show preview / before-after comparison + recalculated DPI + resolution vs detail notice
        alt User clicks Accept
            User->>Frontend: Accept variant
            Frontend->>Frontend: Push undo snapshot, update frontend design state only (keep cm unchanged)
            Note over Frontend: Persisted to surface_designs only on explicit PUT /projects/{project_id}
        else User clicks Reject
            User->>Frontend: Reject variant
            Frontend->>Frontend: Discard local preview (never invokes DELETE /artworks/{id})
        end
    else Result stale
        Frontend->>Frontend: Discard stale result safely without modifying current design
    end
```

### 11.4 Asynchronous Job Polling (Target Architecture)

```mermaid
sequenceDiagram
    participant User
    participant Frontend as BackgroundRemover / ImageEnhancer
    participant API as FastAPI API (/api/v1)
    participant Worker as Background AI Worker
    participant Storage as File Storage Service
    participant DB as PostgreSQL

    User->>Frontend: Request upscaling on accepted background_removed variant (...3332, 600x462)
    Frontend->>Frontend: Capture required AIOperationContext (project_id, surface, source_artwork_id, operation_id)
    Frontend->>API: POST /api/v1/artworks/{artwork_id}/upscale (with context and current cm)
    API->>DB: Verify artwork, non-archived project, valid source processing_type
    API->>Worker: Enqueue background job
    API-->>Frontend: 202 Accepted (job_id, status = 'queued', poll_url, context)
    Note over Frontend: UI remains responsive and non-blocking

    loop Poll idempotently until completed or failed
        Frontend->>API: GET /api/v1/jobs/{job_id}
        API-->>Frontend: 200 OK (status = 'queued' or 'processing')
    end

    Worker->>Storage: Read source (...3332), run Real-ESRGAN preserving alpha, write separate enhanced/ variant
    Worker->>DB: Commit immutable child artworks row (...3333, 2400x1848, has_transparency = true)
    Worker->>Worker: Transition job to completed (or failed with structured error)

    Frontend->>API: GET /api/v1/jobs/{job_id}
    API-->>Frontend: 200 OK (status = 'completed', result_artwork, dpi 82.35 -> 329.40, quality_notice, context)
    Frontend->>Frontend: Verify project_id, originating surface artwork == source_artwork_id, and operation_id (surface switch alone stays valid)
    Frontend->>User: Present before/after comparison with Accept / Reject controls
```

### 11.5 Quotation Submission

```mermaid
sequenceDiagram
    participant User
    participant Frontend as QuoteForm + Zustand
    participant API as FastAPI Quotation Endpoint
    participant ValSvc as Print Validation Service
    participant DB as PostgreSQL

    User->>Frontend: Enter customer_name, email, quantity, notes and submit
    Frontend->>Frontend: Ensure backend project_id exists (create draft via POST /projects if needed)
    Frontend->>API: POST /api/v1/projects/{project_id}/quotes (customer fields + current design + Idempotency-Key)
    API->>API: Validate customer fields, placement schemas, and ignore any client validation claims
    API->>DB: Verify project exists, status != 'archived', and all artwork_ids belong to project_id
    API->>DB: Load trusted artworks pixel metadata and immutable garment calibration_version/surface_config
    API->>ValSvc: Compute authoritative DPI and calibration-dependent metrics (null where uncalibrated)
    ValSvc-->>API: Authoritative validation summary
    API->>API: Assemble immutable design_snapshot JSONB
    API->>DB: Insert quote_requests row (status = 'submitted') WITHOUT modifying projects or surface_designs
    DB-->>API: Committed quotation record
    API-->>Frontend: 201 Created (quote_id, status = 'submitted', design_snapshot, created_at)
    Note over DB: Originating project and assets remain protected from permanent deletion even if project is later archived
```

---

## 12. Implementation Phases, Open Decisions, and Alignment Notes

### 12.1 Phased Implementation Roadmap

| Phase | Scope | Endpoints / Capabilities |
| :--- | :--- | :--- |
| **Phase 1 — Core Local Prototype** | Isolated local single-user prototype bound to loopback interfaces, covering core 2D/3D studio, draft/save/archive project lifecycle, uploads, print validation, quotations, and initial synchronous AI feasibility testing. | `GET /health`, `GET /garments`, `GET /garments/{id}`, `POST/GET/PUT/DELETE /projects` (soft archival), `POST /projects/{id}/artworks`, `GET /artworks/{id}`, `GET /artworks/{id}/file` (`private, no-store`), `DELETE /artworks/{id}` (reserved `409`), `POST /artworks/{id}/remove-background` (sync `201`), `POST /artworks/{id}/upscale` (sync `201`), `POST /projects/{id}/validate`, `POST /projects/{id}/quotes`, `GET /quotes/{id}`. |
| **Phase 2 — AI Async Transition & Export Finalization** | Non-blocking AI job workers, finalized export workflow, and backend idempotency persistence after feasibility testing. | `202 Accepted` on AI endpoints + `GET /jobs/{job_id}`, finalized `POST /projects/{id}/export` (formats, 3D rendering strategy, sync vs. async download contract), backend `Idempotency-Key` store. |
| **Mandatory Gate (Before Multi-User / Networked Exposure)** | Authentication, authorization, and role enforcement satisfying `NFR-S5`. | Auth mechanism (`A7`), ownership metadata (`DATABASE.md` §8), enforced `401`/`403` across projects, artworks, jobs, and quotations, plus admin quotation listing/status transitions if required. |

### 12.2 Unresolved Technical Decisions & Cross-Document Alignment Requirements

#### Unresolved Technical Decisions

1. **Authentication & Authorization Mechanism (`NFR-S5`, `A7`):** Mandatory pre-exposure gate; exact auth scheme, ownership schema, and quotation-review roles remain open.
2. **Physical Calibration & Print Validation Constants (`A3`, `A6`):** Exact size M printable-area dimensions, garment reference coordinates per surface, low-resolution effective DPI threshold, and transparent-pixel treatment in out-of-bounds percentage calculations remain open.
3. **Upload & AI Output Resource Limits:** Configurable maximum raw upload bytes (`413`), maximum decoded pixel dimensions / decompression-bomb thresholds, and maximum AI output pixel/byte limits remain open pending hardware testing.
4. **AI Compatibility & Async Job Infrastructure (`C6`, `C7`, `A4`):** `rembg` and Real-ESRGAN runtime compatibility, hardware requirements, and job persistence (`processing_jobs` table vs. external broker) remain open.
5. **Design Export Contract (`FR12`):** Export formats, 3D export rendering strategy (client WebGL capture vs. server-side rendering), server-side export persistence (`design_exports`), and **how a completed asynchronous export job provides its downloadable artifact** remain unresolved.
6. **Idempotency Storage & Retention:** Exact storage mechanism and retention period for `Idempotency-Key` records remain unresolved and must be resolved before the affected endpoint idempotency contracts are considered implemented and verified.
7. **Project Restoration, Permanent Purge & Multi-Client Concurrency:** Deferred workflows for unarchiving projects, controlled permanent purge of non-quoted archived projects, abandoned draft retention, dedicated quotation asset pinning/copying, and optimistic concurrency control (`ETag` / `If-Match`) for future multi-client editing.
8. **Provisional Quotation Fields, Blank-Garment Quotes & Admin Endpoints (`FR13`):** Confirming `customer_name`, `email`, `quantity`, `notes`, status transitions, stakeholder confirmation of provisional blank-garment quotation eligibility (all four surfaces `null`), and administrative quotation listing (`GET /api/v1/quotes`) once roles exist.

#### Documentation Alignment Status

During the Version 1.0 documentation consistency pass, this API specification was aligned with `docs/SRS.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/DEVELOPMENT_RULES.md`, and `.gitignore` (explicitly specifying archived-project status codes across all endpoints without bypassing authorization or disclosing archival state to unauthorized callers, provisionally allowing blank-garment quotations, distinguishing `UploadContext` from `AIOperationContext` with active-surface independence, clarifying calibration immutability across archived projects and draft quotations, and keeping all 19 proposed endpoints and unresolved decisions clearly documented).
