# T-Shirt Mockup and Customization Studio — Founder Demonstration Guide

A practical **5–8 minute live demonstration script** designed to showcase every core capability of the **T-Shirt Mockup and Customization Studio** smoothly and reliably using built-in studio sample artwork (zero private user images required).

---

## 1. Pre-Demo Preparation Checklist (5 Minutes Before Demo)

1. **Start Local Loopback Services** from the repository root:
   ```bash
   # 1. Start PostgreSQL (Arch Linux local prefix — or your system PostgreSQL service)
   backend/runtime/pg-env/bin/pg_ctl -D backend/pgdata -l backend/runtime/postgres.log -w start

   # 2. Start FastAPI backend (Terminal 1)
   backend/.venv/bin/python -s -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000

   # 3. Start Vite frontend (Terminal 2)
   npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173 --strictPort
   ```
2. **Verify Backend Health:** Run `curl http://127.0.0.1:8000/api/v1/health` and confirm `{"status":"ok","database":"ok","storage":"ok",...}`.
3. **Open Browser:** Open **`http://127.0.0.1:5173/`** at `1440×900` (or full-screen 1080p) and verify the green **`API Ready`** pill appears in the header.
4. **Warm Up AI Models (Recommended):** Optionally run one quick background removal on `Solstice Poster` before the meeting starts, then click **+ New** so the ONNX `u2net` session is already warm in RAM (`~0.6 s` instead of `~2 s` cold start).
5. **Recommended Sample Artwork (Built-In & Licensed Original Studio Assets):**
   - **Alpine Crest** (`1200×1200 px`, transparent PNG) — ideal for Front chest placement, rotation, and live measurements.
   - **Atelier Mark** (`1200×1200 px`, transparent PNG) — ideal for Back surface independence.
   - **Solstice Poster** (`720×900 px`, opaque background + lower pixel count) — ideal for demonstrating **AI Background Removal**, **Low DPI warning + AI 2×/4× Enhancement**, and **360° Sleeve Wrapping**.

---

## 2. Step-by-Step 5–8 Minute Demonstration Flow

### Step 1 — Application Introduction *(0:00 – 0:30)*
- **Action:** Show the loaded studio in Light theme, briefly toggle **Dark** theme and back to **Light** (or keep whichever contrasts best with your projector/screen).
- **Suggested Explanation:** *"This is the T-Shirt Mockup and Customization Studio—an interactive 2D/3D web workspace built with React, Three.js, FastAPI, PostgreSQL, and local CPU AI models. The interface uses an Apple Liquid Glass-inspired Light and Dark design system keeping the 3D garment front and center."*
- **Expected Result:** Clean 3-column workspace with `API Ready`, smooth theme switch, and realistic cotton 3D T-shirt.

### Step 2 — Garment Size & Colour Selection *(0:30 – 1:10)*
- **Action:** Click through **Optic White**, **Jet Black**, and **Navy** swatches, then toggle sizes **`S` → `M` → `XXL` → `M`**.
- **Suggested Explanation:** *"Unlike simple uniform scaling, switching across sizes S through XXL updates real garment proportions—flat chest width, body length, shoulders, sleeves, and printable calibration—while keeping cotton knit roughness, sheen, and hollow openings consistent."*
- **Expected Result:** Smooth garment colour transitions and visible non-uniform 3D/2D proportion updates (`Flat 48×69 cm` to `60×81 cm`).

### Step 3 — Interactive 3D Navigation *(1:10 – 1:50)*
- **Action:** Left-drag around the garment 360°, tilt slightly underneath to show the hollow open bottom hem and hollow sleeve cuffs, scroll to zoom into the ribbed crew-neck collar, click **Back** then **Front** camera presets (smooth spherical orbit), and toggle **Turntable: Slow** (drag to show automatic pause/resume, then set back to **Off**).
- **Suggested Explanation:** *"Users can freely orbit 360 degrees, zoom into collar stitching and fabric folds, or jump smoothly between all four surface camera presets without abrupt camera flips."*
- **Expected Result:** Smooth damped orbit, clean hollow interior without flat caps, and seamless 180° Front ↔ Back spherical orbit.

