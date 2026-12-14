# T-Shirt Mockup and Customization Studio — System Architecture

**Version:** 1.0  
**Project Type:** Internship Prototype  
**Aligned Specification References:** `docs/SRS.md` (Version 1.0), `docs/DATABASE.md` (Version 1.0), `docs/API.md` (Version 1.0)  
**Reference Application:** https://kwoh.space/mockup

---

## 1. System Architecture

The **T-Shirt Mockup and Customization Studio** uses a **three-layer client–server architecture** designed to keep interactive 2D/3D garment customization responsive in the browser (`NFR-P1`, `C4`) while isolating persistence, print validation, file management, and Python-based image and AI processing on the backend (`NFR-P2`, `NFR-M1`).

| Layer | Proposed Technologies | Primary Responsibilities |
| :--- | :--- | :--- |
| **Presentation Layer (Frontend)** | React, TypeScript, Vite, Tailwind CSS, Three.js, React Three Fiber, Zustand | Interactive 3D garment visualization (`FR01`, `FR05`), interactive 2D artwork editing (`FR04`), real-time 2D/3D synchronization, shared client design state, undo/redo history (`FR11`), live print quality indicators (`FR06`, `FR07`), AI preview and comparison workflows (`FR08`, `FR09`), project actions (`FR10`, `FR12`), and quotation submission (`FR13`). |
| **Application Layer (Backend)** | Python, FastAPI, Pillow, OpenCV, `rembg`, Real-ESRGAN *(AI libraries subject to compatibility testing, `C6`, `C7`)* | Versioned `/api/v1` REST API endpoints, strict payload and upload validation (`NFR-S1`), loopback-only local development and mandatory pre-exposure access control enforcement (`NFR-S5`, `A7`), project management with soft archival, authoritative print validation, image processing, bounded-concurrency AI background removal and upscaling orchestration, provisional export generation, and quotation handling. |
| **Data Layer** | PostgreSQL, SQLAlchemy, Alembic, Backend-managed file storage | Structured relational storage across **five core tables** (`garments`, `projects`, `artworks`, `surface_designs`, `quote_requests`) via SQLAlchemy ORM and Alembic migrations (`NFR-M2`), alongside backend-managed binary storage for immutable original uploads, separate processed variants, and exported designs (if persisted under the finalized export strategy) (`NFR-R1`, `A5`). |

### Frontend–Backend Communication

All communication between the Presentation Layer and the Application Layer uses versioned **REST APIs** under `/api/v1` over HTTP/HTTPS:

