# T-Shirt Mockup and Customization Studio — System Acceptance Report

**Report Date:** 2026-12-13  
**Project Type:** Internship Prototype (Local Loopback Single-User Scope)  
**Approved Specification Baseline:** `docs/SRS.md` v1.0, `docs/ARCHITECTURE.md` v1.0, `docs/DATABASE.md` v1.0, `docs/API.md` v1.0, `docs/DEVELOPMENT_RULES.md` v1.0 *(all preserved unchanged at v1.0)*  
**Tested Baseline Commit:** `6084044b47ace6d39c23154e541f4e76d6662e56` (`main`, 11 commits) + Task 23 reliability fixes verified in this acceptance cycle

---

## 1. Test Environment

| Component | Verified Version / Configuration |
| :--- | :--- |
| **Operating System & Hardware** | Arch Linux x86_64, Intel Core i5-1135G7 (4 cores / 8 threads, Intel Iris Xe), ~15 GiB RAM, 0 B swap |
| **Database Server** | PostgreSQL `18.7` (isolated Conda prefix `backend/runtime/pg-env`, cluster `backend/pgdata`, `127.0.0.1:5432`, `scram-sha-256`, Alembic head `c4e8a91f2b30`) |
| **Backend Runtime** | Python `3.12.16` (`backend/.venv`), FastAPI `0.166.0`, Uvicorn `0.56.0`, SQLAlchemy `2.1.10`, `psycopg[binary]` `3.3.10`, Alembic `1.20.1`, Pillow `13.0.0`, `opencv-python-headless` `5.1.0.95`, NumPy `2.5.5` |
| **CPU AI Runtime** | `rembg[cpu]` `2.0.92`, `onnxruntime` `1.32.0` (`u2net.onnx`, Apache-2.0), `spandrel` `0.4.2`, `torch` `2.15.0+cpu`, `torchvision` `0.29.2+cpu` (`realesr-general-x4v3.pth`, BSD-3-Clause, `weights_only=True`) |
| **Frontend Runtime** | Node.js `v26.14.0`, React `19.3.1`, TypeScript `~7.0.2`, Vite `8.4.2`, Tailwind CSS `4.3.5`, Three.js `0.187.0`, `@react-three/fiber` `9.8.2`, Zustand `5.1.0`, `oxlint` `1.94.0` |
| **Test Isolation** | All destructive/integration/browser tests executed strictly against `tshirt_studio_test`, temporary storage roots, and synthetic fixtures (`tshirt_studio_dev` verified untouched: `1` seeded garment, `0` user rows) |

---

## 2. Functional Requirements Acceptance Matrix (`FR01`–`FR13`)

