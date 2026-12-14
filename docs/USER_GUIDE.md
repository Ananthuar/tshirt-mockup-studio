# T-Shirt Mockup and Customization Studio — User Guide

Welcome to the **T-Shirt Mockup and Customization Studio**. This guide walks through every part of the studio workflow in plain language—from choosing your T-shirt size and uploading artwork to running AI tools, checking physical measurements, wrapping designs around sleeves, and exporting files.

---

## 1. Opening the Application

1. Start the local PostgreSQL, FastAPI backend (`127.0.0.1:8000`), and Vite frontend (`127.0.0.1:5173`) servers (see [Installation Guide](INSTALLATION.md#7-starting-and-stopping-the-application)).
2. Open **`http://127.0.0.1:5173/`** in a modern desktop browser with WebGL enabled (Chrome, Firefox, Edge, or Safari).
3. Wait for the green **`API Ready`** badge in the top bar—this confirms the studio is connected to the backend database and storage service.

![Main Studio Light Theme](screenshots/01-studio-light.png)

### Interface Layout at a Glance
- **Top Header Bar:** Project name, unsaved status pill, `API Ready` indicator, **Undo / Redo**, **Light / Dark** theme toggle, **+ New**, **Projects**, **Save**, **Export**, and **Get Quote**.
- **Left Panel (Garment, Surface, Artwork & AI Tools):** Choose garment size (`S`–`XXL`), fabric colour, active customization surface, artwork uploads / built-in samples, **AI Background Removal**, and **AI Resolution Enhance**.
- **Center Viewport (Interactive 3D Preview):** Live sculpted 3D cotton T-shirt with camera presets (`Front`, `Back`, `L Sleeve`, `R Sleeve`, `Reset View`), lighting selector (`Studio` / `Cinematic`), and turntable controls (`Off` / `Slow` / `Normal` / `Fast`).
- **Right Panel (Print Quality, 2D Garment Editor & Design Inspector):** Live DPI & boundary warnings, full garment-shaped 2D editor with live centimetre rulers, and exact numeric transform controls.

### Switching Light and Dark Themes
Click **Dark** or **Light** in the top header bar at any time to switch the Apple Liquid Glass interface between light and dark appearances without affecting your design.

![Main Studio Dark Theme](screenshots/02-studio-dark.png)

---

## 2. Selecting Garment Size and Colour

### Choosing Garment Size (`S`, `M`, `L`, `XL`, `XXL`)
In the **GARMENT** card (top-left), click **`S`**, **`M`**, **`L`**, **`XL`**, or **`XXL`**.
- The flat garment chest width × body length updates immediately (e.g., `Flat 51 × 72 cm` on Size `M`, `Flat 60 × 81 cm` on Size `XXL`).
- Both the **3D T-shirt proportions** and the **2D garment silhouette** update to match the selected size.
- **Physical artwork dimensions stay exact:** A `18 × 18 cm` graphic remains `18 × 18 cm` when switching from `M` to `XXL` (it is never silently stretched or shrunk), while live side clearances and printable-boundary checks recalculate automatically.
- Size switches are recorded as a single step in **Undo / Redo**.

![Multi-Size XXL Customization](screenshots/05-multi-size-comparison.png)

> **Provisional Measurement Note:** Garment sizes use provisional flat-garment measurements (chest width measured flat pit-to-pit, not chest circumference) for design prototyping and are not manufacturer-certified cutting specifications.

### Choosing Garment Colour
In the **COLOUR** palette below the size selector:
- Click any preset fabric swatch (e.g., Optic White, Sand, Charcoal, Jet Black, Navy, Cobalt, Forest, Burgundy), or click the rainbow colour wheel to enter or pick any custom `#RRGGBB` hex shade.
- Colour changes update the 3D cotton fabric, interior lining, and 2D editor garment background simultaneously and are undoable.

---

## 3. Selecting a Customization Surface

Use the **EDITING SURFACE** selector on the left panel to choose which surface you are editing:
- **Front**
- **Back**
- **L Sleeve** (wearer's left sleeve)
- **R Sleeve** (wearer's right sleeve)

Each surface has completely independent artwork, placement, dimensions, rotation, and lock settings. A green dot under a surface button indicates that artwork is currently placed on that surface, and the badge (e.g., `2/4 placed`) tracks your total configured surfaces.

> **Editing Surface vs. 3D Camera View:** The status bar at the top of the 3D viewport always distinguishes **Editing** (the active 2D/inspector surface) from **Camera** (where the 3D camera is currently looking, e.g., `Free Orbit` or `Back View`), so you can inspect any angle while editing.

![Front and Back Customization](screenshots/03-front-back-customization.png)

---

## 4. Uploading Artwork

1. Select the target surface (**Front**, **Back**, **L Sleeve**, or **R Sleeve**).
2. In the **ARTWORK** card, click **Upload Artwork** (or **Replace Artwork**) or drag and drop an image directly onto the upload box.
   - **Supported formats:** Static **PNG** (transparent or opaque), **JPEG**, and static **WebP** up to `15 MiB` (animated GIF/APNG/WebP files are rejected).
   - **Quick Testing:** You can also click one of the three built-in **Studio Samples** (`Alpine Crest`, `Atelier Mark`, or `Solstice Poster`), which upload through the same real backend pipeline.
3. On your first upload, the studio automatically creates a backend draft project and preserves your **original uploaded file immutably**—AI processing and edits will never overwrite it.
4. Check the artwork info box below the uploader to confirm the **Variant** (`ORIGINAL`), **Source Pixels** (e.g., `1200 × 1200 px`), and **Transparency** (`Transparent Alpha` vs. `Opaque Background`).

---

## 5. AI Artwork Tools (Background Removal & Enhancement)

### Removing Artwork Backgrounds (`rembg · u2net`)
When an uploaded image has an opaque background (or you want to isolate a subject):
1. Scroll to the **REMOVE BACKGROUND** card in the left panel.
2. Click **Remove Background**. A non-blocking progress indicator appears while the backend runs local CPU ONNX inference. (You can even switch surfaces while waiting—the result stays safely bound to the originating surface.)
3. When ready, the **AI Background Removal** comparison modal opens automatically.

![AI Background Removal Comparison](screenshots/07-ai-comparison.png)

### Enhancing Low-Resolution Artwork (`Real-ESRGAN v3`)
If **Print Quality** reports `Low DPI` (below `150 DPI`):
1. Scroll to the **ENHANCE RESOLUTION** card in the left panel.
2. Select **`2×`** (recommended first) or **`4×`** scale.
3. Click **Enhance Resolution**. This works on either an `ORIGINAL` image or an already-accepted `BG REMOVED` transparent PNG (transparency is preserved).
4. Review the **Before / After** comparison showing the new pixel dimensions and recalculated effective DPI at the **exact same physical print size (`cm`)**.

> **Important AI Disclaimer:** AI resolution enhancement increases pixel density and effective DPI for smoother scaling, but **cannot guarantee recovery of fine details that were missing in the original image**.

### Accepting or Rejecting AI Results
Inside the interactive AI comparison modal:
- Drag the **Split Slider** horizontally across the image, or toggle **Side by Side** mode.
- Click **`1×`**, **`2×`**, or **`3×`** zoom to inspect cutout edges and sharpness over the transparency checkerboard.
- Click **Accept Result** to apply the new variant to the 2D editor and 3D garment as a single undoable step (your original file stays untouched).
- Click **Reject (Keep Current)** to close the dialog and keep your existing artwork unchanged.

---

## 6. Moving, Resizing, Rotating & Using Live Measurements

### Direct Manipulation in the 2D Garment Editor
The **2D GARMENT EDITOR** on the right displays the full garment silhouette for the active surface:
- **Move:** Click and drag inside the artwork. Magnetic center snapping gently aligns your graphic to the horizontal/vertical centerlines when **Guides** is enabled.
- **Resize:** Drag any of the four blue corner handles. Hold or toggle **Aspect Locked** in the Design Inspector to preserve proportions (or unlock to stretch freely).
- **Rotate:** Drag the circular rotation handle above the artwork, or use the slider / numeric box in the Design Inspector (`0.0°`–`359.9°` clockwise).
- **Quick Toolbar Actions:**
  - **Fit:** Fits artwork neatly inside the recommended printable box.
  - **Center:** Centers artwork horizontally and vertically.
  - **`0°`:** Resets rotation back to upright.
  - **Zoom (`-` / `100%` / `+`):** Zooms the 2D canvas (or hold `Ctrl`/`Cmd` + scroll wheel).
  - **Expand:** Opens a large full-workspace **Precision 2D Garment Editor** modal for fine adjustments.
- **Keyboard Nudging:** Click the 2D editor canvas to focus it, then press **Arrow keys** for fine nudging (hold **Shift + Arrow keys** for larger steps).
- **Placement Lock:** Click **Lock** in the Design Inspector to prevent accidental dragging, resizing, rotating, or nudging on that surface.

![Expanded Precision 2D Editor](screenshots/04-precision-2d-editor.png)

### Live Physical Measurement Guides
Use the three guide toggles above the 2D canvas:
- **Ruler:** Shows/hides live physical centimetre dimension lines around your artwork:
  - **Front / Back:** Distance from **Front/Back Collar**, **Left Edge**, **Right Edge**, **Bottom Hem**, horizontal center offset (`Center ΔX`), and physical **Width × Height** (plus dashed rotated bounding box `box W×H` when rotated).
  - **Sleeves:** Distance from **Shoulder Seam**, **Left / Right Edges** (armhole/underarm seam), **Sleeve Cuff**, and artwork dimensions.
  - Clearances turn **red and negative** (e.g., `-3.5 cm`) whenever artwork crosses past a garment edge or seam.
- **Print Box:** Shows/hides the dashed **recommended manufacturing printable region** (e.g., `Rec. 30×40 cm` on Size M torso; `Rec. 10×10 cm` on Size M sleeves).
- **Guides:** Shows/hides vertical and horizontal center alignment lines.

---

## 7. Wrapping Artwork Around Sleeves (360° Unwrapped Editor)

When **L Sleeve** or **R Sleeve** is selected, the 2D editor displays an **unwrapped 360-degree bell-cap sleeve surface**:
- **Top Curve:** Set-in shoulder cap (`Shoulder Seam`).
- **Bottom Edge:** Horizontal `Sleeve Cuff`.
- **Direction Labels:** `← Front · Outer Center · 36 cm 360° · Back →` (mirrored appropriately for the Right Sleeve).
- **Left & Right Vertical Edges (`Seam`):** Both edges represent the real sewn **underarm seam** where the sleeve wraps seamlessly around `360°`.

![Continuous 360-Degree Sleeve Wrapping](screenshots/06-sleeve-360-wrap.png)

- **Small artwork** (e.g., `8 × 8 cm` centered) stays compact and upright on the outer sleeve—it is never automatically stretched around the sleeve.
- **Enlarged or shifted artwork** wraps continuously around the outer, front-facing, rear-facing, and underside exterior sleeve fabric according to its exact physical dimensions (`cm`), seamlessly crossing the underarm seam without bleeding onto the torso or hollow sleeve interior.

---

## 8. Understanding DPI, Boundary Warnings & Visual vs. Manufacturing Limits

The **PRINT QUALITY** card (top-right) updates live on every edit:
- **Effective DPI:** Calculated from the stricter (minimum) of horizontal and vertical pixel density at your exact physical print dimensions (`cm`).
  - **Green (`Print Ready`):** `≥ 150 DPI` and `0.00%` outside the recommended printable box.
  - **Red (`Low DPI`):** Below the provisional `150 DPI` threshold. Reduce the physical print size, upload a higher-resolution file, or run **AI Enhance**.
- **Outside Bounds (%):** Percentage of your rotated artwork area extending outside the recommended manufacturing printable rectangle.
- **Verify API:** Click **Verify API** to run a live server-side print validation cross-check against authoritative backend rules.

### Visual Artwork Coverage vs. Manufacturing Print Limits
- **Visual Mockup Freedom:** The 3D preview, 2D garment editor, and **Visual Mockup Sheet (PNG)** allow artwork to extend across the full exterior garment surface (including full 360° sleeve wrap) so you can explore bold or all-over visual concepts.
- **Manufacturing Print Boundaries:** Visual coverage does **not** guarantee that every print process (such as standard DTG or platen screen printing) can print edge-to-edge or across seams. The dashed **Print Box**, **Outside Bounds** warnings, **Quotation Snapshots**, and **Print Surface Pack (ZIP)** always remain strictly bound to the calibrated manufacturing printable region.

---

## 9. Mouse-Controlled 3D Navigation

Inside the central 3D viewport:
- **Left-Click & Drag:** Orbit smoothly 360° horizontally and inspect above, below, inside sleeve cuffs, and underneath the open bottom hem.
- **Scroll Wheel / Trackpad Pinch:** Zoom smoothly in for stitch/fabric detail or out for full framing.
- **Right-Click & Drag:** Pan the camera cleanly.
- **Camera Presets (Bottom Floating Bar):** Click **Front**, **Back**, **L Sleeve**, or **R Sleeve** for smooth spherical camera transitions; click **Reset View** anytime to re-frame the garment. Dragging the mouse safely interrupts any camera animation.
- **Lighting & Turntable:** Switch between **Studio** (bright even softbox) and **Cinematic** (higher-contrast directional studio depth), or enable **Slow / Normal / Fast** turntable spin (automatically pauses while you drag and resumes afterward).

---

## 10. Saving, Restoring & Archiving Projects

1. Type a descriptive name in the project title input in the top bar.
2. Click **Save** to atomically persist the selected garment size, fabric colour, and all four surfaces to PostgreSQL. The amber `Unsaved` pill changes to `Saved`.
3. Click **Projects** in the top bar to open **Saved Projects**:
   - Click **Load** to restore a saved project (if you have unsaved edits in your current workspace, a confirmation dialog protects you from accidental loss).
   - Click **Archive** to softly hide a project from your active list without permanently deleting original uploads or submitted quotation history.
4. Click **+ New** to start a fresh blank draft.

---

## 11. Requesting a Quotation

1. Click **Get Quote** in the top-right header (works with both saved projects and unsaved live edits—submitting a quote **does not overwrite or auto-save** your project).
2. Review the live **Design Summary**, garment size/colour, configured surfaces, and any **Print Quality & Boundary Notices**.
3. Enter **Customer Name**, **Contact Email**, **Quantity (Units)**, and optional **Additional Notes**.
4. Click **Submit Quotation Request**. The backend stores an immutable, server-validated design snapshot and returns a confirmation ID.

![Quotation Modal](screenshots/08-quotation-modal.png)

> **Prototype Note:** Quotation submission stores a structured request record for manual review; it does not compute commercial pricing or send outbound confirmation emails.

---

## 12. Exporting Visual Mockups & Production ZIP Files

Click **Export** in the top-right header to open **Export Customized Design** (exports your live design without modifying or saving your project):

![Export Modal](screenshots/09-export-modal.png)

1. **Print Surface Pack (ZIP) — Manufacturing Print Artwork:**
   - Choose **`150 DPI`** or **`300 DPI`** output resolution.
   - Downloads a `.zip` bundle containing:
     - Transparent RGBA PNG files per configured surface (`surfaces/<surface>_print_<dpi>dpi.png`) sized and **clipped strictly to the active garment size's calibrated manufacturing printable box** (e.g., `1772×2362 px` torso / `591×591 px` sleeve at `150 DPI` on Size M) with embedded DPI metadata.
     - `manifest.json` with physical dimensions, effective DPI, boundary validation, and provisional calibration notice.
     - `mockup_summary.png` (4-panel summary sheet).
2. **Visual Mockup Sheet (PNG) — Visual Preview:**
   - Downloads a single `1600×1200` 4-panel garment-shaped PNG showing your extended garment-clipped front/back and unwrapped 360° sleeve previews alongside the recommended printable boundary guides.
   - Intended for design review and approval—not a substitute for calibrated production print files.