- **JSON payloads** for garment catalog retrieval, project lifecycle CRUD, validation checks, AI processing requests/status, and quotation submissions (including `Idempotency-Key` semantics on retry-sensitive creation endpoints; see Section 8.2).
- **Multipart form-data** for artwork file uploads (`FR02`).
- **Controlled binary/asset responses** for serving stored artwork variants and downloadable exports through backend-authorized endpoints with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store` (`NFR-S4`, `NFR-S5`).

---

## 2. Frontend Component Architecture

The frontend is organized into modular React components coordinated through a shared Zustand store and a dedicated REST API client module (`NFR-M1`).

### 2.1 Proposed Component Responsibilities and Relationships

| Component | Related Requirements | Responsibilities | Key Relationships |
| :--- | :--- | :--- | :--- |
| **`Header`** | `FR10`, `FR11`, `FR12`, `FR13` | Top application bar displaying project metadata and providing triggers for Undo/Redo, Save/Load/Archive Projects (soft archival in the initial prototype), Design Export, and opening the Quotation Request form. | Reads history availability, project status, and save state from Zustand; invokes undo/redo store actions and serialized project/export REST API calls; toggles `QuoteForm`. |
| **`GarmentViewer`** | `FR01`, `FR03`, `FR04`, `FR05` | Interactive 3D T-shirt viewport built with Three.js and React Three Fiber. Supports camera rotation and zoom, applies garment colour, switches between **Studio** and **Cinematic** lighting modes, drives **Off / Slow / Normal / Fast** turntable rotation, and renders live surface textures for front, back, left sleeve, and right sleeve. Respects R3F automatic disposal for declarative JSX resources while explicitly disposing manually created textures, geometries, materials, render targets, and object URLs—never disposing shared/cached garment assets while still in use. | Subscribes to garment settings, lighting/turntable settings, and **all four surface design slices** in Zustand so it reacts to changes on any surface, not only active surface selection. |
| **`DesignEditor`** | `FR03`, `FR04`, `FR06` | Garment-shaped precision 2D editing canvas rendered directly in shared physical-cm coordinates (`garmentCalibration.ts` + `garmentMeasurements.ts`) for Front, Back, Left Sleeve, and Right Sleeve. Displays proportionally accurate garment silhouettes in the selected garment colour and size (S–XXL), toggleable printable-area boundary, alignment guides with magnetic center snapping, live architectural SVG dimension lines and cm labels (collar/shoulder clearance, left/right side-seam clearances at artwork vertical center, bottom hem/cuff clearance, center offset, intrinsic W×H vs. rotated bounding-box W×H), zoom/fit controls, an expanded full-workspace modal, and pointer/keyboard manipulation with single-gesture undo/redo. | Subscribes to `activeSurface`, `garment`, `garmentColor`, and the active surface slice in Zustand; shares physical-cm coordinate definitions with `GarmentViewer` and backend validation without issuing per-pointer-move API calls. |
| **`SurfaceSelector`** | `FR03` | Allows switching the active customization surface independently between **front**, **back**, **left sleeve**, and **right sleeve**. | Reads and updates `activeSurface` in Zustand, scoping `DesignEditor`, `ArtworkUploader`, `BackgroundRemover`, `ImageEnhancer`, `PrintControls`, and `QualityIndicator` to the selected surface without altering other surfaces or invalidating in-flight operations on another surface. |
| **`ArtworkUploader`** | `FR02`, `FR03` | Allows selecting and uploading static PNG, JPEG, or WebP images. Ensures a backend `draft` project exists (`POST /api/v1/projects`, using single-flight frontend coalescing) before or upon the first upload, tags each upload with an **`UploadContext`** (`project_id`, originating `surface`, `operation_id`—no `source_artwork_id` yet), and attaches returned artwork metadata only to `surfaces[originating_surface]` after staleness verification. | Calls the backend project-draft and upload APIs; writes original artwork reference and pixel metadata into Zustand for the originating surface even if `activeSurface` changed while uploading, preserving original uploads immutably (`C3`, `NFR-R1`). |
| **`BackgroundRemover`** | `FR08`, `NFR-U3` | Triggers AI background removal for an `original` artwork on a surface, binding each request to an **`AIOperationContext`** (`project_id`, originating `surface`, `source_artwork_id`, `operation_id`). Displays non-blocking processing feedback, renders a preview of the transparent PNG output, and provides **Accept** and **Reject** controls. | Calls the backend background-removal API; validates `AIOperationContext` against `surfaces[originating_surface]` (switching `activeSurface` alone never invalidates it); keeps candidate preview local until accepted; on Accept, commits an undoable frontend Zustand update only (persisted on explicit project save); on Reject, discards local preview without calling artwork deletion. |
| **`ImageEnhancer`** | `FR09`, `NFR-U3`, `C5` | Triggers AI upscaling for low-resolution artwork (operating on either an `original` upload or a `background_removed` variant, including an unsaved accepted variant in Zustand), binding each request to an **`AIOperationContext`** (`project_id`, originating `surface`, `source_artwork_id`, `operation_id`). Displays non-blocking processing feedback, renders a **before/after comparison**, shows recalculated conservative effective DPI, clearly distinguishes increased pixel resolution from recovery of actual image detail, and provides **Accept** and **Reject** controls. | Calls the backend image-enhancement API; validates `AIOperationContext` against `surfaces[originating_surface]` (switching `activeSurface` alone never invalidates it); keeps comparison state locally until accepted; on Accept, commits an undoable frontend Zustand update only (persisted on explicit project save) keeping physical print dimensions unchanged unless explicitly resized; on Reject, discards local preview without calling artwork deletion. |
| **`ColorPicker`** | `FR05`, `FR06` | Provides garment size selection (`S`, `M`, `L`, `XL`, `XXL` segmented selector with flat chest × length readout) and garment fabric colour swatches/custom hex picker. | Dispatches undoable `switchGarmentSize` (preserving artwork references, physical cm dimensions, rotation, locks, and reference-relative placement) and `setGarmentColor` actions in Zustand, updating `GarmentViewer`, `DesignEditor`, and `QualityIndicator` in real time. |
| **`PrintControls`** | `FR04`, `FR06` | Displays and edits precise numeric values for the active surface: physical print width and height (cm, normalized via 2-decimal `ROUND_HALF_UP`), placement measurements relative to the collar or other surface-appropriate garment reference points (size M baseline), clockwise `[0.0, 360.0)` rotation angle, and artwork lock/unlock toggle. | Reads from and writes to the active surface slice in Zustand, staying bidirectionally synchronized with `DesignEditor` and `GarmentViewer`. |
| **`QualityIndicator`** | `FR07`, `NFR-U2` | Displays conservative effective DPI, low-resolution warnings (when calibrated), and the percentage of artwork extending outside the printable area (when calibrated) for the active surface. | Consumes derived validation selectors computed from the active surface state in Zustand; reflects live edits and post-upscaling DPI recalculations; handles `null` uncalibrated indicators honestly. |
| **`PreviewControls`** | `FR01`, `FR05` | Provides 3D viewport viewing controls: **Studio** / **Cinematic** lighting mode selector and **Off** / **Slow** / **Normal** / **Fast** turntable controls (plus view reset controls aligned with camera interaction). Viewer preferences remain frontend-only initially and are not persisted in PostgreSQL. | Reads and updates frontend-only lighting and turntable preferences in Zustand consumed by `GarmentViewer`. |
| **`QuoteForm`** | `FR13` | Collects customer requirements and attaches the current project reference and live design configuration (including unsaved edits, and provisionally allowing blank garments with all four surfaces set to `null` pending stakeholder confirmation) to submit a quotation request. | Maintains local form input state; reads current project/design state from Zustand; submits payload to `POST /api/v1/projects/{project_id}/quotes` to create an immutable backend quotation snapshot without modifying saved `projects` or `surface_designs`. |

### 2.2 Real-Time Synchronization Between 2D `DesignEditor` and 3D `GarmentViewer`

Real-time synchronization (`FR04`, `NFR-P1`, `C4`) is achieved through a **single shared state model** in Zustand without duplicating placement data across components:

1. **Shared Transform State:** Both `DesignEditor` and `GarmentViewer` read from the same per-surface placement records in Zustand (active artwork variant, normalized coordinates, physical dimensions in cm, rotation, and lock state).
2. **In-Memory 2D Edits:** Dragging, resizing, or rotating artwork in `DesignEditor`—or editing numeric controls in `PrintControls`—updates the surface's normalized coordinates, physical dimensions, or rotation directly in Zustand memory. No backend API call is triggered per drag, resize, or rotation event (`NFR-P1`, `NFR-P3`).
3. **Any-Surface 3D Reactivity:** `GarmentViewer` subscribes to **all four surface design slices** (`front`, `back`, `left_sleeve`, `right_sleeve`), not merely `activeSurface` selection. Whenever any surface's design state changes—whether from active 2D editing, numeric input in `PrintControls`, accepting an AI variant, an asynchronous upload completing on a previously selected surface, undo/redo, or hydrating a loaded project—`GarmentViewer` updates that specific surface's UV-mapped 2D texture/decal on the 3D T-shirt and flags the Three.js texture for GPU update in real time.
4. **Unified Feedback Across Views:** All components (`DesignEditor`, `GarmentViewer`, `PrintControls`, and `QualityIndicator`) derive their displays from the same Zustand store, preventing drift between the 2D canvas, numeric readouts, validation warnings, and 3D render.

---

## 3. State Management

**Zustand** serves as the single shared source of truth on the frontend for design state, avoiding duplicated shared design state across components.

### 3.1 Shared Zustand Store Structure

- **Project Identity & Save Tracking:**
  - `projectId` (UUID of the backend `projects` record; `null` only before the automatic backend `draft` is created via `POST /api/v1/projects` before or upon the first artwork upload or explicit save), `status` (`'draft' | 'saved' | 'archived'`, with active workspace editing restricted to `'draft'` or `'saved'`), project `name`, `hasUnsavedChanges` flag, and a monotonically increasing `localRevision` counter (`FR10`).
  - `projectId` anchors backend persistence and asynchronous operation correlation so stale results from another project cannot leak into the current workspace; `localRevision` pairs with serialized per-project saves so an older save response cannot falsely clear newer unsaved edits.
- **Garment Configuration:**
  - Selected garment catalog reference (`garment` / `garmentId`, `size` in `S | M | L | XL | XXL`, `calibrationVersion` — defaulting to size `M` v1, `C1`, `C2`) and selected `garmentColor` (`FR05`, `FR06`).
  - **Multi-Size Switching Semantics:** `switchGarmentSize(garmentId)` transitions the active workspace garment across calibrated sizes as a single coherent undoable edit (blocked only on archived projects). It preserves every surface's artwork references, physical `widthCm` and `heightCm` (never silently shrinking or stretching artwork), `rotation`, `isLocked`, and `aspectRatioLocked`, while recomputing normalized `(x, y)` to preserve exact horizontal center offset (cm) and top reference distance below the collar/shoulder seam (cm) wherever both calibrations are available. In-progress uploads and AI operations remain valid because `projectId` and `activeVariantId` are unchanged. `GarmentViewer` rebuilds only the size-specific procedural 3D mesh (`createProceduralTShirtGeometries(sizeParams)`) and disposes obsolete GPU buffers cleanly without remounting the WebGL canvas or fabric textures.
- **Active Surface Selection:**
  - `activeSurface`: `'front' | 'back' | 'left_sleeve' | 'right_sleeve'` (`FR03`).
- **Independent Surface Design State:**
  - A keyed map (`surfaces.front`, `surfaces.back`, `surfaces.left_sleeve`, `surfaces.right_sleeve`) isolating each surface's design state (`FR03`).
  - Under provisional engineering assumption `A1`, each surface initially holds one optional artwork placement record (kept structured so multi-artwork placement per surface can be introduced later if required):
    - **Artwork references (mapped to unified `artworks` table):** `activeVariantId` (maps to PostgreSQL `surface_designs.artwork_id` and REST `artwork_id`), `originalAssetId` (maps to the root `original` ancestor in `artworks` and REST `original_artwork_id`), `activeVariantType` (`original` | `background_removed` | `enhanced`), authorized asset URL, active pixel dimensions (`pixelWidth`, `pixelHeight`), and pixel-level `hasTransparency` (`alpha < 255`).
    - **Position:** Unclamped normalized surface coordinates `(x, y)` (see Section 3.2).
    - **Physical dimensions:** Width and height in centimetres (`widthCm`, `heightCm`), normalized to 2 decimal places (`ROUND_HALF_UP`) (`FR06`).
    - **Rotation & lock state:** Clockwise rotation angle in degrees normalized to `[0.0, 360.0)` and `isLocked` boolean (`FR04`).
- **3D Viewer Preferences *(Frontend-Only Initially)*:**
  - Lighting mode: `'studio' | 'cinematic'` (`FR05`).
  - Turntable setting: `'off' | 'slow' | 'normal' | 'fast'` (`FR05`).
  - Viewer preferences are intentionally kept in frontend state only for the initial prototype and are not persisted in PostgreSQL (`docs/DATABASE.md` §2.2).
- **Asynchronous Operation Tracking (Explicit Correlation Contexts):**
  - Distinguish upload operations from AI processing operations:
    - **`UploadContext`:** `(operationId, projectId, surface)` — uploads are bound to their originating backend project, surface, and operation identifier; they do not yet have a `sourceArtworkId`.
    - **`AIOperationContext`:** `(operationId, projectId, surface, sourceArtworkId)` — AI background removal and upscaling additionally bind the originating source artwork/variant (`sourceArtworkId`).
  - **Active-Surface Independence:** Switching `activeSurface` alone **never invalidates** an in-flight upload or AI operation. Staleness checks always inspect the originating surface slice (`surfaces[context.surface]`) alongside `projectId`, non-archived status, originating source artwork (for AI), and superseding operation IDs.
- **Undo and Redo History (`FR11`):**
  - `past` and `future` stacks storing immutable snapshots of undoable design state (`garmentId`, `garmentColor`, and per-surface design state; see Section 3.3).

### 3.2 Proposed Coordinate, Anchor, Precision, and Rotation Conventions *(Subject to Model Calibration)*

To maintain strict consistency between the 2D `DesignEditor`, the 3D `GarmentViewer`, PostgreSQL (`docs/DATABASE.md`), and the backend `Print Validation Service` (`docs/API.md`), the following conventions are enforced subject to 3D model UV and size M physical calibration (`A3`, `A6`):

- **Coordinate Origin & Out-of-Bounds Freedom:** Normalized 2D surface coordinate space where `(0, 0)` is the **top-left** corner of the surface's calibrated printable area and `(1, 1)` is the **bottom-right** corner (`+x` rightward, `+y` downward). Coordinates are **not clamped** to `[0, 1]` so artwork may extend partially outside the printable area (supporting `FR07` out-of-bounds percentage); non-finite values (`NaN`, `±Infinity`) are strictly rejected. Where Three.js UV space uses a bottom-left origin, the 3D texture/UV mapping layer performs the deterministic vertical conversion (`v = 1 - y`).
- **Artwork Anchor Point:** The **geometric center** of the artwork bounding box. Storing `(x, y)` at the artwork center keeps resizing and rotation symmetrical around the center while allowing top-edge/collar and lateral reference offsets to be derived consistently from center coordinates and physical dimensions.
- **Physical Print Dimension Normalization & Post-Rounding Validation:** `widthCm` and `heightCm` are normalized using **`ROUND_HALF_UP` to 2 decimal places** and validated **after rounding** to lie within **`[0.01, 999999.99]` cm** (`NUMERIC(8, 2)`). Values that round out of range are rejected (e.g., `0.004` rounds to `0.00` → rejected; `0.005` rounds to `0.01` → accepted; `999999.994` rounds to `999999.99` → accepted; `999999.995` rounds to `1000000.00` → rejected).
- **Rotation Convention:** **Clockwise rotation in degrees** around the artwork center anchor point (`0°` upright), deterministically normalized into **`[0.0, 360.0)`** (`-45.0` → `315.0`, `360.0` → `0.0`) across frontend, API, and database layers.

### 3.3 Undo and Redo Semantics (`FR11`, `NFR-U4`)

Undo and redo history follows strict, deterministic rules:

1. **Preserve Pre-Change State:** Every undoable design action captures the design state *before* the mutation so invoking Undo restores the exact pre-change state.
2. **One Gesture = One History Entry:** Continuous interactions (dragging, resizing, or rotating in `DesignEditor`) capture a single pre-gesture snapshot on pointer down, mutate live state smoothly during pointer move without pushing intermediate frames, and push that single pre-gesture snapshot onto `past` on gesture completion (only if state actually changed).
3. **Clear Redo History on New Edit:** Performing any new undoable design edit after undoing immediately clears the `future` (redo) stack.
4. **Reset/Initialize History on Project Load:** Loading another saved project or initializing a new draft resets `past` and `future` cleanly so undo/redo never replays states from a different project.
5. **AI Variant Acceptance Is Undoable:** Accepting a background-removed or upscaled artwork variant in `BackgroundRemover` or `ImageEnhancer` records the pre-accept design state onto `past` and clears `future`, allowing the user to revert cleanly to the previous variant or original upload via Undo.

*(Non-design viewer preferences such as camera orbit/zoom, lighting mode, or turntable speed may be excluded from design undo/redo history so undoing an artwork edit does not unexpectedly snap camera or lighting controls.)*

### 3.4 Local Component State vs. Shared Store

Temporary UI interactions remain in local React component state rather than the global Zustand store:

- Active pointer drag/resize handles, pre-gesture temporary snapshot references, and hover highlights inside `DesignEditor`.
- Candidate preview and before/after comparison UI state inside `BackgroundRemover` and `ImageEnhancer` prior to Accept/Reject.
- Open/closed dialogs, transient notifications, and unsaved form fields inside `QuoteForm`.

### 3.5 Derived Values and Print Validation Formulas (`FR06`, `FR07`, `FR09`)

Derived print metrics are **computed on demand via pure selectors** using the exact same formulas, rounding rules, and calibration data as the backend `Print Validation Service`, rather than stored redundantly in Zustand:

- **Normalized Dimension Inputs:** Both horizontal and vertical DPI are calculated using the **normalized 2-decimal `ROUND_HALF_UP` physical print dimensions** (`physical_print_width_cm`, `physical_print_height_cm`, validated post-rounding within `[0.01, 999999.99]`) and the authoritative artwork pixel dimensions (`pixel_width`, `pixel_height`):
  - `horizontal_dpi_unrounded = (pixel_width * 2.54) / physical_print_width_cm`
  - `vertical_dpi_unrounded = (pixel_height * 2.54) / physical_print_height_cm`
- **Proposed Conservative Effective DPI Indicator & Rounding:**
  - `effective_dpi_unrounded = min(horizontal_dpi_unrounded, vertical_dpi_unrounded)`
  - Any low-resolution DPI threshold comparison (once finalized) is performed on the **unrounded** `effective_dpi_unrounded` value so boundary rounding never masks a below-threshold print.
  - For UI presentation and documented REST API responses, `horizontal_dpi`, `vertical_dpi`, and `effective_dpi` are rounded to **2 decimal places using `ROUND_HALF_UP`**.
- **Physical Print Dimensions on AI Upscaling:** Accepting an upscaled image updates `pixelWidth` and `pixelHeight` while keeping `widthCm`, `heightCm`, normalized position, and rotation **unchanged** unless the user explicitly resizes the artwork—ensuring recalculated effective DPI reflects the higher pixel density at the same physical print size (`FR09`).
- **Low-Resolution Warning, Out-of-Bounds Percentage & Uncalibrated Fields:** Derived from unrounded `effective_dpi` and the proportion of artwork extending beyond the calibrated printable area. Exact low-resolution DPI thresholds, exact printable-area dimensions (cm) for size M, and whether transparent pixels are included or excluded in out-of-bounds area calculations remain **explicitly unresolved until calibration and detailed design** (see Section 10.3). Until finalized, uncalibrated outputs (`low_resolution_warning`, `out_of_bounds_percentage`, and `reference_offsets_cm`) are represented honestly as **`null`** rather than invented values.
- **Garment Reference Offsets, Extended Visual Coverage, Continuous 360° Sleeve Wrapping & Manufacturing Print Boundaries:** Distance in centimetres relative to the collar dip (front/back) or shoulder seam (sleeves), plus planar horizontal side-seam clearances evaluated along the garment outline at artwork center Y and vertical bottom-hem/cuff clearance using shared physical-cm coordinates (`garmentCalibration.ts` / `garmentMeasurements.ts`). For `left_sleeve` and `right_sleeve`, the sculpted exterior sleeve shell is split cleanly along the real sewn underarm seam (`k = 4`) and parameterized via geodesic 3D arc-length upward from the cuff and around the full 360° exterior circumference (`tshirtGeometry.ts`), paired with periodic single-circumference clipped texture wrapping (`THREE.RepeatWrapping` on S) and a matching unwrapped bell-cap 2D sleeve editor showing shoulder, cuff, directional orientation (`Front` / `Outer Center` / `Back`), underarm seam, and recommended printable box. The 2D Precision Editor, 3D `GarmentViewer`, and Visual Mockup Sheet (`mockup_sheet_png`) separate **visual artwork coverage** (full selected exterior garment surface clipped cleanly to neckline, armhole seams, side seams, and hem/cuff, including 360° sleeve wrap where physical artwork dimensions permit) from the **recommended manufacturing printable boundary** (`printable_width_cm × printable_height_cm`). Visual full-wrap sleeve previews do not guarantee manufacturing feasibility across all print processes; authoritative print validation (`out_of_bounds_percentage`, `OUT_OF_BOUNDS`), quotation snapshots, and calibrated Print Surface Pack ZIP exports (`print_bundle_zip`) always remain bound strictly to the calibrated manufacturing printable region. Planar/unwrapped measurements are explicitly distinguished from curved 3D cloth surface distances, intrinsic `widthCm × heightCm` is distinguished from rotated axis-aligned bounding-box dimensions, negative clearances are displayed honestly when artwork extends past valid edges, and uncalibrated garments return `null` without fabricating distances (`FR06`, `FR07`, `A6`).

### 3.6 Network Efficiency During Interactive Editing

Interactive artwork manipulation (drag, resize, rotate, lock toggle, colour selection, lighting/turntable changes, and undo/redo) runs **entirely in client memory** and never issues backend API calls per drag, resize, or rotation event (`NFR-P1`, `NFR-P3`).

---

## 4. Backend Architecture

The Python/FastAPI backend enforces separation of concerns across four internal layers (`NFR-M1`):

1. **API Route Layer (FastAPI Routers):** Defines REST endpoints, validates incoming requests via Pydantic schemas, enforces access control dependencies, delegates to services, and maps results/errors to HTTP responses. Contains no business logic or direct database queries.
2. **Service Layer (Business Logic):** Implements domain rules and coordinates validation, image/AI processing, file storage, and database transactions.
3. **Data Model Layer:** Separates Pydantic API request/response schemas from SQLAlchemy ORM models and internal validation data structures.
4. **Persistence & Storage Layer:** Manages SQLAlchemy sessions/transactions, Alembic migrations (`NFR-M2`), and backend-managed file storage operations.

### 4.1 Proposed Backend Services

| Service | Related Requirements | Responsibilities |
| :--- | :--- | :--- |
| **Project Management Service** | `FR10`, `NFR-R3`, `NFR-S5` | Creates backend `draft` projects, retrieves and lists projects (`saved` by default, excluding `archived`), performs explicit 4-surface saves (`draft` → `saved`), and handles soft archival via `DELETE /api/v1/projects/{project_id}` (`status = 'archived'`, idempotent `204 No Content`). Blocks mutations, uploads, AI processing, validation, export, and new quotes on archived projects (`409 Conflict`, `PROJECT_ARCHIVED`) and returns `404 Not Found` on `GET /projects/{project_id}` for authorized callers without bypassing authentication/authorization/ownership checks or disclosing archived existence to unauthorized callers. Enforces garment calibration immutability. |
| **Image Processing Service** | `FR02`, `FR12`, `NFR-S1` | Uses Pillow and OpenCV for server-side upload hardening: magic-byte and decode integrity verification accepting static `PNG`, `JPEG`, and static `WebP` only; animated/multi-frame image rejection; configurable decompression-bomb and decoded pixel limits; EXIF orientation handling preserving original upload bytes immutably; pixel-level `has_transparency` (`alpha < 255`) inspection; and preparing image assets for design exports. |
| **Background Removal Service** | `FR08`, `NFR-R1` | Orchestrates AI background removal using proposed `rembg` integration on non-archived projects (`409 PROJECT_ARCHIVED` if archived). Accepts `processing_type = 'original'` source artwork only, produces a transparent PNG output under bounded inference concurrency and output resource caps, stores it as a separate immutable row in unified `artworks` (`background_removed`, `parent_artwork_id`), and returns preview references alongside originating `AIOperationContext`. |
| **Image Enhancement Service** | `FR09`, `NFR-R1`, `C5` | Orchestrates AI image upscaling using proposed Real-ESRGAN integration alongside Pillow/OpenCV alpha-channel handling so **transparency is preserved** on transparent PNGs. Requires a non-archived project (`409 PROJECT_ARCHIVED` if archived), accepts `original` or `background_removed` source artwork (including an unsaved accepted `background_removed` variant), enforces bounded inference concurrency and output resource caps, stores the output as a separate immutable row in unified `artworks` (`enhanced`, `parent_artwork_id`), and returns updated pixel dimensions for DPI recalculation. |
| **Print Validation Service** | `FR06`, `FR07`, `FR09` | Authoritative server-side implementation of normalized 2-decimal `ROUND_HALF_UP` physical print dimensions validated post-rounding (`0.01..999999.99` cm), `[0.0, 360.0)` rotation, unclamped coordinates, reference-point offsets (size M), unrounded horizontal/vertical/conservative `min` effective DPI and threshold comparisons, 2-decimal `ROUND_HALF_UP` response rounding, and honest `null` values for uncalibrated warnings/out-of-bounds fields. Shares consistent rules with the frontend. |
| **File Storage Service** | `FR02`, `FR08`, `FR09`, `FR12`, `NFR-S4`, `NFR-R1` | Abstracts reading, writing, server-generated relative `storage_key` allocation (never exposed to clients), canonicalized storage-root containment, temp staging + atomic promotion, confirmed-rollback cleanup vs. preserving promoted files on uncertain DB commit outcomes, and private binary delivery (`X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`). Enforces original-upload immutability and isolates local storage implementation from business logic. |
| **Quotation Service** | `FR13`, `NFR-S1`, `NFR-S5`, `NFR-R3` | Requires an existing non-archived backend project (`409 PROJECT_ARCHIVED` if archived), accepts the submitted design configuration (including unsaved edits, and provisionally allowing blank garments with all four surfaces set to `null` pending stakeholder confirmation), ignores client validation claims, runs authoritative server-side print validation, persists an immutable `design_snapshot` (including immutable garment calibration even for unsaved backend drafts) without modifying `projects` or `surface_designs`, supports future authorized status transitions, and preserves authorized quotation retrieval across project archival. |

---

## 5. Data Flow

Across every workflow, **original uploaded images are preserved immutably** (`C3`, `NFR-R1`), processed outputs are stored as **separate immutable rows in the unified `artworks` table**, and asynchronous operations carry explicit originating correlation context (**`UploadContext`** `(project_id, surface, operation_id)` for uploads; **`AIOperationContext`** `(project_id, surface, source_artwork_id, operation_id)` for AI operations) so results are validated against `surfaces[originating_surface]`—switching `activeSurface` alone never invalidates an otherwise valid operation, and results are never applied blindly to whichever surface happens to be active when a response arrives.

### 5.1 Artwork Upload (`FR02`)

1. The user selects a static PNG, JPEG, or WebP image in `ArtworkUploader` while viewing a surface (e.g., `front`).
2. If no backend project exists yet for the active workspace session, the frontend automatically creates a backend **`draft`** project (`POST /api/v1/projects`, using single-flight frontend coalescing and an optional `Idempotency-Key` header; note that backend idempotency storage/retention remains unresolved—see Section 8.2) before or upon the first artwork upload.
3. The frontend captures an **`UploadContext`** (`project_id`, originating `surface`, and `operation_id`—uploads do not yet have a `source_artwork_id`) and sends the file via multipart `POST /api/v1/projects/{project_id}/artworks`. If the target project is archived, the backend returns `409 Conflict` (`PROJECT_ARCHIVED`) after auth/authz/ownership checks.
4. The **Image Processing Service** enforces server-side upload hardening (`NFR-S1`): magic-byte and Pillow decode verification, static `PNG`/`JPEG`/`WebP` enforcement, animated/multi-frame rejection, configurable decompression-bomb and decoded pixel limits, consistent EXIF orientation handling (preserving original bytes immutably), and pixel-level `has_transparency` (`alpha < 255`) detection.
5. The **File Storage Service** writes the unmodified binary to isolated temp staging, promotes it atomically under a server-generated relative `storage_key` in **original uploads**, and PostgreSQL commits the `artworks` row (`processing_type = 'original'`). Confirmed DB rollbacks trigger compensating cleanup of the uncommitted file; uncertain DB commit outcomes leave the promoted file intact for reconciliation (see Section 6.3).
6. FastAPI returns `artwork_id`, authoritative pixel dimensions, `has_transparency`, and an authorized binary retrieval URL (`/api/v1/artworks/{artwork_id}/file`, served with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`).
7. Before updating Zustand, the frontend verifies that `projectId` still matches `UploadContext.project_id`, the project is not archived, and no newer upload superseded `UploadContext.operation_id` on `surfaces[UploadContext.surface]`. **Switching `activeSurface` alone does not invalidate the upload.**
8. If still valid, Zustand attaches the artwork to `surfaces[UploadContext.surface]` as an undoable edit; `GarmentViewer` updates that surface's 3D texture immediately, and `DesignEditor` displays it whenever that surface is active. If stale (e.g., project switched, project archived, or upload superseded), the UI discards the stale attachment safely without corrupting current state.