| ID | Requirement | Status | Verification Evidence (Automated vs. Browser/Manual) |
| :--- | :--- | :--- | :--- |
| **FR01** | Interactive 3D Garment Visualization | **PASS (Local Prototype)** | **Automated:** `studio.test.ts` verifies procedural 3D T-shirt meshes, finite coordinates/normals, and valid `[0, 1]` UV islands on all 4 print meshes. **Browser:** Verified `GarmentViewer` WebGL render, mouse drag orbit, wheel zoom, and camera presets (`http://127.0.0.1:5173`, `0` console errors). |
| **FR02** | Artwork Upload & Original Preservation | **PASS** | **Automated:** `test_storage_image_and_api.py` verifies PNG/JPEG/WebP signatures, EXIF orientation, pixel-level `has_transparency` (`alpha < 255`), corrupt/truncated/oversized/animated rejection, and byte-identical original preservation. **Browser:** Verified opaque PNG upload, unsupported GIF rejection (`upload-error-banner`) without losing existing artwork. |
| **FR03** | Independent 4-Surface Customization | **PASS** | **Automated:** `studio.test.ts` + `test_studio_persistence_and_validation.py` + `test_acceptance_and_security.py` verify isolated `front`, `back`, `left_sleeve`, `right_sleeve` state, textures, and DB rows. **Browser:** Verified independent artwork on all 4 surfaces across repeated surface switches. |
| **FR04** | Interactive 2D Editor & 3D Synchronization | **PASS** | **Automated:** `studio.test.ts` verifies single-gesture undo grouping, unclamped coordinates, rotation normalization, aspect-ratio lock, and placement lock. **Browser:** Verified pointer drag on `editor-artwork-box`, numeric cm/rotation controls, placement lock (`Locked` badge & disabled inputs), and live 2D/3D synchronization with zero per-frame API calls. |
| **FR05** | Garment Colour, Lighting & Turntable | **PASS** | **Browser:** Verified Charcoal swatch (`#1E293B`), Studio/Cinematic lighting toggle, and Off/Slow/Normal/Fast turntable buttons (`aria-pressed="true"`). Viewer preferences remain frontend-only per `DATABASE.md` §2.2. |
| **FR06** | Physical Print Dimensions & Reference Offsets | **PASS (Provisional Size M)** | **Automated:** `test_studio_persistence_and_validation.py` + `studio.test.ts` verify exact 2-decimal `ROUND_HALF_UP` parity, `[0.01, 999999.99]` post-rounding bounds, and collar/shoulder offsets. **Browser:** Verified `offset-top-cm` (`17.69 cm`), `offset-horizontal-cm` (`+0.00 cm`), and `Verify API` parity. |
| **FR07** | Print Quality & Rotated Boundary Validation | **PASS (Provisional Thresholds)** | **Automated:** Verifies unrounded `min(h_dpi, v_dpi)` threshold check (`149.995` warns despite rounding to `150.00`), rotated polygon clipping, and honest `null` outputs on uncalibrated garments. **Browser:** Verified low-DPI warning, rotated out-of-bounds warning (`35.35%`), and exact server validation match (`38.10 DPI · 35.35%`). |
| **FR08** | AI Background Removal | **PASS** | **Automated:** `test_ai_processing.py` verifies real CPU `rembg`/`u2net` transparent PNG generation, immutable `background_removed` child lineage, original preservation, and rollback/uncertain-commit safety. **Browser:** Verified real CPU BG removal with active-surface switch to Back while running, `Transparent PNG Verified` preview, Reject (kept `Original`), and Accept (`BG Removed`). |
| **FR09** | AI Image Upscaling | **PASS** | **Automated:** `test_ai_processing.py` verifies real CPU `Real-ESRGAN v3` 2× and 4× super-resolution on `original` and unsaved `background_removed` sources with alpha preservation and exact pixel scaling. **Browser:** Verified real 2× (`320×240` → `640×480`, DPI `38.10 → 76.20`) and 4× (`320×240` → `1280×960`, DPI `38.10 → 152.40`) previews, resolution-vs-detail notice (`C5`), unchanged physical cm, and Accept/Undo/Redo. |
| **FR10** | Project Management (Save, Load, Soft Archive) | **PASS** | **Automated:** `test_studio_persistence_and_validation.py` + `studio.test.ts` verify draft creation, atomic 4-surface `PUT`, stale-save `localRevision` protection, soft archival (`204`, `404` on `GET`, `409 PROJECT_ARCHIVED` on writes). **Browser:** Verified save (`Acceptance Verified Tee`), full reload & restore of all 4 surfaces + AI variant, and soft archival. |
| **FR11** | Undo and Redo | **PASS** | **Automated:** `studio.test.ts` verifies pre-change snapshots, single-gesture grouping, redo clearing on new edits, project-load history reset, and AI-accept undoability. **Browser:** Verified Undo/Redo reverting and restoring `AI Enhanced` ↔ `BG Removed`. |
| **FR12** | Design Export | **PASS (Provisional 2D Print Pack + Mockup Sheet)** | **Automated:** `test_quotes_export_and_idempotency.py` + `test_acceptance_and_security.py` verify 150 DPI & 300 DPI ZIP bundles, `mockup_sheet_png`, rotation/alpha/clipping, resource caps, temp cleanup, and non-mutation of saved projects. **Browser & On-Disk Inspection:** Verified downloaded 150 DPI ZIP (`614,640 B`, `1772×2362`/`591×591`), 300 DPI ZIP (`1,733,908 B`, `3543×4724`/`1181×1181`), and `1600×1200` visual mockup PNG. |
| **FR13** | Quotation Requests & Idempotency | **PASS (Local Prototype)** | **Automated:** `test_quotes_export_and_idempotency.py` + `test_acceptance_and_security.py` verify immutable `design_snapshot` JSONB, unsaved-design quotes without project mutation, blank-garment quotes, archival preservation, and durable PostgreSQL `Idempotency-Key` replay/conflict/concurrency/rollback/expiry. **Browser & DB Inspection:** Verified empty-form error handling, valid quote submission (`4cccd5de-a536-4718-9bf0-3eec1e4610b6`, `submitted`), and preserved PostgreSQL snapshot after project archival. |

