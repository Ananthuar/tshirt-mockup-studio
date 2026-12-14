# T-Shirt Mockup and Customization Studio — Final Project Summary

**Delivery Date:** December 14, 2026 *(completed ahead of the December 19, 2026 deadline)*  
**Project Type:** Internship Prototype Handover Summary  
**Specification Baseline:** Version 1.0 (`SRS.md`, `ARCHITECTURE.md`, `DATABASE.md`, `API.md`, `DEVELOPMENT_RULES.md`)

---

## 1. Project Background and Internship Objective

Custom apparel workflows typically separate 2D graphic placement, 3D visual previewing, print-resolution checking, image cleanup, and quote collection into disconnected tools. The objective of this internship project was to design, specify, implement, and verify an end-to-end **T-Shirt Mockup and Customization Studio** prototype—inspired functionally by [https://kwoh.space/mockup](https://kwoh.space/mockup)—that unifies real-time 2D/3D T-shirt customization, physical centimetre print validation, real local AI image preparation, PostgreSQL persistence, design export, and quotation request capture in a maintainable, well-tested full-stack codebase.

---

## 2. Requirements Traceability Matrix (`FR01`–`FR13`)

All 13 original functional requirements from [docs/SRS.md](SRS.md) are implemented and verified:

| Req ID | Requirement | Primary Implementation Files | Verification Evidence |
| :--- | :--- | :--- | :--- |
| **FR01** | Interactive 3D garment visualization (rotation & zoom) | `frontend/src/components/GarmentViewer.tsx`, `frontend/src/utils/tshirtGeometry.ts`, `frontend/src/utils/fabricMaterials.ts` | `frontend/tests/studio.test.ts` (3D mesh/UV & 12-pair spherical camera tests) + live browser orbit/zoom/preset verification |
| **FR02** | Artwork upload (transparent PNG & ordinary images; immutable originals) | `backend/app/api/artworks.py`, `backend/app/services/artwork_service.py`, `image_processing_service.py`, `file_storage_service.py`, `frontend/src/services/studioActions.ts` | `backend/tests/test_storage_image_and_api.py` (format, EXIF, alpha, caps, immutability, rollback cleanup) + browser upload & sample tests |
| **FR03** | Independent 4-surface customization (`front`, `back`, `left_sleeve`, `right_sleeve`) | `frontend/src/store/useDesignStore.ts`, `GarmentViewer.tsx`, `DesignEditor.tsx`, `backend/app/models/surface_design.py` | `frontend/tests/studio.test.ts` (surface isolation) + `backend/tests/test_studio_persistence_and_validation.py` + browser 4-surface tests |
| **FR04** | Interactive 2D artwork editor & real-time 3D sync (position, resize, rotate, lock) | `frontend/src/components/DesignEditor.tsx`, `frontend/src/store/useDesignStore.ts`, `GarmentViewer.tsx` | `frontend/tests/studio.test.ts` (quick actions, locks, nudge, planar coords) + live browser drag/resize/rotate/expand verification |
| **FR05** | Garment colour, Studio/Cinematic lighting, and Off/Slow/Normal/Fast turntable | `frontend/src/components/GarmentViewer.tsx`, `frontend/src/App.tsx`, `frontend/src/store/useDesignStore.ts` | Live browser verification across white, black, and coloured cotton variants, lighting modes, and turntable pause/resume on drag |
| **FR06** | Physical print dimensions (`cm`) & reference measurements (extended to `S`–`XXL`) | `frontend/src/utils/garmentCalibration.ts`, `garmentMeasurements.ts`, `backend/app/db/seed.py`, `print_validation_service.py` | `frontend/tests/studio.test.ts` (measurement accuracy & `S`–`XXL` size switching) + `test_studio_persistence_and_validation.py` |
| **FR07** | Effective DPI, low-resolution warnings & out-of-bounds percentage | `backend/app/services/print_validation_service.py`, `frontend/src/utils/printValidation.ts`, `frontend/src/App.tsx` | `frontend/tests/studio.test.ts` & `backend/tests/test_studio_persistence_and_validation.py` (`ROUND_HALF_UP`, unrounded threshold, Sutherland-Hodgman parity) |
| **FR08** | AI background removal (transparent PNG, immutable original, preview + accept/reject) | `backend/app/services/background_removal_service.py`, `ai_runtime.py`, `ai_model_manager.py`, `frontend/src/components/AIPreviewModal.tsx` | `backend/tests/test_ai_processing.py` (real `rembg` ONNX inference + safety) + live browser split-slider comparison (`docs/screenshots/07-ai-comparison.png`) |
| **FR09** | AI resolution enhancement (immutable original, alpha preserved, before/after DPI, disclaimer) | `backend/app/services/image_enhancement_service.py`, `ai_runtime.py`, `frontend/src/components/AIPreviewModal.tsx` | `backend/tests/test_ai_processing.py` (real `Real-ESRGAN v3` `2×`/`4×` + alpha preservation + EXIF) + `studio.test.ts` (AI correlation & DPI recalc) |
| **FR10** | Project management (draft, atomic save, list, load, soft archival) | `backend/app/api/projects.py`, `backend/app/services/project_service.py`, `frontend/src/components/ProjectsModal.tsx` | `backend/tests/test_studio_persistence_and_validation.py` + `test_storage_image_and_api.py` + live save/reload/archive checks |
| **FR11** | Undo and Redo | `frontend/src/store/useDesignStore.ts` | `frontend/tests/studio.test.ts` (single-gesture grouping across edits, AI acceptance, and size changes) + live browser verification |
| **FR12** | Design export (calibrated print ZIP & visual mockup sheet PNG) | `backend/app/api/exports.py`, `backend/app/services/design_export_service.py`, `frontend/src/components/ExportModal.tsx` | `backend/tests/test_quotes_export_and_idempotency.py` + `test_acceptance_and_security.py` + `test_studio_persistence_and_validation.py` (`150`/`300` DPI ZIP & mockup PNG) |
| **FR13** | Quotation requests (immutable validated snapshot & `Idempotency-Key` safety) | `backend/app/api/quotes.py`, `backend/app/services/quotation_service.py`, `idempotency_service.py`, `frontend/src/components/QuoteModal.tsx` | `backend/tests/test_quotes_export_and_idempotency.py` (snapshot immutability, blank quotes, replay/conflict `409`, archival retention) |

---

## 3. Additional Approved Enhancements Delivered Beyond Original Scope

Following iterative personal testing and founder feedback, five targeted refinement cycles were completed on top of `FR01`–`FR13`:
1. **Apple Liquid Glass-Inspired Light & Dark UI Redesign:** Frosted translucent workspace cards, refined neutral palette, crisp hairline borders, floating viewport toolbars, accessible contrast across both themes, and polished modals.
2. **Sculpted Thin-Shell Procedural 3D Cotton T-Shirt:** Replaced simple joined primitives with a Catmull-Clark subdivided thin-shell garment featuring a single welded ribbed crew-neck collar, natural oval sleeves, hollow folded cuffs and open bottom hem, continuous inward-facing cotton interior, procedural knit normal/roughness PBR maps, and cloth sheen—eliminating cylinder intersections, flat interior disks, and seam gaps across all camera angles.
3. **Full Garment-Shaped Precision 2D Editor & Live Physical Measurements:** Replaced the rectangular checkerboard canvas with proportionally accurate front/back T-shirt silhouettes and unwrapped sleeve views, displaying live collision-aware SVG dimension lines (collar/shoulder, left/right side edges, hem/cuff, center offset, intrinsic vs. rotated bbox), magnetic snapping, keyboard nudging, zoom, and an expanded editor modal.
4. **Multi-Size Garment Calibration (`S`, `M`, `L`, `XL`, `XXL`):** End-to-end support across database catalog seeding, non-uniform size-specific 3D garment geometry, 2D silhouettes, validation, quotation snapshots, and exports—preserving exact physical artwork dimensions (`cm`) when switching sizes.
5. **Extended Garment-Clipped Artwork Mapping & Continuous 360° Sleeve Wrapping:** Separated visual preview coverage from recommended manufacturing print boundaries, enabling front/back artwork to clip cleanly to the garment silhouette and sleeve artwork to wrap seamlessly 360° across the real sewn underarm seam via geodesic arc-length UV parameterization—while keeping manufacturing validation and production ZIP clipping strictly calibrated.

---

## 4. Technology Selection and Architectural Highlights

### Architecture Overview
A clean three-layer client–server design keeps interactive 2D/3D editing entirely in browser memory (zero backend traffic per drag/resize/rotate event) while isolating data integrity, upload security, validation parity, and Python AI execution behind versioned `/api/v1` REST routes.

### Database Design
PostgreSQL `18.7` managed via SQLAlchemy `2.1` and Alembic `1.20` migrations:
- **Five core domain tables (`92dfcc045fd4`):** `garments`, `projects` (`draft` / `saved` / `archived`), `artworks` (unified immutable lineage via `parent_artwork_id`), `surface_designs` (`UNIQUE (project_id, surface)` + composite FK `(project_id, artwork_id)` preventing cross-project artwork leakage), and `quote_requests` (immutable `design_snapshot` JSONB).
- **Durable idempotency infrastructure (`c4e8a91f2b30`):** `idempotency_keys` table paired with PostgreSQL `pg_advisory_xact_lock` to serialize duplicate retries and flag payload mismatches (`409 IDEMPOTENCY_KEY_CONFLICT`).
- **Least-privilege roles:** Runtime traffic runs as DML-only `tshirt_studio_app`; schema migrations run exclusively as `tshirt_studio_migrator`.

### Important Engineering Decisions
- **Original Procedural 3D Asset:** Authoring the Catmull-Clark thin-shell T-shirt directly in `tshirtGeometry.ts` avoided third-party mesh licensing issues, enabled exact non-uniform `S`–`XXL` proportion changes, and gave direct control over seam-split geodesic sleeve UV unwrapping.
- **Exact Frontend/Backend Validation Parity:** Both TypeScript (`printValidation.ts`) and Python (`print_validation_service.py`) share identical `ROUND_HALF_UP` physical dimension normalization, unrounded minimum-axis effective DPI comparison, and Sutherland-Hodgman rotated polygon clipping.
- **Safe CPU AI Integration:** Using `spandrel` + `torch==2.15.0+cpu` (`weights_only=True`) avoided legacy `basicsr` / Python `3.12` / NumPy `2.5` incompatibilities and CUDA bloat, while `AIModelManager` enforces SHA-256 checksums before loading and `AI_MAX_CONCURRENCY=1` protects host memory (`~1.42 GiB` peak RSS).
- **Active-Surface-Independent Async Correlation:** `UploadContext` and `AIOperationContext` validate returning uploads and AI outputs against `surfaces[originating_surface]` rather than `activeSurface`, preventing race conditions when users switch surfaces mid-operation.

---

## 5. Challenges Encountered and Solutions

| Challenge | Root Cause | Solution Implemented |
| :--- | :--- | :--- |
| **180° Front ↔ Back Camera Flip Glitch** | Linear XYZ interpolation between antipodal camera targets passed directly through the garment center `(0, 0, 0)` | Implemented deterministic spherical `(radius, theta, phi)` interpolation with safe shortest-arc tie-breaking in `GarmentViewer.tsx` + 12-pair regression test |
| **Broken 2D Artwork Preview Placeholder** | Relative/direct image fetch lifecycle and blob caching mismatch between 2D SVG `<image>` and 3D `CanvasTexture` | Built a shared CORS-safe `artworkAssetCache` with request deduplication, retry, object-URL lifecycle tracking, and explicit loading/error fallbacks |
| **Unnatural Sleeve Openings, Hollow Bottom & Overlapping Collar Bands** | Separate geometric primitives, flat interior disks, and stacked collar rim strips caused Z-fighting and hollow plastic shell artifacts | Rebuilt the garment as a single welded Catmull-Clark thin-shell with continuous outward/inward faces, clean turned-under hems/cuffs, and a single integrated ribbed collar |
| **Sleeve Artwork Jagged Holes & Shoulder Stretching** | Underside face culling (`dot < -0.30`), clamped `atan2(..., max(0.002, upComp))`, and straight-axis projection distorted shoulder caps and tore underside faces | Split the control-cage sleeve along the real underarm seam (`k = 4`), mapped all `512` exterior sleeve quads via 3D geodesic arc-length upward from the cuff and around the circumference, paired with periodic single-circumference canvas wrapping and an unwrapped 2D sleeve editor |
| **Python 3.12 / NumPy 2.5 Real-ESRGAN Compatibility** | Upstream `basicsr` / `realesrgan` packages conflict with modern Python `3.12` / NumPy `2.5` and pull heavy CUDA dependencies | Loaded official `realesr-general-x4v3.pth` weights cleanly through `spandrel` + CPU-only PyTorch (`weights_only=True`) with tiled `256 px` inference and alpha-edge bleeding |

---

## 6. Final Verified Test Results

All checks below were executed cleanly against the final codebase (isolated `tshirt_studio_test` database and temporary storage):

| Suite / Check | Command | Actual Result |
| :--- | :--- | :--- |
| **Database Schema Drift** | `backend/.venv/bin/alembic -c backend/alembic.ini check` | `No new upgrade operations detected` (0 drift) |
| **Backend Automated Suite** | `PYTHONPATH=backend backend/.venv/bin/python -s -m unittest discover -s backend/tests -v` | **42/42 tests passed** (includes DB schema/roles/migrations, storage security, API lifecycle, print parity, multi-size S–XXL, real CPU `rembg` & `Real-ESRGAN` `2×`/`4×`, quotes, durable idempotency, `150`/`300` DPI ZIP & mockup exports) |
| **Python Dependency Check** | `backend/.venv/bin/python -s -m pip check` | Verified during release check (no broken requirements) |
| **Frontend Automated Suite** | `npm --prefix frontend test` | **12/12 tests passed** (validation parity, store/undo/AI correlation, 3D mesh/UV & 360° sleeve checks, 12 camera transitions, asset cache, live measurements, `S`–`XXL` multi-size scaling) |
| **Frontend Linter** | `npm --prefix frontend run lint` | `oxlint`: **0 warnings, 0 errors** across 34 files |
| **TypeScript & Production Build** | `npm --prefix frontend run build` | `tsc -b && vite build` succeeded cleanly (chunked into `index`, `react-vendor`, and `three-vendor`) |
| **Live Browser Smoke & Screenshot Capture** | Playwright browser run at `1440×900` (`http://127.0.0.1:5173`) | **0 console errors, 0 uncaught page errors** across Light/Dark themes, Front/Back/Sleeve editing, `S`–`XXL` switching, real `rembg` AI comparison, Quotation modal, and Export modal |

---

## 7. Known Limitations

- **Provisional Calibration Only:** Seeded `S`–`XXL` garment dimensions, sleeve circumferences, and `150.0 DPI` threshold are prototype estimates—not manufacturer-certified commercial cutting or print templates.
- **No Authentication / Authorization (`NFR-S5` Deferred):** Mandatory gate before any multi-user or networked deployment; prototype must remain strictly loopback-only (`127.0.0.1`).
- **Synchronous CPU AI Inference:** Runs off the FastAPI event loop with `AI_MAX_CONCURRENCY=1` (`~0.6–4.2 s` per call on tested Intel Core i5-1135G7 CPU); multi-user concurrency requires Phase 2 async job queues (`202 Accepted` + `GET /api/v1/jobs/{job_id}`).
- **AI Enhancement Boundary:** Upscaling raises pixel dimensions and recalculated DPI but cannot guarantee recovery of lost original photographic detail.
- **Visual Mockup vs. Manufacturing Printing:** Full-surface and 360° sleeve visual coverage do not imply every print shop supports over-seam or all-over printing; production ZIP exports clip strictly to calibrated printable bounds.
- **Planar/Unwrapped Measurements:** 2D cm annotations measure flat/unwrapped geometry rather than exact 3D curved cloth drape geodesics.
- **No Automated Commercial Pricing / Email Delivery:** Quotation requests capture immutable design snapshots for manual review only.
- **Single Artwork per Surface & Clean-Host Install Unverified:** Limited to one placement per surface (`A1`), and fresh-machine installation on a second clean OS has not yet been independently tested.

---

## 8. Future Development Opportunities

1. Implement authentication, role-based access control (`NFR-S5`), and an administrative quotation review dashboard.
2. Integrate verified manufacturer garment specification charts and optional transparent-pixel out-of-bounds trimming.
3. Introduce Phase 2 asynchronous AI/export worker queues with optional GPU acceleration.
4. Support multi-layer artwork and text typography per garment surface.
5. Expand garment catalog (hoodies, long-sleeve tees, sweatshirts) and add S3-compatible object storage for cloud deployment.