### 5.2 Artwork Placement and 2D/3D Synchronization (`FR03`, `FR04`, `FR06`)

1. The user selects a garment surface (`front`, `back`, `left_sleeve`, or `right_sleeve`) in `SurfaceSelector`.
2. If the surface artwork is unlocked, the user starts a drag, resize, or rotation gesture in `DesignEditor` (or edits numeric fields in `PrintControls`).
3. On gesture start, the pre-change design state is captured; during movement, Zustand updates normalized coordinates `(x, y)`, `widthCm`/`heightCm`, or rotation angle strictly in memory (no backend API call per event).
4. Pure derived selectors recompute physical collar/reference offsets, horizontal/vertical/conservative effective DPI, and out-of-bounds percentage in real time.
5. `GarmentViewer` reacts to the updated surface state and refreshes the corresponding UV-mapped texture on the 3D T-shirt in real time.
6. On gesture completion (if state changed), the single pre-change snapshot is pushed onto `past` and `future` (redo) is cleared.

### 5.3 Print Quality Validation (`FR06`, `FR07`)

1. **Live Client-Side Feedback:** Whenever artwork pixel dimensions, normalized 2-decimal `ROUND_HALF_UP` physical print dimensions (cm), unclamped normalized position, or `[0.0, 360.0)` rotation change in Zustand, derived selectors evaluate:
   - `horizontal_dpi_unrounded = (pixel_width * 2.54) / physical_print_width_cm`
   - `vertical_dpi_unrounded = (pixel_height * 2.54) / physical_print_height_cm`
   - `effective_dpi_unrounded = min(horizontal_dpi_unrounded, vertical_dpi_unrounded)`
   performing threshold checks (once finalized) on unrounded values, rounding displayed DPI to 2 decimal places (`ROUND_HALF_UP`), and rendering `null` uncalibrated warning/out-of-bounds indicators honestly in `QualityIndicator`.