---

## 3. Non-Functional Requirements Verification

| Category | IDs | Result | Evidence & Caveats |
| :--- | :--- | :--- | :--- |
| **Performance** | `NFR-P1`–`NFR-P3` | **PASS (Local CPU Scope)** | Responsive 2D/3D editing with zero per-drag API requests; off-loop bounded-concurrency AI inference (`AI_MAX_CONCURRENCY=1`); `GarmentViewer` now deduplicates in-flight image fetches and bounds decoded image cache via LRU eviction (D-07). Target async job queue (`202 Accepted` + `/jobs/{id}`) remains deferred to Phase 2. |
| **Usability** | `NFR-U1`–`NFR-U4` | **PASS** | Clear 4-surface controls, updated DPI/boundary feedback (D-03), before/after AI previews with `C5` detail notice, undo/redo, unsaved-change guards (including `beforeunload`, D-01), and `Escape` modal dismissal (D-08). |
| **Security** | `NFR-S1`–`NFR-S4` | **PASS (Local Scope)** | Strict Pydantic validation (`extra="forbid"` across request schemas), magic-byte + Pillow full-decode hardening, parameterized SQLAlchemy ORM queries, storage-root containment with symlink blocking, `X-Content-Type-Options: nosniff` + `Cache-Control: private, no-store`, strict loopback CORS, `0` npm vulnerabilities (`npm audit`), `pip check` clean, and least-privilege PostgreSQL runtime role verified on all 6 tables including `idempotency_keys`. |
| **Access Control** | `NFR-S5` | **DEFERRED GATE (Mandatory Before Exposure)** | Intentionally unimplemented during isolated local single-user development (`127.0.0.1` loopback only). **Must be implemented and tested before any multi-user or networked exposure.** |
| **Maintainability** | `NFR-M1`–`NFR-M3` | **PASS** | Clean layered backend services and frontend store/component architecture; Alembic migration history (`92dfcc045fd4` → `c4e8a91f2b30`) verified downgrade/upgrade/zero-drift (`alembic check`); v1.0 specs preserved intact and deviations explicitly recorded. |
| **Reliability** | `NFR-R1`–`NFR-R3` | **PASS** | Originals immutable across all operations; `DELETE /artworks/{id}` returns `409 ARTWORK_DELETION_DISABLED`; atomic 4-surface saves; confirmed-rollback cleanup vs. uncertain-commit file preservation; React `ErrorBoundary` added for WebGL/UI resilience (D-08); backend offline retry & uncertain-save reconciliation controls added (D-02). |

---

## 4. Defects Discovered and Corrected