### Step 4 — Front & Back Independent Customization *(1:50 – 2:35)*
- **Action:** On **Front**, click **Alpine Crest** sample (`18×18 cm`, centered). Switch surface to **Back**, click **Back** camera preset, and click **Atelier Mark** sample (`20×20 cm`).
- **Suggested Explanation:** *"All four garment surfaces—Front, Back, Left Sleeve, and Right Sleeve—are completely independent. Every upload goes through server-side magic-byte, pixel-limit, and alpha verification while preserving the original file immutably."*
- **Expected Result:** `2/4 placed`, crisp artwork conforming to cotton curvature on both sides, `Print Ready` green status.

### Step 5 — AI Background Removal *(2:35 – 3:30)*
- **Action:** Switch surface to **Left Sleeve**, click **Solstice Poster** (notice `Opaque Background` alert). Click **Remove Background** (`rembg · u2net`). When the comparison modal opens, drag the **Split Slider** across the cutout, toggle **2×** zoom briefly, and click **Accept Result**.
- **Suggested Explanation:** *"When a user uploads an artwork with an opaque background, real local CPU ONNX inference via `rembg` cuts it out into a verified transparent PNG. Users inspect a before/after slider over a transparency checkerboard and explicitly accept or reject—while the original upload stays untouched and accepting is fully undoable."*
- **Expected Result:** Clean transparent cutout applied immediately to both 2D and 3D previews.

### Step 6 — AI Resolution Enhancement *(3:30 – 4:25)*
- **Action:** Enlarge **Solstice Poster** on Left Sleeve to Width `26` cm (note **Print Quality** flags `Low DPI` at `~70 DPI`). Under **AI Resolution Enhance**, keep **`2×`** selected and click **Enhance Resolution** (`Real-ESRGAN v3`). Show the before/after pixel count jump (`720×900` → `1440×1800 px`), doubled effective DPI (`~70` → `~141 DPI`) at unchanged physical `cm`, and the explicit resolution-vs-detail notice. Click **Accept Result**.
- **Suggested Explanation:** *"Real-ESRGAN runs tiled CPU super-resolution while preserving transparency from the previous cutout step. Notice how effective DPI recalculates at the exact same physical centimetres, alongside an honest disclaimer that upscaling increases pixel density rather than guaranteeing recovered original detail."*
- **Expected Result:** Transparent PNG upscaled cleanly (`2×`), DPI recalculated live, original & background-removed ancestors preserved in PostgreSQL lineage.

### Step 7 — Precision Positioning & Live Physical Measurements *(4:25 – 5:15)*
- **Action:** Switch back to **Front** (`Alpine Crest`), click **Expand** on the 2D Garment Editor, rotate to `12°`, drag slightly off-center and back to snap onto the centerline, then switch size **`M` → `XXL`** (close modal first or show clearances updating).
- **Suggested Explanation:** *"Our garment-shaped precision 2D editor shares physical centimetre coordinates directly with the 3D viewer and backend validator. Collar, side-seam, bottom-hem, and rotated bounding-box clearances update live during every drag with zero per-frame network calls. Switching from Size M to Size XXL preserves the exact 18×18 cm physical print size instead of silently shrinking or stretching the artwork."*
- **Expected Result:** Crisp live architectural cm dimension lines and preserved `18.0 × 18.0 cm` print size across sizes. (Switch back to Size `M`.)

### Step 8 — Continuous 360-Degree Sleeve Artwork Wrapping *(5:15 – 6:00)*
- **Action:** Switch to **Left Sleeve** (`Solstice Poster` at `26 cm` wide) and click **L Sleeve** camera view; slowly orbit around the front, outer, rear, and underside of the sleeve, pointing out the unwrapped 360° bell-cap 2D sleeve editor (`← Front · Outer · 36 cm 360° · Back →` and `Seam` edges).
- **Suggested Explanation:** *"Enlarged sleeve artwork wraps smoothly 360 degrees around the entire exterior sleeve—including across the sewn underarm seam—using geodesic arc-length unwrapping, with zero missing triangles, zero shoulder distortion, and zero bleed onto the torso or cotton interior. Smaller logos stay compact and upright without auto-stretching."*
- **Expected Result:** Seamless continuous wrap around the natural oval sleeve contour synced 1:1 with the unwrapped 2D sleeve editor.

