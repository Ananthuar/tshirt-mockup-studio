# T-Shirt Mockup and Customization Studio — Software Requirements Specification

**Version:** 1.0  
**Project Type:** Internship Prototype  
**Reference Application:** https://kwoh.space/mockup

---

## 1. Introduction

This document presents the Software Requirements Specification (SRS) for the **T-Shirt Mockup and Customization Studio**, a web-based interactive 3D garment mockup and customization application developed as an internship prototype.

The application enables users to visualize a T-shirt in 3D, edit and position custom artwork via an interactive 2D artwork editor synchronized in real time with the 3D garment preview, validate physical print dimensions and print quality, apply AI-assisted image preparation tools, manage customization projects, export designs, and submit quotation requests. Its overall user experience and functional direction use [https://kwoh.space/mockup](https://kwoh.space/mockup) as a reference application.

---

## 2. Purpose

The purpose of this Software Requirements Specification is to:

- Establish a clear and unambiguous baseline of functional and non-functional requirements for the prototype.
- Define the initial project scope, constraints, and proposed technology stack.
- Distinguish confirmed project requirements from engineering assumptions made to guide prototype design and implementation.
- Serve as a shared reference document for incremental development, verification, and review throughout the internship project.

---

## 3. Project Scope

### 3.1 Confirmed Prototype Scope

The initial prototype covers an end-to-end web workflow for 3D T-shirt customization:

- Interactive 3D visualization of a procedural Catmull-Clark thin-shell T-shirt (welded ribbed collar, natural oval sleeves, hollow folded cuffs/hem, continuous cotton interior) with mouse-controlled 360° orbital rotation, zoom, pan, 12 smooth spherical camera transitions, garment colour selection, Studio and Cinematic lighting modes, turntable controls (Off, Slow, Normal, and Fast), and an Apple Liquid Glass-inspired Light/Dark interface.
- Artwork upload supporting transparent PNG images and ordinary images requiring background removal (plus built-in sample presets routed through the real upload pipeline), while preserving original uploaded files.
- Independent artwork customization across four garment surfaces: front, back, left sleeve, and right sleeve, including extended garment-clipped visual coverage on front/back and continuous 360-degree seam-aware wrapping around both sleeves (while preserving calibrated rectangular manufacturing print regions separately).
- Interactive 2D artwork editor rendered on a full garment-shaped silhouette (front, back, and unwrapped 360-degree left/right sleeves showing shoulder seam, cuff, circumferential orientation, and underarm seam) supporting positioning, resizing, rotation, magnetic center snapping, zoom/expand, locking, live planar/unwrapped physical cm measurement annotations (collar/shoulder, left/right side or seam edge, bottom hem/cuff, center offset), and real-time synchronization with the 3D garment preview.
- Physical print dimension display in centimetres and artwork placement measurements relative to the collar or shoulder seam across provisional flat-garment calibrations for sizes **S, M, L, XL, and XXL** (with **Size M** preserved as the default initial reference and backward-compatible baseline).
- Print quality and boundary validation, including effective DPI calculation, low-resolution warnings, and calculation of the percentage of artwork outside the printable area.
- AI-powered background removal with transparent PNG output, original image preservation, preview, and accept/reject controls.
- AI-powered image upscaling for low-resolution artwork with original image preservation, preservation of transparency when upscaling transparent artwork, before/after comparison, accept/reject controls for enhanced images, effective DPI recalculation, and a clear distinction between increased pixel resolution and recovery of actual image detail.
- Project persistence (save, retrieve, and manage customization projects), undo/redo support, design export, and quotation request submission.

### 3.2 Confirmed Scope Boundaries

To keep the internship prototype focused and achievable, the following items are outside the confirmed initial prototype scope:

- Garment types other than T-shirts.
- Manufacturer-certified or production-ready garment sizing charts (the S–XXL calibrations are clearly labeled as **provisional flat-garment prototype calibrations**; see Section 8.1 **C2**).
- Curved 3D fabric geodesic surface-distance measurement (2D live annotations represent planar projected distances in centimetres on the flat garment silhouette).
- Guarantees that AI image upscaling recovers lost original image detail or guarantees print-ready quality (increased pixel resolution does not equate to recovered source detail).

> **Note on Provisional Engineering Scope:** Supporting one artwork placement per garment surface in the initial implementation is classified as a **provisional engineering scope assumption** rather than a confirmed scope exclusion or founder-specified requirement (see Section 8.2, **A1**).

---

## 4. Product Overview

The T-Shirt Mockup and Customization Studio is designed as a browser-based client–server web application consisting of an interactive 2D/3D customization frontend and a backend service responsible for persistence, image processing, and AI workflows.

At a high level, the product supports four primary user workflows:

1. **3D Garment Inspection and Customization:** Users inspect the 3D T-shirt model via rotation, zoom, and turntable controls (Off, Slow, Normal, Fast), switch between Studio and Cinematic lighting modes, and select the garment colour.
2. **Surface-Level Artwork Editing and Validation:** Users upload artwork, assign it independently to the front, back, left sleeve, or right sleeve, manipulate it in an interactive 2D artwork editor (position, resize, rotate, lock/unlock) synchronized in real time with the 3D garment preview, and inspect physical print dimensions in centimetres, placement measurements relative to the collar or other appropriate garment reference points, effective DPI, low-resolution warnings, and out-of-bounds coverage.
3. **AI-Assisted Image Preparation:** Users optionally run AI background removal or AI image upscaling on uploaded artwork. Original images remain preserved (and transparency is preserved when upscaling transparent artwork), and users review previews or before/after comparisons with explicit accept/reject controls before applying enhanced outputs.
4. **Project Lifecycle, Export, and Quotation:** Users undo/redo changes while editing, save and manage customization projects, export customized garment designs, and submit quotation requests containing design details and customer requirements.

---

## 5. Functional Requirements

| ID | Title | Description |
| :--- | :--- | :--- |
| **FR01** | Interactive 3D Garment Visualization | The system shall render an interactive 3D visualization of the garment supporting user-controlled rotation and zoom. |
| **FR02** | Artwork Upload | The system shall allow users to upload artwork images, including transparent PNG files as well as ordinary images that require background removal. Original uploaded images shall be preserved. |
| **FR03** | Independent Surface Customization | The system shall allow independent customization of the front, back, left sleeve, and right sleeve of the garment so that artwork and adjustments on one surface do not unintentionally affect other surfaces. |
| **FR04** | Interactive 2D Artwork Editor and 3D Synchronization | The system shall provide an interactive 2D artwork editor allowing users to position, resize, rotate, and lock or unlock artwork on the selected garment surface, with real-time synchronization between the 2D artwork editor and the 3D garment preview. |
| **FR05** | Garment Colour, Lighting, and Turntable Controls | The system shall allow users to select the garment colour, switch between **Studio** and **Cinematic** lighting modes, and configure turntable rotation using **Off**, **Slow**, **Normal**, and **Fast** settings. |
| **FR06** | Physical Print Dimensions, Multi-Size Calibration, and Reference Positioning | The system shall compute and display physical print dimensions in centimetres and live planar garment placement measurements relative to the collar/shoulder reference, left/right garment edges, bottom hem/sleeve cuff, and garment centerline across provisional flat-garment calibrations for sizes **S, M, L, XL, and XXL** (defaulting to size M). Switching garment size shall preserve artwork references, physical artwork width/height (cm), rotation, locks, and reference-relative placement without silently resizing artwork, and shall integrate with undo/redo. |
| **FR07** | Print Quality and Boundary Validation | The system shall calculate effective DPI for placed artwork, display low-resolution warnings when effective DPI indicates insufficient print resolution, and calculate and display the percentage of artwork extending outside the recommended manufacturing printable area. Visual artwork previews (2D garment editor, 3D viewer, and visual mockup sheets) may display extended artwork beyond the recommended print box clipped to the garment surface boundary, while clearly distinguishing visual preview coverage from calibrated manufacturing print bounds and calibrated ZIP print exports. |
| **FR08** | AI-Powered Background Removal | The system shall provide AI-powered background removal that generates transparent PNG output while preserving the original uploaded image. The system shall present a preview of the processed image with accept and reject controls before applying the change. |
| **FR09** | AI-Powered Image Upscaling | The system shall provide AI-powered image upscaling for low-resolution artwork while preserving the original uploaded image and preserving transparency when upscaling transparent artwork. The system shall display a before/after comparison, provide accept and reject controls for enhanced images, and recalculate effective DPI for the upscaled result. The system shall clearly distinguish between increased pixel resolution and recovery of actual image detail, and shall not guarantee recovery of original image details or print quality. |
| **FR10** | Project Management | The system shall allow users to save, retrieve, and manage customization projects. |
| **FR11** | Undo and Redo | The system shall support undoing and redoing design changes made during customization. |
| **FR12** | Design Export | The system shall allow users to export customized garment designs. |
| **FR13** | Quotation Requests | The system shall allow users to submit quotation requests containing design information and customer requirements. |

---

## 6. Non-Functional Requirements

*(Note: In accordance with prototype scoping, no arbitrary numerical performance targets are specified in this version of the SRS.)*

### 6.1 Performance

- **NFR-P1 (Interactive Responsiveness):** Frontend interactions—including 3D camera manipulation, garment appearance updates, 2D artwork editor interactions, and real-time synchronization between the 2D editor and 3D garment preview—shall remain responsive during normal use.
- **NFR-P2 (Non-Blocking Processing):** Long-running backend operations, particularly AI background removal and AI image upscaling, shall be handled without freezing the frontend interface and shall communicate processing state clearly to the user.
- **NFR-P3 (Efficient Updates):** Rendering, texture updates, and API interactions should avoid redundant processing and unnecessary data transfers where practical.

### 6.2 Usability

- **NFR-U1 (Intuitive Controls):** Controls for selecting garment surfaces, editing artwork in the 2D editor, adjusting garment colour, switching Studio/Cinematic lighting modes, configuring turntable speed (Off, Slow, Normal, Fast), and reviewing physical measurements shall be clearly organized and easy to understand.
- **NFR-U2 (Actionable Feedback):** Validation states—including low-resolution warnings, effective DPI readings, and percentage of artwork outside the printable area—shall be displayed clearly alongside the customization workflow.
- **NFR-U3 (Review Before Commit for AI Tools):** Both AI background removal and AI image upscaling shall present clear previews or before/after comparisons with explicit accept/reject controls so users maintain full control over their artwork. For upscaled images, UI messaging shall clearly distinguish increased pixel resolution from recovery of actual image detail.
- **NFR-U4 (Reversible Editing):** Undo and redo controls shall allow users to recover cleanly from accidental design edits.

### 6.3 Security

- **NFR-S1 (Input and Upload Validation):** All uploaded artwork files and API request payloads shall be validated on the backend before processing or persistence.
- **NFR-S2 (Credential and Secret Protection):** Database credentials, API keys, and environment-specific secrets shall never be hardcoded in source files or committed to version control.
- **NFR-S3 (Safe Data Access):** Backend database interactions shall use parameterized queries via the ORM (SQLAlchemy) and structured request validation (FastAPI) to mitigate injection and malformed-input risks.
- **NFR-S4 (Safe File Handling):** Stored artwork files, processed outputs, and exported assets shall be managed safely on the backend to prevent unsafe file access or path traversal.
- **NFR-S5 (Protection Against Unauthorized Access):** The system shall prevent unauthorized access to saved projects, artwork files (original and processed), and customer quotation information. The specific authentication and authorization mechanism shall be determined during detailed design.

### 6.4 Maintainability

- **NFR-M1 (Modular Architecture):** Frontend and backend codebases shall follow a modular, readable, and maintainable structure with clear separation of concerns across UI components, 2D editing, 3D visualization, state management, API routes, services, and data access layers.
- **NFR-M2 (Managed Schema Evolution):** Relational database schema changes shall be tracked and applied through versioned migrations (Alembic).
- **NFR-M3 (Documentation Alignment):** Requirements, architecture, component design, database schema, and API documentation shall remain consistent with the implemented codebase.

### 6.5 Reliability

- **NFR-R1 (Original Asset Preservation):** Original uploaded artwork images shall be preserved throughout editing, AI background removal, and AI upscaling so that destructive data loss does not occur.
- **NFR-R2 (Graceful Error Handling):** Upload failures, validation errors, network issues, and AI processing failures shall be caught and reported clearly without crashing the application or corrupting saved project state.
- **NFR-R3 (Data Integrity):** Saved projects and submitted quotation requests shall be persisted reliably in PostgreSQL with consistent references to associated design data.

---

## 7. Proposed Technology Stack

The following technology stack is proposed for the prototype:

| Layer / Capability | Proposed Technologies |
| :--- | :--- |
| **Frontend Framework & Styling** | React, TypeScript, Vite, Tailwind CSS |
| **3D Visualization** | Three.js, React Three Fiber |
| **Frontend State Management** | Zustand |
| **Backend Framework** | Python, FastAPI |
| **Database** | PostgreSQL |
| **ORM & Database Migrations** | SQLAlchemy, Alembic |
| **Image Processing** | Pillow, OpenCV |
| **AI Background Removal** | `rembg` (`u2net.onnx` via CPU `onnxruntime`) |
| **AI Image Upscaling** | Real-ESRGAN (`realesr-general-x4v3.pth` via `spandrel` + CPU PyTorch) |

> **Implementation & Feasibility Status:** All stack technologies above were tested and verified in the local Linux CPU prototype (`rembg` `u2net.onnx` and official `xinntao/Real-ESRGAN` `realesr-general-x4v3.pth` loaded safely via `spandrel` + CPU PyTorch `weights_only=True` for Python 3.12 / NumPy 2.5 compatibility without CUDA). CPU inference latency remains hardware-dependent, and mandatory authentication/authorization (`NFR-S5`) plus asynchronous AI job queuing remain deferred prior to any networked deployment.

---

## 8. Constraints and Assumptions

To avoid conflating confirmed requirements with working design premises, confirmed project constraints and engineering assumptions are listed separately below.

### 8.1 Confirmed Project and Scope Constraints

- **C1 — Initial Garment Focus:** The prototype initially focuses solely on T-shirts.
- **C2 — Provisional Multi-Size Physical Reference (Default Size M):** Garment size **M** serves as the default initial physical measurement reference and backward-compatible baseline. Extended prototype support covers sizes **S, M, L, XL, and XXL** using clearly labeled **provisional flat-garment calibrations** (flat chest width pit-to-pit rather than body chest circumference; unverified for physical manufacturing). Live 2D annotations report planar projected distances in centimetres (or unwrapped exterior sleeve circumference distances for sleeves) rather than curved 3D fabric surface geodesics, and return `null` / unavailable honestly when calibration data is absent. Extended visual preview coverage—including continuous 360-degree exterior sleeve wrapping—does not imply that full-surface or full-wrap printing is supported by every manufacturing process; calibrated printable boundaries remain authoritative for print validation, quotation snapshots, and production ZIP exports.
- **C3 — Preservation of Original Uploads:** Original uploaded images must always be preserved and must not be overwritten by editing or AI processing operations.
- **C4 — Responsive Frontend Interaction:** Frontend interactions must remain responsive during garment visualization, 2D editing, and real-time 3D preview synchronization.
- **C5 — AI Upscaling Limitation:** AI upscaling must clearly distinguish between increased pixel resolution and recovery of actual image detail, and must not guarantee recovery of original image details or print quality.
- **C6 — AI Compatibility and Hardware Testing:** AI library compatibility (`rembg`, Real-ESRGAN) and local/server hardware requirements must be tested prior to finalizing integration.
- **C7 — Technology Feasibility:** All proposed technologies are subject to implementation feasibility.

### 8.2 Engineering Assumptions *(Separate from Confirmed Requirements)*

The following items are **engineering assumptions** made to support architectural and implementation planning. They are **not confirmed requirements** and may be adjusted during detailed design, development, and testing:

- **A1 — Single Artwork Placement per Surface *(Provisional Engineering Scope Assumption)*:** The initial prototype assumes support for one artwork placement per garment surface (front, back, left sleeve, right sleeve) as a provisional engineering scope assumption rather than a founder-specified requirement. This assumption may be revisited if multi-artwork placement on a single surface is needed.
- **A2 — Client Browser Capabilities:** Users are assumed to access the application on a modern desktop web browser with WebGL support sufficient for interactive Three.js / React Three Fiber rendering and real-time 2D-to-3D preview synchronization.
- **A3 — 3D T-Shirt Asset Readiness:** It is assumed that a suitably UV-mapped 3D T-shirt model can be authored or sourced with separable printable regions corresponding to the front, back, left sleeve, and right sleeve, calibrated to size M physical dimensions and garment reference points (such as the collar).
- **A4 — Backend Execution of AI Workloads:** It is assumed that Python-based image processing and AI inference (`rembg`, Real-ESRGAN) will execute on the backend server rather than in the client browser, subject to hardware availability and compatibility testing.
- **A5 — Asset Storage Strategy:** It is assumed that binary image assets (original uploads, AI-processed outputs, and exported designs) will be stored in backend-managed file storage while structured project, artwork, and quotation metadata is stored in PostgreSQL.
- **A6 — Print Validation and Reference Calibration:** Specific numeric validation constants (such as exact printable-area dimensions per surface for size M, exact garment reference-point definitions per surface, and the low-resolution effective DPI warning threshold) are assumed to be defined and calibrated during detailed design and implementation rather than fixed in SRS v1.0.
- **A7 — Access Control Mechanism:** The specific authentication and authorization mechanism used to satisfy **NFR-S5** (protecting saved projects, artwork files, and customer quotation information) is assumed to be selected during detailed design rather than mandated in SRS v1.0.
- **A8 — Prototype Deployment Context:** As an internship prototype, initial development and evaluation are assumed to target a local or controlled demonstration environment rather than a large-scale production deployment.