| ID | Severity | Component(s) | Defect Found | Resolution & Verification |
| :--- | :--- | :--- | :--- | :--- |
| **D-01** | **High** | `frontend/src/App.tsx` | Refreshing or closing the browser tab with unsaved studio edits discarded changes without warning. | Added `beforeunload` event guard gated strictly on `hasUnsavedChanges === true`; verified clean reload once saved in live browser test. |
| **D-02** | **High** | `App.tsx`, `Header.tsx`, `useDesignStore.ts`, `projectWorkflow.ts` | No one-click retry on backend offline banner, no "Reload State" reconciliation control on uncertain saves (`API.md` §3), and external `409 PROJECT_ARCHIVED` errors did not transition store status to `'archived'`. | Added `Retry Connection` button on bootstrap warning, `Reload State` reconciliation button on `saveStatus === 'uncertain'`, and `markProjectArchived` store action wired across upload/save/AI/quote/export error handlers; verified in `studio.test.ts`. |
| **D-03** | **High** | `frontend/src/components/QualityIndicator.tsx` | Low-resolution warning contained stale pre-Task-21 text (`"AI image upscaling is planned for the next milestone"`), contradicting live FR09 UI. | Updated warning copy to reference **AI Resolution Enhance** with the `C5` resolution-vs-detail notice and dynamic threshold readout; verified in browser test. |
| **D-04** | **Medium** | `backend/app/services/image_processing_service.py` | Unsynchronized mutation of module-global `PIL.Image.MAX_IMAGE_PIXELS` across concurrent worker threads. | Serialized `Image.MAX_IMAGE_PIXELS` adjustment and decode bracket with `_PIL_LIMIT_LOCK`; verified with 8-thread concurrent validation test in `test_acceptance_and_security.py`. |
| **D-05** | **Medium** | `quotation_service.py`, `design_export_service.py` | Non-existent `artwork_id` returned `409 CROSS_PROJECT_ARTWORK` instead of `404 RESOURCE_NOT_FOUND` (inconsistent with `save_project` and `validate_project`). | Differentiated missing artwork (`404 RESOURCE_NOT_FOUND`) vs. cross-project artwork (`409 CROSS_PROJECT_ARTWORK`); verified across all 4 endpoints in `test_acceptance_and_security.py`. |
| **D-06** | **Medium** | `backend/app/services/design_export_service.py` | (a) `tempfile.mkstemp()` FD leaked if `mockup_sheet_png` failed size cap before `open(tmp_fd)`. (b) `_extract_surface_printable_cm` ignored `calibration_status == "uncalibrated"`. (c) Long/non-ASCII project names could overlap swatch or render tofu boxes in Pillow bitmap font. | Fixed FD ownership cleanup, respected `calibration_status == "uncalibrated"` with explicit `printable_area_source` and honest notice in `manifest.json`, and added ASCII-safe label truncation for mockup headers; verified in `test_acceptance_and_security.py`. |
| **D-07** | **Medium** | `frontend/src/components/GarmentViewer.tsx` | Unbounded `imageCacheRef` growth on repeated artwork swaps and duplicate `Image()` network fetches when transform edits occurred while an artwork was still loading. | Added `inFlightImagesRef` deduplication, bounded LRU eviction (`MAX_CACHED_ARTWORK_IMAGES = 16`, retaining active surfaces), `onerror` cleanup, and `useCallback` stability. |
| **D-08** | **Medium** | `ErrorBoundary.tsx`, `App.tsx`, `DesignEditor.tsx`, `QuoteModal.tsx`, `ExportModal.tsx`, `ProjectsModal.tsx` | Missing React `ErrorBoundary` around WebGL `GarmentViewer` (`ARCHITECTURE.md` §8.2), hardcoded `150 DPI` warning text, missing uncalibrated fallback label in `DesignEditor`/`ExportModal`, and no `Escape` close handler on modals. | Added `ErrorBoundary` wrapping `GarmentViewer`, dynamic threshold lookup, honest uncalibrated fallback indicators, and `Escape` modal dismissal when idle. |
| **D-09** | **Low** | `backend/app/main.py`, `schemas/project.py`, `DesignEditor.tsx` | `ProjectCreateRequest` lacked `extra="forbid"`, JSON endpoints lacked global `X-Content-Type-Options: nosniff`, and 2D pointer gestures did not pin originating surface. | Added `ConfigDict(extra="forbid")`, pure ASGI `SecurityHeadersMiddleware` (`X-Content-Type-Options: nosniff` without buffering streams), and surface-pinned `ActiveGesture` in `DesignEditor`. |
| **D-10** | **Low** | `frontend/src/App.tsx` | Multi-garment catalog switching existed in store (`selectGarment`) but had no selector UI when >1 garment exists. | Added conditional `<select data-testid="garment-selector">` when `garments.length > 1` (locked automatically once anchored to a backend `projectId`); verified store anchoring in `studio.test.ts`. |

*No unresolved Critical or High defects remain within the approved local prototype scope.*

---

## 5. Regression Test Evidence