### Step 9 — DPI & Manufacturing Boundary Validation *(6:00 – 6:30)*
- **Action:** Point to the **Print Quality** card on Left Sleeve (`Outside Bounds` amber notice) and click **Verify API**.
- **Suggested Explanation:** *"We deliberately separate visual creative freedom from manufacturing limits. Users can preview extended or wrapped artwork across the garment, while the backend authoritatively flags exact rotated out-of-bounds coverage and DPI against the calibrated manufacturing print box."*
- **Expected Result:** Server verification confirms identical DPI and out-of-bounds percentages.

### Step 10 — Project Saving & Restoration *(6:30 – 7:00)*
- **Action:** Type `Founder Demo Tee` in the title box, click **Save**, then open **Projects** to show the saved entry (and optionally click **Load** after nudging an artwork or reloading the page to prove full PostgreSQL restoration).
- **Suggested Explanation:** *"Saving persists the garment size, fabric colour, and all four surface placements atomically in PostgreSQL. Soft archival protects saved history and quotation integrity."*
- **Expected Result:** `Saved` badge appears; project loads cleanly from **Saved Projects**.

### Step 11 — Quotation Request Generation *(7:00 – 7:30)*
- **Action:** Click **Get Quote**, highlight the live multi-surface summary, validation notices, `Idempotency-Key` protection, and honest non-commercial pricing/email notice. Optionally fill sample details (`Alex Rivera`, `alex@example.com`, quantity `25`) and submit to show the immutable snapshot confirmation ID.
- **Suggested Explanation:** *"Submitting a quote captures an immutable, server-validated design snapshot—even for unsaved edits—protected by durable database idempotency keys without altering the saved project."*
- **Expected Result:** Quotation modal displays all configured surfaces cleanly (and returns `201 Created` confirmation if submitted).

### Step 12 — Visual & Production Exports *(7:30 – 8:00)*
- **Action:** Click **Export** and show both **Print Surface Pack (ZIP)** (`150 DPI` / `300 DPI` calibrated canvases clipped strictly to manufacturing bounds + `manifest.json`) and **Visual Mockup Sheet (PNG)** (4-panel garment-shaped extended preview). Download one option if desired.
- **Suggested Explanation:** *"Finally, users can export either a calibrated transparent PNG print pack clipped strictly to the selected garment size's manufacturing boundaries, or a 4-panel visual mockup sheet reflecting their full garment-clipped preview."*
- **Expected Result:** Immediate clean download with clear visual-vs-manufacturing labeling.

---

## 3. Recovery Instructions (If CPU AI Takes Longer Than Expected)

Because AI inference runs on local CPU (`AI_MAX_CONCURRENCY=1`):
- **Wait calmly for 3–6 seconds:** Cold `u2net` session initialization takes `~2 s`, and `2×` Real-ESRGAN on a `720×900` image typically takes `~3–6 s` depending on concurrent screen-sharing CPU load. **Use `2×` instead of `4×` during live screen sharing** to keep latency crisp.
- **If an AI call feels slow while screen-sharing:** Continue narrating the immutable original storage, SHA-256 weight verification, or switch to inspecting another surface (`Front` or `Back`)—the studio's active-surface-independent `AIOperationContext` keeps the operation safe and pops the comparison dialog as soon as it finishes.
- **If `503 AI_SERVICE_BUSY` appears:** Wait 2–3 seconds for the prior CPU request to release the single worker slot and click again.
- **Fallback visual proof:** If live CPU load during a video call stalls inference, show the actual captured split-slider comparison screenshot in [docs/screenshots/07-ai-comparison.png](screenshots/07-ai-comparison.png) and note the tested automated real-inference pass in `backend/tests/test_ai_processing.py`.
- **Post-Demo Cleanup:** Archive `Founder Demo Tee` in **Projects** if you do not want to keep it, and stop Vite, Uvicorn, and PostgreSQL gracefully.