2. **Authoritative Backend Verification:** On explicit validation calls (`POST /api/v1/projects/{project_id}/validate`), project save, export, or quotation submission, the backend **Print Validation Service** runs the exact same post-rounding dimension validation and unrounded-`min` DPI formulas against server-stored pixel dimensions and garment calibration data. `POST /api/v1/projects/{project_id}/validate` rejects archived projects with `409 Conflict` (`PROJECT_ARCHIVED`) and never modifies `projects` or `surface_designs`.
3. **Open Calibration Details:** Exact low-resolution DPI thresholds, exact size M printable-area dimensions per surface, and whether transparent pixels count toward out-of-bounds coverage remain open decisions pending calibration and detailed design (Section 10.3).

### 5.4 AI Background Removal (`FR08`)

1. The user triggers background removal in `BackgroundRemover` for a surface's artwork.
2. The frontend records an **`AIOperationContext`** (`operation_id`, `project_id`, originating `surface`, and `source_artwork_id`) and sends `POST /api/v1/artworks/{artwork_id}/remove-background` while displaying a non-blocking processing state.
3. After auth/authz/ownership checks, the **Background Removal Service** verifies the project is not archived (`409 PROJECT_ARCHIVED` if archived) and that the source artwork belongs to the project with `processing_type = 'original'`. It reads the preserved original upload via the **File Storage Service** and runs `rembg` under bounded inference concurrency and output resource caps (synchronously during initial feasibility testing; asynchronously via `202 Accepted` background job in target architecture) to generate a transparent PNG.
4. The **File Storage Service** stages and promotes the output under a server-generated relative `storage_key` in **background-removed images** (original untouched), and PostgreSQL commits a new immutable row in unified `artworks` (`processing_type = 'background_removed'`, `parent_artwork_id = source_artwork_id`, pixel-level `has_transparency`).
5. FastAPI returns the new `artwork_id`, pixel dimensions, preview URL, and echoed `AIOperationContext` (or job reference in async mode).
6. The frontend validates `AIOperationContext` against current `projectId`, non-archived status, superseding operations, and **`surfaces[context.surface]`** (verifying the originating surface's artwork still matches `source_artwork_id`). **Switching `activeSurface` alone never invalidates the operation.** If valid, the preview is presented with **Accept** and **Reject** controls; if invalidated (project switched/archived, originating surface artwork replaced, or operation superseded), the stale result is discarded safely.

### 5.5 AI Image Upscaling (`FR09`)

1. The user triggers image upscaling in `ImageEnhancer` (operating on either an `original` upload or a **`background_removed` variant**, including an unsaved accepted `background_removed` variant held in Zustand prior to project save).
2. The frontend records an **`AIOperationContext`** (`operation_id`, `project_id`, originating `surface`, and `source_artwork_id`) and sends `POST /api/v1/artworks/{artwork_id}/upscale` while displaying a non-blocking processing state.
3. After auth/authz/ownership checks, the **Image Enhancement Service** verifies the project is not archived (`409 PROJECT_ARCHIVED` if archived) and that the source artwork belongs to the project with `processing_type` in `('original', 'background_removed')` (explicitly allowing upscaling an unsaved accepted `background_removed` variant).
4. If the source image has transparency, Pillow/OpenCV alpha-channel handling preserves transparency while Real-ESRGAN upscales the colour content under bounded inference concurrency and configurable output pixel/byte limits.
5. The **File Storage Service** stages and promotes the upscaled image under a server-generated relative `storage_key` in **enhanced images** (preserving both the original upload and any parent variant), and PostgreSQL commits a new immutable row in unified `artworks` (`processing_type = 'enhanced'`, `parent_artwork_id = source_artwork_id`, increased pixel dimensions, pixel-level `has_transparency`).
6. FastAPI returns the candidate artwork metadata, preview URL, and echoed `AIOperationContext` (or job reference in async mode).
7. After verifying `AIOperationContext` against `projectId`, non-archived status, superseding operations, and **`surfaces[context.surface]`** (**switching `activeSurface` alone never invalidates the operation**), `ImageEnhancer` recalculates conservative effective DPI from normalized cm + updated pixels **at the artwork's current physical print dimensions (cm)**, renders a **before/after comparison** with a clear notice distinguishing increased pixel resolution from recovery of actual image detail (`C5`), and provides **Accept** and **Reject** controls.

### 5.6 Accepting or Rejecting Processed Artwork (`FR08`, `FR09`, `FR11`)

- **On Accept (Frontend State Only — Explicit Save-Only Persistence):**
  1. Re-verify `AIOperationContext` against current `projectId`, non-archived status, and `surfaces[context.surface]` (switching `activeSurface` alone does not invalidate acceptance).
  2. Capture the pre-accept design state onto `past` and clear `future` so accepting the AI variant is **fully undoable**.
  3. Update the originating surface's `activeVariantId` (which maps to `surface_designs.artwork_id` when saved), asset URL, active pixel dimensions (`pixelWidth`, `pixelHeight`), and `hasTransparency` in **frontend Zustand state only**, while preserving `originalAssetId`.
  4. **Explicit Save-Only Persistence:** Accepting an AI variant does **not** automatically overwrite `surface_designs` in PostgreSQL; `surface_designs` is updated only when the user explicitly saves via `PUT /api/v1/projects/{project_id}` (`validate`, `export`, and `quotes` never mutate `surface_designs`).
  5. When accepting an upscaled image, keep physical print dimensions (`widthCm`, `heightCm`), normalized position, and rotation **unchanged** unless the user explicitly resizes the artwork.
  6. `DesignEditor`, `GarmentViewer` (reacting to `surfaces[context.surface]`), and `QualityIndicator` (with recalculated conservative effective DPI) update immediately.
- **On Reject:** Discard the candidate preview from local component state; the surface continues using its previous artwork/variant, and the original upload remains untouched. **Rejecting a candidate never calls `DELETE /api/v1/artworks/{artwork_id}`** (which is disabled in the initial prototype with `409 Conflict`, `ARTWORK_DELETION_DISABLED`, to protect undo/redo sessions and lineage integrity).

### 5.7 Project Saving, Retrieval, and Soft Archival (`FR10`, `FR11`)

- **Save (`PUT /api/v1/projects/{project_id}`):** From `Header`, the frontend sends the serialized Zustand design state—optional `garment_id` (to explicitly re-anchor the mutable project to another immutable catalog garment calibration when the user switched garment size), project `name`, `garment_color`, and explicit configuration for **all four surfaces** (`front`, `back`, `left_sleeve`, `right_sleeve`, each either a placement referencing an immutable `artworks.id` or `null`). Changing `project.garment_id` on save never mutates any `garments` calibration row or any historical `quote_requests.design_snapshot`. **Frontend-only 3D viewer preferences (`lighting_mode`, `turntable_speed`) are excluded from the save payload initially.** Saves are **serialized per project** on the client and tagged with `localRevision` so a late response from an older save cannot falsely clear `hasUnsavedChanges` after newer local edits. On the backend, the **Project Management Service** enforces auth/authz/ownership, rejects archived projects with `409 Conflict` (`PROJECT_ARCHIVED`), validates coordinates/dimensions/rotation/project-scoped artwork references, transitions `draft` → `saved` (or updates `saved`), and commits atomically in PostgreSQL:
  - *Confirmed commit:* Update persisted metadata and clear `hasUnsavedChanges` only if `localRevision` has not advanced.
  - *Confirmed validation/rollback error:* Preserve unsaved Zustand state and surface structured feedback (`NFR-R2`).
  - *Uncertain network/timeout outcome:* **Do not assume the backend rolled back**—preserve unsaved Zustand state, inform the user, and reconcile authoritative state via `GET /api/v1/projects/{project_id}` before retrying.
- **List & Retrieve (`GET /api/v1/projects`, `GET /api/v1/projects/{project_id}`):** Normal project listings default to `status = 'saved'` and exclude `archived` projects. After auth/authz/ownership checks, `GET /api/v1/projects/{project_id}` returns `404 Not Found` for an archived project (never disclosing archived existence to unauthorized callers). Loading an active project hydrates Zustand, updates `projectId`, `status`, and `localRevision`, **resets undo/redo history** (`past = []`, `future = []`), invalidates any in-flight async operations from the prior project, and triggers `DesignEditor`, `PrintControls`, `QualityIndicator`, and `GarmentViewer` to render all restored surfaces.
- **Soft Archival (`DELETE /api/v1/projects/{project_id}`):** Soft archival is the initial project deletion strategy (`docs/API.md`, `docs/DATABASE.md`). After auth/authz/ownership checks, deleting a `draft` or `saved` project sets `status = 'archived'` and returns `204 No Content`; repeating `DELETE` on an already archived project is harmless and returns `204 No Content`. Archival preserves original uploads, processed variants, `surface_designs`, garment calibration immutability, and submitted quotations; blocks subsequent `PUT`, artwork uploads, AI processing, `validate`, `export`, and `quotes` with `409 Conflict` (`PROJECT_ARCHIVED`); hides the project from normal listings and returns `404 Not Found` on `GET /projects/{project_id}`; and retains authorized retrieval of `GET /quotes/{quote_id}`, `GET /artworks/{artwork_id}`, and `GET /artworks/{artwork_id}/file`.

### 5.8 Design Export (`FR12`)

1. The user triggers export from `Header`.
2. The frontend sends `POST /api/v1/projects/{project_id}/export` referencing the non-archived backend project and optional live design configuration (never mutating `projects` or `surface_designs`). Archived projects return `409 Conflict` (`PROJECT_ARCHIVED`) after auth/authz/ownership checks.
3. Backend **Print Validation Service** and **Image Processing Service** validate placement data and generate the export deliverable.
4. **Provisional Delivery Strategy:** For small synchronous exports (`200 OK`), FastAPI may stream the controlled binary response directly without requiring persisted export storage; if persisted/asynchronous export (`202 Accepted` + job polling) is selected, the **File Storage Service** stores the artifact under **exported designs** with an authorized download flow.
5. *(Note: Exact export formats, 3D export generation strategy—e.g., client-captured WebGL views vs. server-side rendering vs. 2D composited mockups/print assets—and the asynchronous export artifact download delivery contract remain unresolved technical decisions; see Section 10.3.)*

### 5.9 Quotation Submission (`FR13`)

1. The user completes customer requirements in `QuoteForm` and submits.
2. An existing non-archived backend project is required (`409 PROJECT_ARCHIVED` if archived). The frontend sends customer details, quantity, and the current design configuration (including **unsaved edits**, and **provisionally allowing blank-garment quotations with all four surfaces set to `null`** pending stakeholder confirmation) via `POST /api/v1/projects/{project_id}/quotes` (supporting `Idempotency-Key`; backend persistence/retention remains unresolved—see Section 8.2).
3. The **Quotation Service** validates all inputs (`NFR-S1`), **ignores any client-supplied validation claims**, runs authoritative validation via the **Print Validation Service** (explicitly representing empty surfaces as `null` without inventing artwork DPI or printable-area warnings), embeds immutable garment calibration (protecting that calibration version even when submitted from an unsaved backend `draft`), and persists an immutable `design_snapshot` in PostgreSQL `quote_requests` **without mutating `projects` or `surface_designs`**.
4. Customer quotations and their referenced artwork assets remain protected under access control (`NFR-S5`) and remain accessible to authorized callers even if the source project is subsequently edited or soft-archived.

---

## 6. Storage Architecture

Storage is separated between **structured relational metadata** in PostgreSQL and **binary files** in backend-managed file storage (`A5`).

### 6.1 Structured Metadata (PostgreSQL + SQLAlchemy + Alembic)

Aligned with `docs/DATABASE.md` (Version 1.0), PostgreSQL stores relational records across **five core tables** without embedding raw image binaries:

- **Five Core Relational Tables (Approved v1.0 Baseline):**
  1. **`garments`:** Garment catalog and versioned physical calibration records (`name`, `size`, `calibration_version`, 3D model reference, nullable per-surface calibration metadata; initially T-shirt size M, `C1`, `C2`). Once a calibration row is referenced by any `saved` project, any `archived` previously saved project, or any submitted `quote_requests.design_snapshot` (including quotations submitted from unsaved backend `draft` projects), its physical calibration metadata must remain immutable; calibration changes create a new `calibration_version` revision rather than mutating historical calibration.
  2. **`projects`:** Backend project lifecycle records with `status IN ('draft', 'saved', 'archived')`, `garment_id`, `garment_color`, `name`, and timestamps (`FR05`, `FR10`). 3D viewer preferences (`lighting_mode`, `turntable_speed`) are intentionally kept frontend-only initially.
  3. **`artworks`:** Unified immutable table for all original uploads (`original`) and separate AI-derived variants (`background_removed`, `enhanced`), storing `project_id`, self-referencing `parent_artwork_id` lineage, server-generated relative `storage_key`, authoritative pixel dimensions, and pixel-level `has_transparency` (`FR02`, `FR08`, `FR09`).
  4. **`surface_designs`:** Independent persisted placement state per surface (`front`, `back`, `left_sleeve`, `right_sleeve`, `UNIQUE (project_id, surface)`) referencing a same-project `artworks.id` via composite project-scoped FK, storing unclamped normalized `(x, y)`, post-rounding `NUMERIC(8, 2)` physical dimensions (`width_cm`, `height_cm`), `[0.0, 360.0)` clockwise rotation, and `locked` (`FR03`, `FR04`, `FR06`).
  5. **`quote_requests`:** Customer quotation records linked to `projects`, storing customer contact/requirement fields, authoritative immutable `design_snapshot` JSONB (including empty `null` surfaces for provisional blank-garment quotes), and server-managed quotation status (`FR13`).
- **Deferred / Future Persistence Extensions *(Outside the Five Core Tables)*:**
  - **Ownership and access-control metadata** (mandatory before shared or network-exposed deployment, `NFR-S5`, `A7`).
  - **`Idempotency-Key` persistence and retention storage** (must be resolved before backend duplicate-submission protection on `POST /projects` and `POST /projects/{project_id}/quotes` can be considered implemented and verified).
  - **Persistent background job records** (tracking asynchronous AI processing/export state when transitioning beyond synchronous feasibility tests).
  - **Persisted export records** (only if persisted/asynchronous export storage is finalized over direct synchronous streaming).
  - **Persisted viewer preferences** (if saving lighting/turntable settings per project is later requested).
  - **Multi-client optimistic concurrency fields** (e.g., `version` / `ETag`, deferred while single-user serialized per-project saves are used initially).

*(Full table definitions, composite FKs, CHECK constraints, indexes, and Alembic migration guidance are specified in `docs/DATABASE.md`, `NFR-M2`.)*

### 6.2 Binary Asset Storage (Backend-Managed File Storage)

Binary assets are organized into four asset categories managed exclusively through the **File Storage Service** using opaque server-generated relative **`storage_key`** values (never exposed in API responses) canonicalized and contained strictly within the configured storage root:

| Asset Category | Mutability | Purpose |
| :--- | :--- | :--- |
| **Original uploads** | Immutable (`C3`, `NFR-R1`) | Preserves every user-uploaded image exactly as received. |
| **Background-removed images** | Immutable derived variant | Stores transparent PNG outputs produced by `rembg`. |
| **Enhanced images** | Immutable derived variant | Stores upscaled outputs produced by Real-ESRGAN (preserving transparency where applicable). |
| **Exported designs** *(provisional)* | Generated artifact | Stores generated design export files only if persisted/asynchronous export storage is selected (direct synchronous streaming may bypass persisted storage). |

**Initial Prototype Proposal & Ignored Runtime Directories:** Use backend-managed **local file storage** organized by category outside publicly served web roots, accessed only through authorized backend routes (`NFR-S4`, `NFR-S5`). Provisional local ignored paths aligned with `.gitignore` include `/backend/storage/` and `/storage/` for binary assets (alongside provisional `/backend/pgdata/`, `/backend/backups/`, `/backend/runtime/` for local database runtime files and `/backend/ai_models/`, `/backend/.cache/` for downloaded AI weights/caches—subject to review when paths are finalized). Encapsulating storage behind the **File Storage Service** keeps future migration to cloud/object storage isolated from domain services if deployment requirements evolve (`A8`).

### 6.3 Storage and Database Consistency and Failure Recovery

Because **PostgreSQL transactions do not automatically roll back filesystem operations**, the backend applies explicit write-ordering, cleanup, and conservative retention rules aligned with `docs/DATABASE.md` §6.4:

1. **Isolated Temp Staging & Failed File Writes:** Write incoming or generated binaries to an isolated temporary staging location inside the storage root, validate completely, and atomically promote/rename to the final `storage_key` before committing PostgreSQL metadata. If staging or validation fails, abort without committing a DB record, remove any partial temp file, and return a structured error.
2. **Confirmed Database Rollback (After File Promotion):** If PostgreSQL explicitly rejects or rolls back the metadata transaction after a new file has been promoted, execute immediate compensating cleanup in the **File Storage Service** to remove the newly written uncommitted file and log any cleanup error for reconciliation.
3. **Uncertain Database Commit Outcomes:** If a connection drop, timeout, or crash occurs *after* issuing `COMMIT` so the backend cannot confirm whether PostgreSQL committed or rolled back, **never blindly delete the promoted file**. Leave the promoted file intact until administrative/reconciliation inspection confirms DB state, avoiding data loss if the commit actually succeeded.
4. **Conservative Retention & Disabled Initial Artwork Deletion:** `DELETE /api/v1/artworks/{artwork_id}` is **disabled in the initial prototype** (`409 Conflict`, `ARTWORK_DELETION_DISABLED`) to prevent broken undo/redo history or broken quotation/lineage references. Any future reconciliation/orphan-cleanup sweep must cross-check storage keys against committed PostgreSQL records and **never delete committed original uploaded assets** (`C3`, `NFR-R1`), artworks referenced by `surface_designs` or `quote_requests`, or recent variants needed by active undo/redo sessions.

---

## 7. AI Processing Architecture

AI image processing executes on the Python backend using **`rembg`** (background removal, `FR08`) and **Real-ESRGAN** (image upscaling, `FR09`), supported by **Pillow** and **OpenCV** for format verification, alpha-channel preservation, and image pre/post-processing.

> **Compatibility & Hardware Notice (`C6`, `C7`, `A4`):** Compatibility of `rembg` and Real-ESRGAN with the target Python environment, dependency versions, and available CPU/GPU hardware has **not** yet been verified. Dedicated compatibility and hardware testing is required before finalizing integration. Downloaded AI model weights and runtime caches must be stored in designated ignored local directories (provisionally `/backend/ai_models/` and `/backend/.cache/` in `.gitignore`, subject to review when paths are finalized).

### 7.1 Phased Execution Strategy

1. **Initial Technical Feasibility Testing (Synchronous Backend Execution):**
   - Initially, synchronous FastAPI endpoints (offloaded from the main async event loop and protected by **bounded inference concurrency**—e.g., a concurrency semaphore or bounded worker pool—plus configurable input/output pixel and byte limits) may be used to test `rembg` and Real-ESRGAN installation, memory usage, alpha-channel preservation, and output quality with minimal operational overhead.
2. **Target Non-Blocking Architecture (Background Jobs):**
   - Because AI operations can be long-running and resource-intensive, production-ready prototype behavior should evolve to **background jobs** (`202 Accepted`) with processing status tracking (`queued`, `processing`, `completed`, `failed`), bounded worker concurrency, timeout/failure handling, and non-blocking frontend UI (`NFR-P2`, `NFR-R2`). *(Persisting job records in PostgreSQL remains a deferred extension outside the five core tables.)*

### 7.2 Processing Integrity and Asynchronous Safety

- **Explicit `AIOperationContext` & Active-Surface Independence:** Every AI request carries an **`AIOperationContext`** (`project_id`, originating `surface`, `source_artwork_id`, `operation_id`). Staleness checks validate `surfaces[context.surface]` alongside `projectId`, non-archived status, originating `source_artwork_id`, and superseding operations—**switching `activeSurface` alone never invalidates an in-flight AI operation**. Stale results are ignored safely if the project changed or was archived, the originating surface's artwork was replaced, or a newer operation superseded it.
- **Strict Source Eligibility & Non-Destructive Lineage:** Original uploads are never modified (`C3`, `NFR-R1`). Background removal accepts `processing_type = 'original'` sources only. AI upscaling accepts `processing_type` of `'original'` or `'background_removed'`—including an **unsaved accepted `background_removed` variant** held in frontend Zustand state prior to project save—preserving both the original/parent artwork and alpha transparency (`FR09`).
- **Explicit User Review, Save-Only Persistence & Stable Physical Size:** Results always require user review via preview (`FR08`) or before/after comparison (`FR09`) with **Accept / Reject** controls (`NFR-U3`). Accepting updates frontend Zustand state only (`surface_designs` in PostgreSQL is updated only on explicit `PUT /api/v1/projects/{project_id}`), keeps physical print dimensions (cm) unchanged on upscaling unless the user explicitly resizes, recalculates conservative effective DPI, and clearly distinguishes increased pixel resolution from recovery of actual image detail (`C5`). Rejecting discards local preview state and never invokes artwork deletion (`409 ARTWORK_DELETION_DISABLED`).

---

## 8. Security and Reliability

### 8.1 Security Controls

- **Loopback-Only Isolated Local Development:** During isolated single-user development, bind local backend servers strictly to loopback interfaces (`127.0.0.1` / `localhost`, never `0.0.0.0`).
- **Mandatory Pre-Exposure Authorization Gate (`NFR-S5`, `A7`):** Server-side authentication and authorization must be designed, implemented, and tested before exposing the application to other users or networks. **UUIDs, project-scoped foreign keys, CORS headers, and frontend UI checks are NOT authentication or authorization mechanisms.**
- **Authorization Before Archival Handling:** Authentication, authorization, and project ownership checks must always run before project-status checks; archived-project `404`/`409` responses must never bypass access checks or disclose archived-project existence to unauthorized callers.
- **Strict Backend Input & Upload Hardening (`NFR-S1`):** All JSON payloads are validated via FastAPI/Pydantic schemas (rejecting `NaN`/`±Infinity` and enforcing post-rounding dimension bounds). Uploaded files undergo server-side magic-byte and Pillow decode verification accepting static `PNG`, `JPEG`, and static `WebP` only, rejecting animated/multi-frame images, enforcing configurable decompression-bomb and decoded pixel caps, applying consistent EXIF orientation handling while preserving original bytes immutably, and enforcing AI output pixel/byte caps.
- **Environment-Based Secret Management (`NFR-S2`):** Database credentials, storage paths, and configuration secrets are loaded solely from environment variables and excluded from source control.
- **Safe Data, Storage-Root Containment & Conservative Caching (`NFR-S3`, `NFR-S4`):** Database queries use parameterized SQLAlchemy operations. The **File Storage Service** uses opaque server-generated relative `storage_key`s (never exposed to clients) canonicalized and contained strictly within the storage root outside public web roots, serving private binary assets with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`.
- **Restricted CORS & Quotation Privacy (`NFR-S5`):** Restrict CORS to explicit environment-configured frontend origins (never combining `*` with credentials). Protect customer contact details, requirements, and immutable `design_snapshot` payloads in quotation submissions against unauthorized access or unnecessary logging.
- **Open Authorization Design (`A7`):** The exact authentication and authorization mechanism (e.g., user accounts with session/JWT tokens, project access tokens, or administrative role checks for quotations) remains an unresolved decision that must be completed before shared deployment.

### 8.2 Reliability Controls

- **Error Handling (`NFR-R2`):** Structured FastAPI error responses (`{ "error": { "code", "message", "details" } }`) and frontend error boundaries handle invalid uploads, network errors, validation errors, and AI processing failures gracefully without crashing, leaking internal paths/`storage_key`s, or discarding unsaved design state.
- **Asynchronous Operation Safety:** Explicit `UploadContext` vs. `AIOperationContext` correlation with active-surface independence prevents race conditions and stale async responses from overwriting unrelated surfaces, replaced artwork, or newly loaded/archived projects.
- **Original Asset Preservation, Soft Archival & Disabled Initial Artwork Deletion (`C3`, `NFR-R1`):** Original uploads are immutable across editing, AI processing, rejection flows, soft archival (`status = 'archived'`), and failure-recovery cleanups. `DELETE /api/v1/artworks/{artwork_id}` remains disabled (`409 Conflict`, `ARTWORK_DELETION_DISABLED`) in the initial prototype.
- **Consistent Persistence, Save Serialization & Uncertain Outcome Handling (`NFR-R3`):** Atomic SQLAlchemy transactions, serialized per-project client saves with `localRevision` staleness checks, isolated temp staging, confirmed-rollback cleanup, and preserving promoted files/unsaved client state on uncertain commit/network outcomes (reconciling via `GET`) prevent partial saves and data loss (Section 6.3).
- **Idempotency & Concurrency:** `POST /api/v1/projects` and `POST /api/v1/projects/{project_id}/quotes` specify `Idempotency-Key` semantics (same key + equivalent payload returns original result; same key + different payload returns `409 Conflict`). **Backend idempotency persistence and retention policy remain unresolved and must be finalized before duplicate-submission protection on those endpoints can be considered implemented and verified.** Multi-client optimistic concurrency is deferred initially while single-user serialized per-project saves are used.
- **Bounded AI Resource Usage:** Blocking AI inference is offloaded from the async event loop with bounded concurrency and output resource caps to prevent CPU/GPU/RAM exhaustion.

---

## 9. Architecture Diagrams

### 9.1 High-Level System Architecture

```mermaid
flowchart TD
    subgraph Presentation["Presentation Layer (Browser)"]
        UI["React + TypeScript + Tailwind CSS UI"]
        Editor2D["2D DesignEditor"]
        Viewer3D["3D GarmentViewer (Three.js / R3F)"]
        Store["Zustand Design Store"]
        APIClient["REST API Client"]

        UI <--> Store
        Editor2D <--> Store
        Viewer3D <--> Store
        UI --> APIClient
    end

    subgraph Application["Application Layer (Python / FastAPI)"]
        Router["REST API Routers and Validation"]
        ProjSvc["Project Management Service"]
        ValSvc["Print Validation Service"]
        ImgSvc["Image Processing Service (Pillow / OpenCV)"]
        BgSvc["Background Removal Service (rembg)"]
        EnhSvc["Image Enhancement Service (Real-ESRGAN)"]
        QuoteSvc["Quotation Service"]
        FileSvc["File Storage Service"]

        Router --> ProjSvc
        Router --> ValSvc
        Router --> ImgSvc
        Router --> BgSvc
        Router --> EnhSvc
        Router --> QuoteSvc

        ProjSvc --> ValSvc
        QuoteSvc --> ValSvc
        BgSvc --> ImgSvc
        EnhSvc --> ImgSvc
        ImgSvc --> FileSvc
        BgSvc --> FileSvc
        EnhSvc --> FileSvc
    end

    subgraph Data["Data Layer"]
        ORM["SQLAlchemy ORM + Alembic Migrations"]
        DB[("PostgreSQL (Structured Metadata)")]
        Storage[("Backend-Managed File Storage (Binary Assets)")]

        ORM --> DB
    end

    APIClient <-->|"HTTP/JSON + Multipart REST API (/api/v1)"| Router
    ProjSvc --> ORM
    QuoteSvc --> ORM
    BgSvc --> ORM
    EnhSvc --> ORM
    ImgSvc --> ORM
    FileSvc --> Storage
```

### 9.2 Frontend Component Relationships

```mermaid
flowchart TD
    App["App Shell"]
    Header["Header (Projects, Undo/Redo, Export, Quote)"]
    SurfaceSel["SurfaceSelector (Front / Back / L-Sleeve / R-Sleeve)"]
    Viewer3D["GarmentViewer (3D Preview - All 4 Surfaces)"]
    Editor2D["DesignEditor (2D Canvas - Active Surface)"]
    PreviewCtrl["PreviewControls (Studio/Cinematic & Turntable)"]
    ColorPick["ColorPicker (Garment Colour)"]
    Uploader["ArtworkUploader"]
    BgRem["BackgroundRemover"]
    Enhancer["ImageEnhancer"]
    PrintCtrl["PrintControls (cm, Collar Offset, Rotation, Lock)"]
    Quality["QualityIndicator (Conservative DPI & Out-of-Bounds)"]
    Quote["QuoteForm"]

    Store[("Zustand Shared Design Store")]
    Derived["Derived Selectors (DPI, Warnings, Reference Offsets)"]
    API["REST API Client"]

    App --> Header
    App --> SurfaceSel
    App --> Viewer3D
    App --> Editor2D
    App --> PreviewCtrl
    App --> ColorPick
    App --> Uploader
    App --> BgRem
    App --> Enhancer
    App --> PrintCtrl
    App --> Quality
    App --> Quote

    Header <--> Store
    SurfaceSel <--> Store
    Viewer3D <--> Store
    Editor2D <--> Store
    PreviewCtrl <--> Store
    ColorPick <--> Store
    Uploader <--> Store
    BgRem <--> Store
    Enhancer <--> Store
    PrintCtrl <--> Store

    Store --> Derived
    Derived --> Quality
    Derived --> PrintCtrl

    Header --> API
    Uploader --> API
    BgRem --> API
    Enhancer --> API
    Quote --> API
    Quote -.->|"Reads design snapshot"| Store
```

### 9.3 2D and 3D Synchronization Data Flow

```mermaid
sequenceDiagram
    participant User
    participant Editor as DesignEditor / PrintControls
    participant Store as Zustand Design Store
    participant Selectors as Derived Print Selectors
    participant Quality as QualityIndicator
    participant Viewer as GarmentViewer (Three.js / R3F)

    User->>Editor: Start drag, resize, or rotation gesture (when unlocked)
    Editor->>Editor: Capture pre-change design state snapshot
    loop Continuous pointer interaction (client memory only, no backend API call)
        User->>Editor: Move / resize / rotate artwork
        Editor->>Store: Update surface normalized (x, y), widthCm, heightCm, rotation
        Store-->>Selectors: Recompute horizontal/vertical/min DPI, warnings, collar offset
        Selectors-->>Quality: Update conservative effective DPI and out-of-bounds %
        Selectors-->>Editor: Update cm dimensions and reference measurements
        Store-->>Viewer: Notify changed surface state (reacts to any surface change)
        Viewer->>Viewer: Update UV-mapped surface texture on 3D T-shirt in real time
    end
    User->>Editor: Complete gesture (pointerUp / commit)
    Editor->>Store: Push single pre-change snapshot to past and clear redo stack
```

### 9.4 AI Image Processing Workflow

```mermaid
sequenceDiagram
    participant User
    participant AIComp as BackgroundRemover / ImageEnhancer
    participant API as FastAPI AI Endpoint
    participant AISvc as Background Removal / Enhancement Service
    participant Storage as File Storage Service
    participant DB as PostgreSQL
    participant Store as Zustand Design Store

    User->>AIComp: Request background removal (original) or upscaling (original or bg-removed variant)
    AIComp->>AIComp: Capture AIOperationContext (project_id, surface, source_artwork_id, operation_id)
    AIComp->>API: POST /api/v1/artworks/{source_artwork_id}/(remove-background|upscale)
    Note over AIComp: Non-blocking UI status (sync initially; 202 async job + polling in target)
    API->>AISvc: Enforce authz, verify non-archived project (409 if archived) & valid source type
    AISvc->>Storage: Read preserved original or background_removed source via storage_key
    AISvc->>AISvc: Run rembg or Real-ESRGAN (bounded concurrency, output caps, preserve alpha)
    AISvc->>Storage: Stage in temp, validate & promote to separate variant storage_key (original untouched)
    AISvc->>DB: Commit immutable artworks row (cleanup file on confirmed rollback; keep on uncertain commit)
    AISvc-->>API: Return artwork_id, preview URL, pixels, has_transparency
    API-->>AIComp: Return candidate result

    AIComp->>AIComp: Verify AIOperationContext against project_id, non-archived & surfaces[originating_surface]
    Note over AIComp: Switching activeSurface alone does NOT invalidate operation
    alt Context invalidated (project changed/archived, surface artwork replaced, or op superseded)
        AIComp->>AIComp: Discard stale result safely without modifying current state
    else Originating surface still valid
        AIComp->>User: Show preview or before/after comparison + recalculated DPI (resolution vs detail notice)
        alt User clicks Accept
            User->>AIComp: Accept processed variant
            AIComp->>Store: Push pre-accept snapshot to past, clear redo stack
            AIComp->>Store: Update surfaces[originating_surface] activeVariantId & pixels in frontend state only (keep cm unchanged)
            Note over Store: Original preserved; surface_designs persisted only on explicit PUT /projects/{id}
        else User clicks Reject
            User->>AIComp: Reject processed variant
            AIComp->>AIComp: Discard local candidate preview (do NOT call DELETE /artworks/{id}; original unchanged)
        end
    end
```

---

## 10. Engineering Assumptions and Open Decisions

To maintain full traceability with `docs/SRS.md` (Version 1.0), agreed requirements, proposed architectural choices, and unresolved technical decisions are clearly separated below.

### 10.1 Agreed Requirements Baseline (From `docs/SRS.md` v1.0)

- **Functional requirements (`FR01`–`FR13`):** Interactive 3D garment visualization with rotation/zoom (`FR01`); artwork upload for transparent PNGs and ordinary images preserving originals (`FR02`); independent customization of front, back, left sleeve, and right sleeve (`FR03`); interactive 2D artwork editor synchronized in real time with the 3D garment preview supporting position, resize, rotation, and locking (`FR04`); garment colour selection, Studio/Cinematic lighting modes, and Off/Slow/Normal/Fast turntable settings (`FR05`); physical print dimensions in centimetres and placement measurements relative to the collar or appropriate reference points using size M (`FR06`); effective DPI calculation, low-resolution warnings, and out-of-bounds artwork percentage (`FR07`); AI background removal with transparent PNG output, original preservation, preview, and accept/reject controls (`FR08`); AI image upscaling with original preservation, transparency preservation, before/after comparison, accept/reject controls, effective DPI recalculation, and clear distinction between increased pixel resolution and actual detail recovery (`FR09`); project management (`FR10`); undo/redo (`FR11`); design export (`FR12`); and quotation requests (`FR13`).
- **Non-functional & constraint baseline (`NFR-*`, `C1`–`C7`):** T-shirt initial focus (`C1`), size M reference (`C2`), original upload preservation (`C3`, `NFR-R1`), responsive frontend interaction (`C4`, `NFR-P1`), non-blocking backend AI processing (`NFR-P2`), AI upscaling detail limitation (`C5`), AI compatibility/hardware testing (`C6`), technology feasibility (`C7`), and protection against unauthorized access to saved projects, artwork files, and customer quotation information (`NFR-S5`).

### 10.2 Proposed Architecture (Aligned v1.0 Baseline — Subject to Feasibility Testing)

- Three-layer client–server split communicating via versioned `/api/v1` REST APIs (19 proposed endpoints in `docs/API.md`).
- **12 modular frontend components** (defined in Section 2.1) sharing a single Zustand store with frontend-only viewer preferences initially, unclamped normalized surface coordinates (top-left origin, center artwork anchor), 2-decimal `ROUND_HALF_UP` physical dimensions validated post-rounding (`0.01..999999.99` cm), clockwise `[0.0, 360.0)` rotation, deterministic undo/redo semantics, pure client-side derived selectors, and explicit `UploadContext` vs. `AIOperationContext` active-surface-independent async correlation.
- **7 separated backend services** layered into API Routes, Services, Models, and Persistence/Storage.
- **5 core PostgreSQL tables** (`garments`, `projects`, `artworks`, `surface_designs`, `quote_requests`) with backend `draft`/`saved`/`archived` soft-archival lifecycle, unified immutable `artworks`, disabled initial `DELETE /artworks/{artwork_id}` (`409 ARTWORK_DELETION_DISABLED`), and local backend-managed file storage with isolated temp staging, confirmed-rollback cleanup, and uncertain-commit preservation.
- Conservative effective DPI computed from unrounded horizontal/vertical DPI using normalized cm dimensions (`min(horizontal_dpi, vertical_dpi)`), unrounded threshold comparisons, and 2-decimal `ROUND_HALF_UP` response/presentation rounding, shared consistently across frontend and backend.
- Phased AI execution moving from bounded-concurrency synchronous feasibility testing to asynchronous background jobs.

### 10.3 Engineering Assumptions and Unresolved Technical & Business Decisions

| Topic | Classification | Details & Resolution Trigger |
| :--- | :--- | :--- |
| **3D Model Availability (`A3`)** | Unresolved technical decision | Whether the initial 3D T-shirt asset is authored in-house or sourced externally, and verifying geometry weight for responsive WebGL rendering (`A2`). |
| **UV Mapping (`A3`)** | Unresolved technical decision | Ensuring the 3D T-shirt mesh provides clean, low-distortion, separable UV islands for front, back, left sleeve, and right sleeve compatible with 2D-to-3D texture mapping. |
| **Physical Calibration & Coordinate Verification (`A6`)** | Unresolved technical decision | Calibrating proposed normalized coordinates, origin, anchor, and rotation conventions to size M real-world dimensions (cm); defining exact printable-area rectangles per surface; defining non-collar reference points (e.g., sleeves); and setting the low-resolution effective DPI warning threshold. *(Note: Garment calibration immutability across saved/archived projects and draft quotations is approved, using new `calibration_version` revisions instead of mutating protected history, while exact physical values remain unresolved.)* |
| **Transparent Pixels in Out-of-Bounds Calculation (`FR07`)** | Unresolved technical decision | Determining whether the percentage of artwork outside the printable area is calculated using the rotated image bounding box or using only non-transparent (opaque) pixels. |
| **AI Compatibility, Hardware & Job Queue (`C6`, `C7`, `A4`)** | Unresolved technical decision | Verifying Python dependency compatibility, memory usage, alpha-channel preservation, bounded concurrency sizing, and CPU/GPU requirements for `rembg` and Real-ESRGAN, and selecting the background job execution mechanism when evolving beyond synchronous feasibility testing. |
| **Export Formats, 3D Export Strategy & Async Delivery (`FR12`)** | Unresolved technical decision | Determining exact export package formats, 3D export rendering strategy (client-side WebGL capture vs. server-side rendering vs. 2D composited mockups), whether exports stream synchronously (`200 OK`) or persist asynchronously (`202 Accepted`), and the exact asynchronous export artifact download delivery contract. |
| **Access Control, Variant Retention & Archive Restoration/Purge (`NFR-S5`, `A7`)** | Unresolved technical decision | Selecting and implementing the authentication and authorization model before any shared/network-exposed deployment; defining retention/cleanup policies for unreferenced AI variants and orphaned storage files; and deciding whether archived projects can later be restored or purged (permanent deletion of quoted projects/assets remains prohibited). |
| **`Idempotency-Key` Persistence & Retention** | Unresolved technical decision *(mandatory before verifying idempotency)* | Selecting the persistence mechanism and retention policy for `Idempotency-Key` tracking on `POST /projects` and `POST /projects/{project_id}/quotes`. Must be resolved before affected endpoint idempotency contracts are considered implemented and verified; duplicate-submission protection must not be claimed operational merely because the header is documented. |
| **Multi-Client Optimistic Concurrency & Deferred Persistence Entities** | Deferred architectural extension | Multi-client optimistic concurrency (`version` / `ETag` — deferred while single-user serialized per-project saves are used initially), persistent job/export records, ownership/auth tables, and persisted viewer preferences remain outside the five core tables until explicitly approved. |
| **Blank-Garment Quotation Eligibility** | Provisional business decision *(pending stakeholder confirmation)* | Provisionally allows quotation submissions for plain coloured T-shirts with all four surface placements set to `null` (requiring an existing non-archived project, valid garment/colour, positive quantity, and customer info; explicitly storing `null` surfaces in `design_snapshot` without inventing DPI or printable-area warnings), subject to stakeholder confirmation. |
| **Single Artwork per Surface (`A1`)** | Provisional engineering scope assumption | Initial architecture assumes one artwork placement per garment surface as a provisional engineering scope assumption rather than a founder-specified requirement; state and persistence designs remain structured so multi-placement support can be added if required. |
| **Storage Deployment Target (`A5`, `A8`)** | Engineering assumption | Local backend-managed file storage is proposed for the initial internship prototype (provisionally `/backend/storage/` or `/storage/` in `.gitignore`), isolated behind the `File Storage Service` for future migration to cloud/object storage if deployment requirements change. |