All final regression checks were executed cleanly after all fixes:

| Check | Command / Scope | Outcome |
| :--- | :--- | :--- |
| **Backend Automated Suite** | `PYTHONPATH=backend backend/.venv/bin/python -s -m unittest discover -s backend/tests -v` (`test_acceptance_and_security.py`: 5, `test_ai_processing.py`: 3, `test_database_foundation.py`: 15, `test_quotes_export_and_idempotency.py`: 3, `test_storage_image_and_api.py`: 11, `test_studio_persistence_and_validation.py`: 4) | **41 / 41 PASSED** (`12.431s`, includes real CPU `u2net` + `Real-ESRGAN v3` smoke tests and Alembic downgrade/re-upgrade) |
| **Database Schema Drift** | `backend/.venv/bin/alembic -c backend/alembic.ini check` on `tshirt_studio_dev` | **PASS** (`c4e8a91f2b30 (head)`, `No new upgrade operations detected`) |
| **Python Dependency Health** | `backend/.venv/bin/python -s -m pip check` | **PASS** (`No broken requirements found`) |
| **Frontend Dependency Audit** | `npm --prefix frontend audit --json` | **PASS** (`0` vulnerabilities across `143` packages) |
| **Frontend Linter** | `npm --prefix frontend run lint` (`oxlint`) | **PASS** (`0 warnings, 0 errors` across `27` files) |
| **Frontend Unit Tests** | `npm --prefix frontend test` (`node --test tests/studio.test.ts`) | **7 / 7 PASSED** (`208ms`) |
| **Frontend TypeCheck & Build** | `npm --prefix frontend run build` (`tsc -b && vite build`) | **PASS** (`341ms–472ms`, bundle `1,276.09 kB` / `345.10 kB` gzip) |
| **Live Browser Acceptance** | Full 11-step E2E workflow on `http://127.0.0.1:5173` (isolated `tshirt_studio_test` + temp storage) | **11 / 11 STEPS PASSED** (`0` console errors, `0` page errors, `0` 5xx responses) |

**Unverified / Out-of-Scope Checks (Explicitly Distinguished):**
- Multi-user authentication/authorization (`401`/`403` enforcement under `NFR-S5`) — not yet implemented; mandatory gate before external exposure.
- Cross-browser/mobile-GPU compatibility testing (tested on headless Chromium WebGL on Linux x86_64 desktop viewport).
- Automated end-to-end simulation of mid-flight HTTP TCP connection drop during upload/save in browser (uncertain save state & file/DB rollback recovery are verified via automated backend/store unit tests, not live network-proxy fault injection).
- Long-soak multi-hour memory profiling under sustained load.

---

## 6. Performance & Resource Observations

Measured on Intel Core i5-1135G7 (CPU-only, 15 GiB RAM, 0 B swap) during the live browser acceptance run:

| Operation | Measured Latency | Notes |
| :--- | :--- | :--- |
| **Initial Studio Load (`API Ready` + Garment)** | `988 ms` | Includes WebGL 3D procedural T-shirt initialization + `/health` & `/garments` |
| **AI Background Removal (`u2net`, `320×240`)** | `2,343 ms` (cold) / `1,072 ms` (warm) | Session cached cleanly after first inference |
| **AI 2× Enhancement (`Real-ESRGAN v3`, `320×240` → `640×480`)** | `3,673 ms` (cold) | Includes initial Spandrel/PyTorch model load |
| **AI 4× Enhancement (`Real-ESRGAN v3`, `320×240` → `1280×960`)** | `1,590 ms` (warm) | Tiled CPU inference with alpha preservation |
| **Print Pack ZIP Export (`150 DPI`, 4 surfaces)** | `963 ms` (`614,640 bytes`) | Torso `1772×2362`, Sleeves `591×591` RGBA + `mockup_summary.png` |
| **Print Pack ZIP Export (`300 DPI`, 4 surfaces)** | `2,649 ms` (`1,733,908 bytes`) | Torso `3543×4724`, Sleeves `1181×1181` RGBA + `mockup_summary.png` |
| **Visual Mockup Sheet Export (`PNG`)** | `662 ms` (`80,734 bytes`) | `1600×1200` RGB 4-panel visual overview |
| **Peak Observed Backend RSS (Uvicorn + Both AI Models Loaded)** | `~1.72 GiB` (`1,802,316 KiB`) | Safe within 15 GiB RAM (0 B swap) under `AI_MAX_CONCURRENCY=1` |
| **Frontend Dev Server RSS (Vite)** | `~181 MiB` (`185,532 KiB`) | Stable across full session |

---

## 7. Accepted Prototype Limitations

1. **Provisional Size M Calibration:** Garment dimensions (`30×40 cm` front/back, `10×10 cm` sleeves), collar/shoulder offsets, and `150 DPI` warning threshold are provisional software-prototype estimates — explicitly labeled unverified for physical manufacturing.
2. **Procedural 3D T-Shirt Asset:** Uses an original procedural Three.js crew-neck T-shirt (`procedural://classic-crewneck-tshirt-m-v1`) rather than a photographed/sculpted commercial GLB; clean 4-surface UV mapping prioritized over photorealistic cloth wrinkles.
3. **Synchronous Phase-1 AI & Export Execution:** AI endpoints return `201 Created` synchronously off the event loop (`AI_MAX_CONCURRENCY=1`); `202 Accepted` + `GET /api/v1/jobs/{job_id}` persistent background workers remain a Phase-2 architectural evolution. Note that Python `asyncio.wait_for` timeout (`504`) cannot preemptively kill a running native ONNX/PyTorch thread.
4. **Local 2D Export Pack Scope:** Exports provide transparent 2D print-area PNG packs (`150`/`300 DPI`) and a 4-panel visual 2D mockup PNG rather than server-side headless 3D renders.
5. **No Automated Pricing or Outbound Email:** `POST /projects/{id}/quotes` records customer requirements and an immutable server-validated design snapshot in PostgreSQL without commercial price calculation or email delivery.
6. **Single Artwork per Surface (`A1`) & Single-User Concurrency:** Enforced via `UNIQUE (project_id, surface)` and client-side serialized saves; multi-layer placements and `ETag`/optimistic locking remain deferred.
7. **Frontend Production Bundle Size Notice:** Vite production bundle (`1,276 kB` raw / `345 kB` gzip) includes Three.js + React Three Fiber in a single chunk; lazy-splitting the 3D viewer is a post-acceptance optimization opportunity.

---

## 8. Outstanding Security & Deployment Gates

This prototype is **NOT approved for public internet or multi-user deployment** until the following mandatory gates are completed:

1. **Mandatory Pre-Exposure Authentication & Authorization (`NFR-S5`, `A7`):** Implement user identity, session/JWT verification, project/artwork/quotation ownership enforcement (`401`/`403` before archival checks), and admin quotation review roles.
2. **Transport & Infrastructure Hardening:** TLS/HTTPS termination, reverse proxy rate limiting, production secret management, and persistent non-local backup/storage strategy if deployed beyond localhost.
3. **Multi-Worker AI Queue Isolation:** Move CPU AI inference to a dedicated background worker process (`202 Accepted` + `processing_jobs`) before supporting concurrent multi-user traffic.
4. **Loopback Restriction Retained:** All local servers remain strictly bound to `127.0.0.1` (`PostgreSQL`, `Uvicorn`, `Vite`).

---

## 9. Final Local Prototype Acceptance Recommendation

**RECOMMENDATION: ACCEPTED FOR ISOLATED LOCAL INTERNSHIP PROTOTYPE DEMONSTRATION & DELIVERY.**

All 13 approved functional requirements (`FR01`–`FR13`) are implemented, independently audited against v1.0 specifications, and verified across automated backend tests (`41/41`), frontend tests (`7/7`), static analysis (`0` lint/type/audit errors), real CPU AI inference, on-disk 150/300 DPI export inspection, and live end-to-end browser testing (`11/11` steps, `0` console/page errors). All confirmed Critical and High defects discovered during acceptance testing have been resolved with regression tests. The application is ready for final UI polish (if desired) and internship prototype delivery, strictly under loopback-only local operation until the `NFR-S5` authentication/authorization gate is implemented.
