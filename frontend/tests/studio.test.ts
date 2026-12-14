/**
 * Automated frontend unit tests (run via Node's built-in `node --test`, zero extra deps).
 *
 * Covers:
 * - Frontend/backend DPI, ROUND_HALF_UP, rotation, and rotated out-of-bounds parity
 * - Uncalibrated null handling
 * - Independent four-surface state isolation
 * - Undo/redo semantics & single-gesture history grouping
 * - Placement locking & aspect-ratio locking
 * - Stale async UploadContext rejection & active-surface independence
 * - Stale save localRevision protection
 * - Procedural 3D T-shirt geometry & four UV print mesh validity
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'

import {
  CAMERA_MAX_DISTANCE,
  CAMERA_MAX_POLAR_ANGLE,
  CAMERA_MIN_DISTANCE,
  CAMERA_MIN_POLAR_ANGLE,
  advanceCameraOrbitalTransition,
  createCameraOrbitalTransition,
} from '../src/utils/cameraTransition.ts'
import {
  computeInitialPlacementSizeCm,
  computeRotatedOutOfBoundsPercentage,
  evaluateSurfaceValidation,
  normalizeDimensionCm,
  normalizeRotationDeg,
  roundHalfUp2,
} from '../src/utils/printValidation.ts'
import {
  CAMERA_PRESETS,
  createProceduralTShirtGeometries,
} from '../src/utils/tshirtGeometry.ts'
import { computeAdaptiveCottonPalette } from '../src/utils/fabricMaterials.ts'
import {
  GARMENT_SIZE_ORDER,
  PROVISIONAL_SIZE_CHART,
  buildSurfacePlanarGeometryCm,
  extractGarment3DSizeParams,
} from '../src/utils/garmentCalibration.ts'
import { computePlanarArtworkMeasurements } from '../src/utils/garmentMeasurements.ts'
import {
  resolveBackendAssetUrl,
  serializeSurfacesToApi,
} from '../src/services/apiClient.ts'
import {
  clearArtworkAssetCache,
  getCachedArtworkAsset,
  loadArtworkAsset,
  retainArtworkAsset,
} from '../src/utils/artworkAssetCache.ts'
import { useDesignStore } from '../src/store/useDesignStore.ts'
import type {
  ArtworkUploadResponseDto,
  GarmentRecord,
  GarmentSurfaceConfig,
  ProjectResponseDto,
} from '../src/types/api.ts'

const PROVISIONAL_CONFIG: GarmentSurfaceConfig = {
  calibration_status: 'provisional',
  print_validation: {
    low_resolution_dpi_threshold: 150,
    recommended_dpi_threshold: 300,
    threshold_status: 'provisional',
  },
  surfaces: {
    front: {
      label: 'Front',
      printable_width_cm: 30,
      printable_height_cm: 40,
      reference_point: {
        name: 'collar',
        label: 'Below Front Collar',
        origin_offset_y_cm: 7,
        center_x_cm: 15,
      },
    },
    back: {
      label: 'Back',
      printable_width_cm: 30,
      printable_height_cm: 40,
      reference_point: {
        name: 'collar',
        label: 'Below Back Collar',
        origin_offset_y_cm: 6,
        center_x_cm: 15,
      },
    },
    left_sleeve: {
      label: 'Left Sleeve',
      printable_width_cm: 10,
      printable_height_cm: 10,
      reference_point: {
        name: 'shoulder_seam',
        label: 'Below Shoulder Seam',
        origin_offset_y_cm: 5,
        center_x_cm: 5,
      },
    },
    right_sleeve: {
      label: 'Right Sleeve',
      printable_width_cm: 10,
      printable_height_cm: 10,
      reference_point: {
        name: 'shoulder_seam',
        label: 'Below Shoulder Seam',
        origin_offset_y_cm: 5,
        center_x_cm: 5,
      },
    },
  },
}

const SAMPLE_GARMENT: GarmentRecord = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Classic Crew-Neck T-Shirt',
  size: 'M',
  calibration_version: 1,
  model_url: 'procedural://classic-crewneck-tshirt-m-v1',
  surface_config: PROVISIONAL_CONFIG,
}

function makeUploadResponse(
  id: string,
  projectId: string,
  surface: 'front' | 'back' | 'left_sleeve' | 'right_sleeve',
  operationId: string,
): ArtworkUploadResponseDto {
  return {
    id,
    project_id: projectId,
    parent_artwork_id: null,
    original_artwork_id: id,
    processing_type: 'original',
    width_px: 1200,
    height_px: 900,
    has_transparency: true,
    file_url: `/api/v1/artworks/${id}/file`,
    created_at: '2026-12-13T15:00:00Z',
    context: {
      project_id: projectId,
      surface,
      operation_id: operationId,
    },
  }
}

test('print validation matches backend ROUND_HALF_UP, DPI, unrounded threshold, and rotated bounds', () => {
  // Post-rounding dimension bounds (docs/API.md §6)
  assert.equal(normalizeDimensionCm(0.004), null)
  assert.equal(normalizeDimensionCm(0.005), 0.01)
  assert.equal(normalizeDimensionCm(999999.994), 999999.99)
  assert.equal(normalizeDimensionCm(999999.995), null)
  assert.equal(normalizeDimensionCm(Number.NaN), null)
  assert.equal(roundHalfUp2(18.505), 18.51)

  // Rotation normalization into [0.0, 360.0)
  assert.equal(normalizeRotationDeg(-45), 315)
  assert.equal(normalizeRotationDeg(360), 0)
  assert.equal(normalizeRotationDeg(-0), 0)

  // DPI parity with docs/API.md §2.6: 600x462 px at 18.50 x 14.25 cm
  const lowDpi = evaluateSurfaceValidation(
    {
      activeVariantId: 'art-1',
      originalAssetId: 'art-1',
      activeVariantType: 'original',
      fileUrl: '/api/v1/artworks/art-1/file',
      pixelWidth: 600,
      pixelHeight: 462,
      hasTransparency: false,
      x: 0.5,
      y: 0.5,
      widthCm: 18.5,
      heightCm: 14.25,
      rotation: 0,
      aspectRatioLocked: true,
      isLocked: false,
    },
    'front',
    PROVISIONAL_CONFIG,
  )
  assert.ok(lowDpi)
  assert.equal(lowDpi.horizontalDpi, 82.38)
  assert.equal(lowDpi.verticalDpi, 82.35)
  assert.equal(lowDpi.effectiveDpi, 82.35)
  assert.equal(lowDpi.lowResolutionWarning, true)
  assert.equal(lowDpi.outOfBoundsPercentage, 0)

  // Unrounded effective DPI boundary: 17716 * 2.54 / 300.00 = 149.99546... rounds to 150.00
  // yet threshold comparison MUST evaluate unrounded < 150.0 -> true
  const edgeDpi = evaluateSurfaceValidation(
    {
      activeVariantId: 'art-edge',
      originalAssetId: 'art-edge',
      activeVariantType: 'original',
      fileUrl: '/api/v1/artworks/art-edge/file',
      pixelWidth: 17716,
      pixelHeight: 17716,
      hasTransparency: true,
      x: 0.5,
      y: 0.5,
      widthCm: 300,
      heightCm: 300,
      rotation: 0,
      aspectRatioLocked: true,
      isLocked: false,
    },
    'front',
    PROVISIONAL_CONFIG,
  )
  assert.ok(edgeDpi)
  assert.equal(edgeDpi.effectiveDpi, 150)
  assert.equal(edgeDpi.lowResolutionWarning, true)

  // Rotated out-of-bounds polygon clipping
  const oob0 = computeRotatedOutOfBoundsPercentage({
    positionX: 0.5,
    positionY: 0.5,
    widthCm: 30,
    heightCm: 10,
    rotationDeg: 0,
    printableWidthCm: 30,
    printableHeightCm: 40,
  })
  const oob35 = computeRotatedOutOfBoundsPercentage({
    positionX: 0.5,
    positionY: 0.5,
    widthCm: 30,
    heightCm: 10,
    rotationDeg: 35,
    printableWidthCm: 30,
    printableHeightCm: 40,
  })
  assert.equal(oob0.outOfBoundsPercentage, 0)
  assert.ok(oob35.outOfBoundsPercentage > 0 && oob35.outOfBoundsPercentage < 50)

  // Uncalibrated garment returns null honestly
  const uncal = evaluateSurfaceValidation(
    {
      activeVariantId: 'art-u',
      originalAssetId: 'art-u',
      activeVariantType: 'original',
      fileUrl: '/api/v1/artworks/art-u/file',
      pixelWidth: 2400,
      pixelHeight: 1848,
      hasTransparency: true,
      x: 0.5,
      y: 0.35,
      widthCm: 18.5,
      heightCm: 14.25,
      rotation: 0,
      aspectRatioLocked: true,
      isLocked: false,
    },
    'front',
    {
      calibration_status: 'uncalibrated',
      surfaces: { front: null, back: null, left_sleeve: null, right_sleeve: null },
    },
  )
  assert.ok(uncal)
  assert.equal(uncal.effectiveDpi, 329.4)
  assert.equal(uncal.lowResolutionWarning, null)
  assert.equal(uncal.outOfBoundsPercentage, null)
  assert.equal(uncal.referenceOffsetsCm, null)
  assert.ok(uncal.warnings.includes('CALIBRATION_UNAVAILABLE'))
  assert.ok(uncal.warnings.includes('DPI_THRESHOLD_UNCONFIGURED'))
})

test('useDesignStore enforces surface isolation, single-gesture undo/redo, locks, and async upload safety', () => {
  const store = useDesignStore.getState()
  store.resetToNewProject()
  store.setGarments([SAMPLE_GARMENT])

  const projectId = '22222222-2222-4222-8222-222222222222'
  const draftDto: ProjectResponseDto = {
    id: projectId,
    garment_id: SAMPLE_GARMENT.id,
    calibration_version: 1,
    name: 'Untitled Project',
    garment_color: '#F8FAFC',
    status: 'draft',
    surfaces: { front: null, back: null, left_sleeve: null, right_sleeve: null },
    artworks: [],
    created_at: '2026-12-13T15:00:00Z',
    updated_at: '2026-12-13T15:00:00Z',
  }
  store.attachDraftProject(draftDto)

  // Active-surface independence: start upload on front, switch active surface to back, complete front upload
  const frontCtx = { operationId: 'op-front-1', projectId, surface: 'front' as const }
  useDesignStore.getState().startSurfaceUpload(frontCtx, 'logo.png')
  useDesignStore.getState().setActiveSurface('back')
  const applied = useDesignStore
    .getState()
    .completeSurfaceUpload(
      frontCtx,
      makeUploadResponse('33333333-3333-4333-8333-333333333331', projectId, 'front', 'op-front-1'),
    )
  assert.equal(applied, true)
  assert.ok(useDesignStore.getState().surfaces.front !== null)
  assert.equal(useDesignStore.getState().surfaces.back, null)
  assert.equal(useDesignStore.getState().surfaces.left_sleeve, null)
  assert.equal(useDesignStore.getState().surfaces.right_sleeve, null)

  // Superseded operationId rejected cleanly
  const staleCtx = { operationId: 'op-front-stale', projectId, surface: 'front' as const }
  const newerCtx = { operationId: 'op-front-new', projectId, surface: 'front' as const }
  useDesignStore.getState().startSurfaceUpload(staleCtx, 'old.png')
  useDesignStore.getState().startSurfaceUpload(newerCtx, 'new.png')
  const staleApplied = useDesignStore
    .getState()
    .completeSurfaceUpload(
      staleCtx,
      makeUploadResponse('33333333-3333-4333-8333-333333333399', projectId, 'front', 'op-front-stale'),
    )
  assert.equal(staleApplied, false)
  assert.equal(
    useDesignStore.getState().surfaces.front?.activeVariantId,
    '33333333-3333-4333-8333-333333333331',
  )

  // Continuous drag gesture produces ONE undo history entry
  const pastBeforeDrag = useDesignStore.getState().past.length
  const initialX = useDesignStore.getState().surfaces.front!.x
  useDesignStore.getState().beginTransformGesture()
  useDesignStore.getState().updateSurfaceTransformLive('front', { x: 0.55 })
  useDesignStore.getState().updateSurfaceTransformLive('front', { x: 0.62 })
  useDesignStore.getState().updateSurfaceTransformLive('front', { x: 0.7 })
  useDesignStore.getState().commitTransformGesture()
  assert.equal(useDesignStore.getState().past.length, pastBeforeDrag + 1)
  assert.equal(useDesignStore.getState().surfaces.front!.x, 0.7)

  // Undo restores pre-drag state; Redo re-applies; new edit clears redo stack
  useDesignStore.getState().undo()
  assert.equal(useDesignStore.getState().surfaces.front!.x, initialX)
  assert.equal(useDesignStore.getState().future.length, 1)
  useDesignStore.getState().redo()
  assert.equal(useDesignStore.getState().surfaces.front!.x, 0.7)
  useDesignStore.getState().undo()
  useDesignStore.getState().setGarmentColor('#1E293B')
  assert.equal(useDesignStore.getState().future.length, 0)

  // Aspect-ratio lock maintains ratio when editing widthCm
  const beforeW = useDesignStore.getState().surfaces.front!.widthCm
  const beforeH = useDesignStore.getState().surfaces.front!.heightCm
  const ratio = beforeW / beforeH
  useDesignStore.getState().setSurfaceNumericDimensions('front', { widthCm: 20 })
  const afterH = useDesignStore.getState().surfaces.front!.heightCm
  assert.ok(Math.abs(20 / afterH - ratio) < 0.02)

  // Placement lock blocks mutations
  useDesignStore.getState().toggleSurfaceLock('front')
  assert.equal(useDesignStore.getState().surfaces.front!.isLocked, true)
  useDesignStore.getState().setSurfaceNumericTransform('front', { x: 0.9, rotation: 90 })
  assert.notEqual(useDesignStore.getState().surfaces.front!.rotation, 90)

  // Stale-save localRevision protection
  const saveRev = useDesignStore.getState().markSaveStarted()
  useDesignStore.getState().setGarmentColor('#1D3557') // Newer edit while save is in flight
  useDesignStore.getState().markSaveSucceeded(saveRev, { ...draftDto, status: 'saved' })
  assert.equal(useDesignStore.getState().hasUnsavedChanges, true)

  // Wrong-project stale upload rejected after reset
  useDesignStore.getState().resetToNewProject()
  const wrongProjApplied = useDesignStore
    .getState()
    .completeSurfaceUpload(
      newerCtx,
      makeUploadResponse('33333333-3333-4333-8333-333333333388', projectId, 'front', 'op-front-new'),
    )
  assert.equal(wrongProjApplied, false)
})

test('procedural 3D T-shirt geometry builds valid meshes and non-degenerate UVs for all four surfaces', () => {
  const geo = createProceduralTShirtGeometries()
  try {
    const meshes = [
      geo.torso,
      geo.collar,
      geo.innerLining,
      geo.neckTape,
      geo.leftSleeve,
      geo.rightSleeve,
      geo.sleeveCaps,
      geo.hemRings,
      geo.printMeshes.front,
      geo.printMeshes.back,
      geo.printMeshes.left_sleeve,
      geo.printMeshes.right_sleeve,
    ]
    for (const mesh of meshes) {
      const pos = mesh.getAttribute('position')
      const normal = mesh.getAttribute('normal')
      assert.ok(pos.count > 50, 'Expected sufficient geometry resolution')
      assert.equal(normal.count, pos.count)
      for (let i = 0; i < pos.count; i += 1) {
        assert.ok(Number.isFinite(pos.getX(i)))
        assert.ok(Number.isFinite(pos.getY(i)))
        assert.ok(Number.isFinite(pos.getZ(i)))
      }
    }

    // Verify AO vertex colors exist and stay strictly within physical shading range
    for (const shadedMesh of [geo.torso, geo.leftSleeve, geo.rightSleeve, geo.collar, geo.printMeshes.front]) {
      const colorAttr = shadedMesh.getAttribute('color')
      assert.ok(colorAttr && colorAttr.count === shadedMesh.getAttribute('position').count)
      for (let i = 0; i < colorAttr.count; i += 1) {
        const ao = colorAttr.getX(i)
        assert.ok(ao >= 0.1 && ao <= 1.001, `AO value out of range: ${ao}`)
      }
    }

    // Adaptive cotton cloth palette preserves realistic shading across white, black, and colors
    const whitePal = computeAdaptiveCottonPalette('#F8FAFC')
    const blackPal = computeAdaptiveCottonPalette('#111827')
    const crimsonPal = computeAdaptiveCottonPalette('#991B1B')
    assert.ok(blackPal.sheenStrength > whitePal.sheenStrength, 'Dark cotton should have stronger microfiber grazing sheen')
    assert.ok(new THREE.Color(whitePal.innerLiningHex).getHSL({ h: 0, s: 0, l: 0 }).l > 0.5, 'White shirt interior lining should stay light shadowed cotton')
    assert.ok(new THREE.Color(crimsonPal.bodyHex).r > new THREE.Color(crimsonPal.bodyHex).b)

    // Thin-shell solidification invariants: hollow bottom opening (zero center cap disc) and strictly opposed normals
    const innerPos = geo.innerLining.getAttribute('position')
    const innerNorm = geo.innerLining.getAttribute('normal')
    let midTorsoInnerChecked = 0
    for (let i = 0; i < innerPos.count; i += 1) {
      const x = innerPos.getX(i)
      const y = innerPos.getY(i)
      const z = innerPos.getZ(i)
      // Bottom opening must be genuinely hollow (no flat plug disc near center axis)
      if (y < -0.15) {
        assert.ok(
          Math.hypot(x, z) > 0.06,
          `Bottom hem interior should be hollow, found vertex near center axis at (${x}, ${y}, ${z})`,
        )
      }
      // Mid-torso inner walls must face strictly inward toward central spine
      if (y > -0.25 && y < 0.05) {
        const nx = innerNorm.getX(i)
        const nz = innerNorm.getZ(i)
        assert.ok(
          x * nx + z * nz < 0,
          `Interior torso normal should point inward at (${x}, ${y}, ${z})`,
        )
        midTorsoInnerChecked += 1
      }
    }
    assert.ok(midTorsoInnerChecked > 500, 'Expected dense continuous solidified torso interior')

    // Exterior mid-torso normals must point strictly outward
    const outerPos = geo.torso.getAttribute('position')
    const outerNorm = geo.torso.getAttribute('normal')
    let midTorsoOuterChecked = 0
    for (let i = 0; i < outerPos.count; i += 1) {
      const x = outerPos.getX(i)
      const y = outerPos.getY(i)
      const z = outerPos.getZ(i)
      if (y > -0.25 && y < 0.05) {
        const nx = outerNorm.getX(i)
        const nz = outerNorm.getZ(i)
        assert.ok(
          x * nx + z * nz > 0,
          `Exterior torso normal should point outward at (${x}, ${y}, ${z})`,
        )
        midTorsoOuterChecked += 1
      }
    }
    assert.ok(midTorsoOuterChecked > 500)

    for (const surface of ['front', 'back', 'left_sleeve', 'right_sleeve'] as const) {
      const printMesh = geo.printMeshes[surface]
      const uv = printMesh.getAttribute('uv')
      const pos = printMesh.getAttribute('position')
      assert.ok(uv && uv.count > 100)
      assert.ok(pos && pos.count === uv.count)
      let minU = Infinity
      let maxU = -Infinity
      let minV = Infinity
      let maxV = -Infinity
      for (let i = 0; i < uv.count; i += 1) {
        minU = Math.min(minU, uv.getX(i))
        maxU = Math.max(maxU, uv.getX(i))
        minV = Math.min(minV, uv.getY(i))
        maxV = Math.max(maxV, uv.getY(i))
      }
      // Torso UVs keep a transparent safety margin inside (0, 1); 360° sleeve UVs span exact [0, 1]
      // horizontally (meeting seamlessly at the underarm seam) with a vertical margin in (0, 1).
      if (surface === 'front' || surface === 'back') {
        assert.ok(minU > 0 && minU < 0.25, `${surface} minU=${minU}`)
        assert.ok(maxU > 0.75 && maxU < 1, `${surface} maxU=${maxU}`)
      } else {
        assert.equal(minU, 0, `${surface} must start cleanly at underarm seam u=0`)
        assert.equal(maxU, 1, `${surface} must complete full 360-degree wrap to u=1`)
        // All 512 subdivided exterior sleeve quads must be present (zero missing underside/shoulder faces)
        assert.equal(uv.count, 512 * 4, `${surface} must include all 512 exterior quads`)
        // Verify ZERO quads straddle the underarm seam (max per-quad deltaU <= 0.12)
        for (let q = 0; q < uv.count; q += 4) {
          const us = [uv.getX(q), uv.getX(q + 1), uv.getX(q + 2), uv.getX(q + 3)]
          const spanU = Math.max(...us) - Math.min(...us)
          assert.ok(spanU <= 0.12, `${surface} quad ${q / 4} straddled UV seam (spanU=${spanU})`)
        }
      }
      assert.ok(minV > 0 && minV < 0.15, `${surface} minV=${minV}`)
      assert.ok(maxV > 0.85 && maxV < 1, `${surface} maxV=${maxV}`)

      // Verify front/back extended print overlays span well beyond the 30x40cm manufacturing box
      // without bleeding onto the opposite torso side, and sleeves stay strictly on their own side
      printMesh.computeBoundingBox()
      const pb = printMesh.boundingBox!
      if (surface === 'front') {
        assert.ok(pb.max.x - pb.min.x > 0.44, 'Front overlay must extend across full torso width (>30cm)')
        assert.ok(pb.max.y - pb.min.y > 0.60, 'Front overlay must extend from collar/shoulders to bottom hem (>40cm)')
        assert.ok(pb.min.z > -0.04, 'Front overlay must not wrap onto the back torso')
      } else if (surface === 'back') {
        assert.ok(pb.max.x - pb.min.x > 0.44, 'Back overlay must extend across full torso width (>30cm)')
        assert.ok(pb.max.y - pb.min.y > 0.60, 'Back overlay must extend from back neckline to bottom hem (>40cm)')
        assert.ok(pb.max.z < 0.04, 'Back overlay must not wrap onto the front torso')
      } else if (surface === 'left_sleeve') {
        assert.ok(pb.min.x > 0.18, 'Left sleeve overlay must not bleed onto torso')
        assert.ok(pb.min.z < -0.04 && pb.max.z > 0.04, 'Left sleeve must wrap full front & back faces')
      } else {
        assert.ok(pb.max.x < -0.18, 'Right sleeve overlay must not bleed onto torso')
        assert.ok(pb.min.z < -0.04 && pb.max.z > 0.04, 'Right sleeve must wrap full front & back faces')
      }
    }
  } finally {
    geo.dispose()
  }
})

test('useDesignStore AI async correlation, accept/reject transitions, DPI recalculation, and undo/redo', () => {
  const store = useDesignStore.getState()
  store.resetToNewProject()
  store.setGarments([SAMPLE_GARMENT])

  const projectId = '22222222-2222-4222-8222-222222222299'
  const origId = '33333333-3333-4333-8333-333333333310'
  const bgId = '33333333-3333-4333-8333-333333333311'
  const enhId = '33333333-3333-4333-8333-333333333312'
  const replacementId = '33333333-3333-4333-8333-333333333313'

  const draftDto: ProjectResponseDto = {
    id: projectId,
    garment_id: SAMPLE_GARMENT.id,
    calibration_version: 1,
    name: 'AI State Test',
    garment_color: '#1D3557',
    status: 'draft',
    surfaces: { front: null, back: null, left_sleeve: null, right_sleeve: null },
    artworks: [],
    created_at: '2026-12-13T10:00:00Z',
    updated_at: '2026-12-13T10:00:00Z',
  }
  store.attachDraftProject(draftDto)

  // Upload opaque original (600x450) on front
  const upCtx = { operationId: 'op-up-1', projectId, surface: 'front' as const }
  useDesignStore.getState().startSurfaceUpload(upCtx, 'logo.jpg')
  const attached = useDesignStore.getState().completeSurfaceUpload(upCtx, {
    id: origId,
    project_id: projectId,
    parent_artwork_id: null,
    original_artwork_id: origId,
    processing_type: 'original',
    width_px: 600,
    height_px: 450,
    has_transparency: false,
    file_url: `/api/v1/artworks/${origId}/file`,
    created_at: '2026-12-13T10:00:01Z',
    context: { project_id: projectId, surface: 'front', operation_id: 'op-up-1' },
  })
  assert.equal(attached, true)

  // Set explicit placement & rotation to verify preservation on Accept
  useDesignStore.getState().setSurfaceNumericDimensions('front', { widthCm: 15, heightCm: 11.25 })
  useDesignStore.getState().setSurfaceNumericTransform('front', { x: 0.42, y: 0.38, rotation: 15 })
  const beforePlacement = useDesignStore.getState().surfaces.front!
  const beforeVal = evaluateSurfaceValidation(beforePlacement, 'front', SAMPLE_GARMENT.surface_config)!
  assert.equal(beforeVal.effectiveDpi, 101.6)

  // Start background removal on front, then switch activeSurface to back (must NOT invalidate!)
  const bgCtx = {
    operationId: 'op-bg-1',
    projectId,
    surface: 'front' as const,
    sourceArtworkId: origId,
  }
  useDesignStore.getState().startSurfaceAIOperation(bgCtx, 'remove_background', null)
  useDesignStore.getState().setActiveSurface('back', false)
  assert.equal(useDesignStore.getState().activeSurface, 'back')

  const origMeta = {
    id: origId,
    project_id: projectId,
    parent_artwork_id: null,
    original_artwork_id: origId,
    processing_type: 'original' as const,
    width_px: 600,
    height_px: 450,
    has_transparency: false,
    file_url: `/api/v1/artworks/${origId}/file`,
    created_at: '2026-12-13T10:00:01Z',
  }
  const bgMeta = {
    id: bgId,
    project_id: projectId,
    parent_artwork_id: origId,
    original_artwork_id: origId,
    processing_type: 'background_removed' as const,
    width_px: 600,
    height_px: 450,
    has_transparency: true,
    file_url: `/api/v1/artworks/${bgId}/file`,
    created_at: '2026-12-13T10:00:05Z',
  }

  const bgCompleted = useDesignStore.getState().completeSurfaceAIOperation(bgCtx, {
    kind: 'remove_background',
    sourceArtwork: origMeta,
    resultArtwork: bgMeta,
    scale: null,
    dpiComparison: null,
    qualityNotice: null,
  })
  assert.equal(bgCompleted, true, 'Switching activeSurface alone must keep AI operation valid')
  assert.equal(useDesignStore.getState().aiPreviews.front?.resultArtwork.id, bgId)
  assert.equal(useDesignStore.getState().surfaces.front?.activeVariantId, origId, 'Preview must not auto-replace artwork before Accept')

  // Reject discards preview while keeping current artwork intact
  useDesignStore.getState().rejectSurfaceAIPreview('front')
  assert.equal(useDesignStore.getState().aiPreviews.front, null)
  assert.equal(useDesignStore.getState().surfaces.front?.activeVariantId, origId)

  // Re-run and Accept background removal -> updates front with one undo entry, keeps placement intact
  const bgCtx2 = { ...bgCtx, operationId: 'op-bg-2' }
  useDesignStore.getState().startSurfaceAIOperation(bgCtx2, 'remove_background', null)
  assert.equal(
    useDesignStore.getState().completeSurfaceAIOperation(bgCtx2, {
      kind: 'remove_background',
      sourceArtwork: origMeta,
      resultArtwork: bgMeta,
      scale: null,
      dpiComparison: null,
      qualityNotice: null,
    }),
    true,
  )
  const pastLenBeforeAccept = useDesignStore.getState().past.length
  assert.equal(useDesignStore.getState().acceptSurfaceAIPreview('front'), true)
  const afterBg = useDesignStore.getState().surfaces.front!
  assert.equal(afterBg.activeVariantId, bgId)
  assert.equal(afterBg.originalAssetId, origId)
  assert.equal(afterBg.activeVariantType, 'background_removed')
  assert.equal(afterBg.hasTransparency, true)
  assert.equal(afterBg.widthCm, 15)
  assert.equal(afterBg.heightCm, 11.25)
  assert.equal(afterBg.x, 0.42)
  assert.equal(afterBg.y, 0.38)
  assert.equal(afterBg.rotation, 15)
  assert.equal(useDesignStore.getState().past.length, pastLenBeforeAccept + 1)

  // Chain 2x AI enhancement on unsaved accepted background_removed variant
  const enhCtx = {
    operationId: 'op-enh-1',
    projectId,
    surface: 'front' as const,
    sourceArtworkId: bgId,
  }
  const enhMeta = {
    id: enhId,
    project_id: projectId,
    parent_artwork_id: bgId,
    original_artwork_id: origId,
    processing_type: 'enhanced' as const,
    width_px: 1200,
    height_px: 900,
    has_transparency: true,
    file_url: `/api/v1/artworks/${enhId}/file`,
    created_at: '2026-12-13T10:00:10Z',
  }
  useDesignStore.getState().startSurfaceAIOperation(enhCtx, 'upscale', 2)
  assert.equal(
    useDesignStore.getState().completeSurfaceAIOperation(enhCtx, {
      kind: 'upscale',
      sourceArtwork: bgMeta,
      resultArtwork: enhMeta,
      scale: 2,
      dpiComparison: null,
      qualityNotice: 'Upscaling increases pixel resolution only.',
    }),
    true,
  )
  assert.equal(useDesignStore.getState().acceptSurfaceAIPreview('front'), true)
  const afterEnh = useDesignStore.getState().surfaces.front!
  assert.equal(afterEnh.activeVariantId, enhId)
  assert.equal(afterEnh.originalAssetId, origId)
  assert.equal(afterEnh.pixelWidth, 1200)
  assert.equal(afterEnh.pixelHeight, 900)
  assert.equal(afterEnh.widthCm, 15)
  assert.equal(afterEnh.heightCm, 11.25)
  const afterEnhVal = evaluateSurfaceValidation(afterEnh, 'front', SAMPLE_GARMENT.surface_config)!
  assert.equal(afterEnhVal.effectiveDpi, 203.2)

  // Undo restores background_removed, second undo restores original, redo restores enhanced
  useDesignStore.getState().undo()
  assert.equal(useDesignStore.getState().surfaces.front?.activeVariantId, bgId)
  useDesignStore.getState().undo()
  assert.equal(useDesignStore.getState().surfaces.front?.activeVariantId, origId)
  useDesignStore.getState().redo()
  assert.equal(useDesignStore.getState().surfaces.front?.activeVariantId, bgId)
  useDesignStore.getState().redo()
  assert.equal(useDesignStore.getState().surfaces.front?.activeVariantId, enhId)

  // Stale rejection: superseding opId and source replacement invalidate older in-flight AI op
  const staleCtx = {
    operationId: 'op-stale',
    projectId,
    surface: 'front' as const,
    sourceArtworkId: enhId,
  }
  useDesignStore.getState().startSurfaceAIOperation(staleCtx, 'upscale', 2)
  const repUpCtx = { operationId: 'op-up-replace', projectId, surface: 'front' as const }
  useDesignStore.getState().startSurfaceUpload(repUpCtx, 'new.png')
  useDesignStore.getState().completeSurfaceUpload(repUpCtx, {
    id: replacementId,
    project_id: projectId,
    parent_artwork_id: null,
    original_artwork_id: replacementId,
    processing_type: 'original',
    width_px: 800,
    height_px: 800,
    has_transparency: true,
    file_url: `/api/v1/artworks/${replacementId}/file`,
    created_at: '2026-12-13T10:00:20Z',
    context: { project_id: projectId, surface: 'front', operation_id: 'op-up-replace' },
  })
  const staleAccepted = useDesignStore.getState().completeSurfaceAIOperation(staleCtx, {
    kind: 'upscale',
    sourceArtwork: enhMeta,
    resultArtwork: enhMeta,
    scale: 2,
    dpiComparison: null,
    qualityNotice: null,
  })
  assert.equal(staleAccepted, false, 'Replacing source artwork must invalidate in-flight AI result')
})

test('serializeSurfacesToApi prepares exact 4-surface payloads for quote and export without mutating store', () => {
  const store = useDesignStore.getState()
  store.resetToNewProject()
  store.setGarments([SAMPLE_GARMENT])

  const projectId = '22222222-2222-4222-8222-222222222255'
  const origId = '33333333-3333-4333-8333-333333333355'
  const enhId = '33333333-3333-4333-8333-333333333356'

  store.attachDraftProject({
    id: projectId,
    garment_id: SAMPLE_GARMENT.id,
    calibration_version: 1,
    name: 'Quote Export Serialization Test',
    garment_color: '#1D3557',
    status: 'draft',
    surfaces: { front: null, back: null, left_sleeve: null, right_sleeve: null },
    artworks: [],
    created_at: '2026-12-13T10:00:00Z',
    updated_at: '2026-12-13T10:00:00Z',
  })

  const ctx = { operationId: 'op-qe-1', projectId, surface: 'front' as const }
  useDesignStore.getState().startSurfaceUpload(ctx, 'art.png')
  useDesignStore.getState().completeSurfaceUpload(ctx, makeUploadResponse(origId, projectId, 'front', 'op-qe-1'))
  useDesignStore.getState().setSurfaceNumericTransform('front', { rotation: -30 })

  // Accept an AI enhanced variant and verify unsaved state serializes activeVariantId + normalized rotation
  const aiCtx = { operationId: 'op-qe-ai', projectId, surface: 'front' as const, sourceArtworkId: origId }
  useDesignStore.getState().startSurfaceAIOperation(aiCtx, 'upscale', 2)
  useDesignStore.getState().completeSurfaceAIOperation(aiCtx, {
    kind: 'upscale',
    sourceArtwork: {
      id: origId,
      project_id: projectId,
      parent_artwork_id: null,
      original_artwork_id: origId,
      processing_type: 'original',
      width_px: 1200,
      height_px: 900,
      has_transparency: true,
      file_url: `/api/v1/artworks/${origId}/file`,
      created_at: '2026-12-13T10:00:01Z',
    },
    resultArtwork: {
      id: enhId,
      project_id: projectId,
      parent_artwork_id: origId,
      original_artwork_id: origId,
      processing_type: 'enhanced',
      width_px: 2400,
      height_px: 1800,
      has_transparency: true,
      file_url: `/api/v1/artworks/${enhId}/file`,
      created_at: '2026-12-13T10:00:05Z',
    },
    scale: 2,
    dpiComparison: null,
    qualityNotice: 'Upscaling increases pixel resolution only.',
  })
  assert.equal(useDesignStore.getState().acceptSurfaceAIPreview('front'), true)

  const revBefore = useDesignStore.getState().localRevision
  const payload = serializeSurfacesToApi(useDesignStore.getState().surfaces)
  assert.deepEqual(Object.keys(payload).sort(), ['back', 'front', 'left_sleeve', 'right_sleeve'])
  assert.equal(payload.front?.artwork_id, enhId)
  assert.equal(payload.front?.rotation, 330)
  assert.equal(payload.back, null)
  assert.equal(payload.left_sleeve, null)
  assert.equal(payload.right_sleeve, null)
  assert.equal(useDesignStore.getState().localRevision, revBefore)
  assert.equal(useDesignStore.getState().hasUnsavedChanges, true)
})

test('markProjectArchived and hydrateProject invalidate stale in-flight uploads and AI ops', () => {
  const store = useDesignStore.getState()
  store.resetToNewProject()
  store.setGarments([SAMPLE_GARMENT])

  const projectA = '22222222-2222-4222-8222-222222222261'
  const projectB = '22222222-2222-4222-8222-222222222262'
  const origA = '33333333-3333-4333-8333-333333333361'

  store.attachDraftProject({
    id: projectA,
    garment_id: SAMPLE_GARMENT.id,
    calibration_version: 1,
    name: 'Archive Race Test',
    garment_color: '#F8FAFC',
    status: 'draft',
    surfaces: { front: null, back: null, left_sleeve: null, right_sleeve: null },
    artworks: [],
    created_at: '2026-12-13T10:00:00Z',
    updated_at: '2026-12-13T10:00:00Z',
  })

  const upCtx = { operationId: 'op-arch-up', projectId: projectA, surface: 'front' as const }
  useDesignStore.getState().startSurfaceUpload(upCtx, 'front.png')
  assert.equal(
    useDesignStore
      .getState()
      .completeSurfaceUpload(upCtx, makeUploadResponse(origA, projectA, 'front', 'op-arch-up')),
    true,
  )

  const aiCtx = {
    operationId: 'op-arch-ai',
    projectId: projectA,
    surface: 'front' as const,
    sourceArtworkId: origA,
  }
  useDesignStore.getState().startSurfaceAIOperation(aiCtx, 'remove_background', null)

  // Archive active project mid-AI operation
  useDesignStore.getState().markProjectArchived(projectA)
  assert.equal(useDesignStore.getState().projectStatus, 'archived')
  assert.equal(useDesignStore.getState().aiOperations.front.status, 'idle')

  const lateAI = useDesignStore.getState().completeSurfaceAIOperation(aiCtx, {
    kind: 'remove_background',
    sourceArtwork: makeUploadResponse(origA, projectA, 'front', 'op-arch-up'),
    resultArtwork: {
      ...makeUploadResponse('33333333-3333-4333-8333-333333333362', projectA, 'front', 'op-arch-up'),
      parent_artwork_id: origA,
      original_artwork_id: origA,
      processing_type: 'background_removed',
    },
    scale: null,
    dpiComparison: null,
    qualityNotice: null,
  })
  assert.equal(lateAI, false, 'Archived project must reject late AI completion')

  // Switching to Project B resets undo/redo history cleanly
  useDesignStore.getState().hydrateProject({
    id: projectB,
    garment_id: SAMPLE_GARMENT.id,
    calibration_version: 1,
    name: 'Project B',
    garment_color: '#1E293B',
    status: 'saved',
    surfaces: { front: null, back: null, left_sleeve: null, right_sleeve: null },
    artworks: [],
    created_at: '2026-12-13T11:00:00Z',
    updated_at: '2026-12-13T11:00:00Z',
  })
  assert.equal(useDesignStore.getState().projectId, projectB)
  assert.equal(useDesignStore.getState().past.length, 0)
  assert.equal(useDesignStore.getState().future.length, 0)
  assert.equal(useDesignStore.getState().hasUnsavedChanges, false)
})

test('garment catalog selection respects project calibration anchoring and uncalibrated fallback', () => {
  const uncalibratedGarment: GarmentRecord = {
    id: '11111111-1111-4111-8111-111111111122',
    name: 'Uncalibrated Tee',
    size: 'M',
    calibration_version: 1,
    model_url: 'procedural://uncalibrated-v1',
    surface_config: {
      calibration_status: 'uncalibrated',
      surfaces: { front: null, back: null, left_sleeve: null, right_sleeve: null },
    },
  }

  const store = useDesignStore.getState()
  store.resetToNewProject()
  store.setGarments([SAMPLE_GARMENT, uncalibratedGarment])
  assert.equal(useDesignStore.getState().garment?.id, SAMPLE_GARMENT.id)

  // Before backend project creation, switching garment is permitted
  useDesignStore.getState().selectGarment(uncalibratedGarment.id)
  assert.equal(useDesignStore.getState().garment?.id, uncalibratedGarment.id)

  // Compute safe fallback initial placement size when garment is uncalibrated
  const fallbackSize = computeInitialPlacementSizeCm(
    800,
    400,
    'front',
    uncalibratedGarment.surface_config,
  )
  assert.ok(fallbackSize.widthCm > 0 && fallbackSize.heightCm > 0)

  // Active projects support explicit garment size/calibration switching; archived projects reject it.
  useDesignStore.getState().attachDraftProject({
    id: '22222222-2222-4222-8222-222222222277',
    garment_id: uncalibratedGarment.id,
    calibration_version: 1,
    name: 'Anchored Draft',
    garment_color: '#FFFFFF',
    status: 'draft',
    surfaces: { front: null, back: null, left_sleeve: null, right_sleeve: null },
    artworks: [],
    created_at: '2026-12-13T10:00:00Z',
    updated_at: '2026-12-13T10:00:00Z',
  })
  useDesignStore.getState().selectGarment(SAMPLE_GARMENT.id)
  assert.equal(useDesignStore.getState().garment?.id, SAMPLE_GARMENT.id)

  // Archived projects strictly reject garment changes
  useDesignStore.getState().markProjectArchived('22222222-2222-4222-8222-222222222277')
  useDesignStore.getState().switchGarmentSize(uncalibratedGarment.id)
  assert.equal(useDesignStore.getState().garment?.id, SAMPLE_GARMENT.id)
})

test('spherical camera transitions orbit smoothly across all 12 surface pairs, 180-deg flips, rapid retargeting, and all frame rates', () => {
  const surfaces = ['front', 'back', 'left_sleeve', 'right_sleeve'] as const
  const frameDeltas = [1 / 120, 1 / 60, 1 / 30, 1 / 15]

  // 1. All 12 ordered transitions across 15/30/60/120 FPS (including Front <-> Back 180-deg opposite views)
  for (const fromPreset of surfaces) {
    for (const toPreset of surfaces) {
      if (fromPreset === toPreset) {
        continue
      }
      for (const dt of frameDeltas) {
        const fromCfg = CAMERA_PRESETS[fromPreset]
        const toCfg = CAMERA_PRESETS[toPreset]
        const transition = createCameraOrbitalTransition({
          currentPosition: new THREE.Vector3(...fromCfg.position),
          currentTarget: new THREE.Vector3(...fromCfg.target),
          currentGarmentYaw: 0,
          preset: toPreset,
        })

        let lastSample = advanceCameraOrbitalTransition(transition, 0)
        let steps = 0
        while (!lastSample.completed && steps < 400) {
          lastSample = advanceCameraOrbitalTransition(transition, dt)
          steps += 1

          const offset = lastSample.position.clone().sub(lastSample.target)
          const spherical = new THREE.Spherical().setFromVector3(offset)

          // Never clip through garment (radius stays outside garment envelope >= 1.0m)
          assert.ok(
            spherical.radius >= 1.0 && spherical.radius <= CAMERA_MAX_DISTANCE,
            `${fromPreset}->${toPreset} @dt=${dt.toFixed(4)}: radius ${spherical.radius} clipped`,
          )
          // Never climb toward top/bottom pole singularity
          assert.ok(
            spherical.phi >= CAMERA_MIN_POLAR_ANGLE && spherical.phi <= CAMERA_MAX_POLAR_ANGLE,
            `${fromPreset}->${toPreset} @dt=${dt.toFixed(4)}: phi ${spherical.phi} hit pole`,
          )
          // Specifically for equatorial Front <-> Back, polar angle stays strictly equatorial (> 80 deg)
          if (
            (fromPreset === 'front' && toPreset === 'back') ||
            (fromPreset === 'back' && toPreset === 'front')
          ) {
            assert.ok(
              spherical.phi > (80 * Math.PI) / 180 && spherical.phi < (100 * Math.PI) / 180,
              `Opposite ${fromPreset}->${toPreset} deviated toward pole: phi=${(spherical.phi * 180) / Math.PI}`,
            )
          }
        }

        assert.equal(lastSample.completed, true, `${fromPreset}->${toPreset} failed to complete`)
        const expectedPos = new THREE.Vector3(...toCfg.position)
        const expectedTarget = new THREE.Vector3(...toCfg.target)
        assert.ok(
          lastSample.position.distanceTo(expectedPos) < 1e-5,
          `${fromPreset}->${toPreset} ended at ${lastSample.position.toArray()} instead of ${expectedPos.toArray()}`,
        )
        assert.ok(lastSample.target.distanceTo(expectedTarget) < 1e-5)
        assert.equal(lastSample.garmentYaw, 0)
      }
    }
  }

  // 2. Mid-animation retargeting + manual camera near north pole + turntable yaw reset + zoom preservation
  const manualNearPolePos = new THREE.Vector3(0.05, 1.15, 0.45)
  const manualTarget = new THREE.Vector3(0, -0.01, 0)
  const tr1 = createCameraOrbitalTransition({
    currentPosition: manualNearPolePos,
    currentTarget: manualTarget,
    currentGarmentYaw: Math.PI * 1.4, // ~252 deg turntable spin -> wraps to -108 deg -> eases to 0
    preset: 'back',
    zoomScale: 0.8,
  })
  // Interrupt mid-flight at 0.25s and immediately retarget to left_sleeve
  const mid = advanceCameraOrbitalTransition(tr1, 0.25)
  assert.equal(mid.completed, false)
  assert.ok(Math.abs(mid.garmentYaw) < Math.PI)

  const tr2 = createCameraOrbitalTransition({
    currentPosition: mid.position,
    currentTarget: mid.target,
    currentGarmentYaw: mid.garmentYaw,
    preset: 'left_sleeve',
    zoomScale: 0.8,
  })
  let finalSample = mid
  for (let i = 0; i < 60 && !finalSample.completed; i += 1) {
    finalSample = advanceCameraOrbitalTransition(tr2, 1 / 60)
  }
  assert.equal(finalSample.completed, true)
  assert.equal(finalSample.garmentYaw, 0)
  const finalDist = finalSample.position.distanceTo(finalSample.target)
  const expectedZoomedSleeveDist = new THREE.Vector3(...CAMERA_PRESETS.left_sleeve.position)
    .sub(new THREE.Vector3(...CAMERA_PRESETS.left_sleeve.target))
    .length() * 0.8
  assert.ok(Math.abs(finalDist - expectedZoomedSleeveDist) < 1e-4)

  // 3. Reset View ('overview') always restores canonical unzoomed distance
  const resetTr = createCameraOrbitalTransition({
    currentPosition: finalSample.position,
    currentTarget: finalSample.target,
    currentGarmentYaw: 0.5,
    preset: 'overview',
    zoomScale: 0.7, // Must be ignored for 'overview'
  })
  let resetEnd = advanceCameraOrbitalTransition(resetTr, 0)
  for (let i = 0; i < 60 && !resetEnd.completed; i += 1) {
    resetEnd = advanceCameraOrbitalTransition(resetTr, 1 / 60)
  }
  assert.equal(resetEnd.completed, true)
  assert.ok(
    resetEnd.position.distanceTo(new THREE.Vector3(...CAMERA_PRESETS.overview.position)) < 1e-5,
  )
  assert.ok(resetEnd.position.distanceTo(resetEnd.target) >= CAMERA_MIN_DISTANCE)
})

test('2D editor quick actions (fit, reset rotation, keyboard nudge) and frontend theme/toast respect locks, calibration, and undo history', () => {
  const store = useDesignStore.getState()
  store.resetToNewProject()
  store.setGarments([SAMPLE_GARMENT])

  const projectId = '22222222-2222-4222-8222-222222222288'
  store.attachDraftProject({
    id: projectId,
    garment_id: SAMPLE_GARMENT.id,
    calibration_version: 1,
    name: 'Editor Polish Test',
    garment_color: '#F8FAFC',
    status: 'draft',
    surfaces: { front: null, back: null, left_sleeve: null, right_sleeve: null },
    artworks: [],
    created_at: '2026-12-14T10:00:00Z',
    updated_at: '2026-12-14T10:00:00Z',
  })

  // Frontend theme toggle & toast must NOT dirty project save state or undo history
  const initialTheme = useDesignStore.getState().theme
  useDesignStore.getState().toggleTheme()
  assert.notEqual(useDesignStore.getState().theme, initialTheme)
  useDesignStore.getState().setTheme('light')
  useDesignStore.getState().showToast('Saved test project', 'success')
  assert.equal(useDesignStore.getState().toast?.message, 'Saved test project')
  useDesignStore.getState().dismissToast()
  assert.equal(useDesignStore.getState().toast, null)
  assert.equal(useDesignStore.getState().hasUnsavedChanges, false)
  assert.equal(useDesignStore.getState().past.length, 0)

  // Place a 1200x900 (4:3) artwork on front
  const upCtx = { operationId: 'op-ed-1', projectId, surface: 'front' as const }
  useDesignStore.getState().startSurfaceUpload(upCtx, 'crest.png')
  assert.equal(
    useDesignStore
      .getState()
      .completeSurfaceUpload(upCtx, makeUploadResponse('33333333-3333-4333-8333-333333333381', projectId, 'front', 'op-ed-1')),
    true,
  )

  // Offset & rotate, then verify keyboard nudge + reset rotation + fit artwork
  useDesignStore.getState().setSurfaceNumericTransform('front', { x: 0.4, y: 0.4, rotation: 35 })
  const pastBeforeNudge = useDesignStore.getState().past.length
  useDesignStore.getState().nudgeSurfaceArtwork('front', 0.025, -0.005)
  assert.equal(useDesignStore.getState().surfaces.front?.x, 0.425)
  assert.equal(useDesignStore.getState().surfaces.front?.y, 0.395)
  assert.equal(useDesignStore.getState().past.length, pastBeforeNudge + 1)

  useDesignStore.getState().resetSurfaceRotation('front')
  assert.equal(useDesignStore.getState().surfaces.front?.rotation, 0)

  // Fit artwork scales proportionally to 88% of 30x40cm box (26.4cm wide x 19.8cm tall for 4:3) and centers
  useDesignStore.getState().fitSurfaceArtwork('front')
  const fitted = useDesignStore.getState().surfaces.front!
  assert.equal(fitted.x, 0.5)
  assert.equal(fitted.y, 0.5)
  assert.equal(fitted.rotation, 0)
  assert.equal(fitted.widthCm, 26.4)
  assert.equal(fitted.heightCm, 19.8)

  // Undo restores pre-fit coordinates cleanly
  useDesignStore.getState().undo()
  assert.equal(useDesignStore.getState().surfaces.front?.x, 0.425)

  // Placement lock strictly blocks fit, reset rotation, and keyboard nudging
  useDesignStore.getState().setSurfaceNumericTransform('front', { rotation: 20 })
  useDesignStore.getState().toggleSurfaceLock('front')
  useDesignStore.getState().nudgeSurfaceArtwork('front', 0.1, 0.1)
  useDesignStore.getState().resetSurfaceRotation('front')
  useDesignStore.getState().fitSurfaceArtwork('front')
  assert.equal(useDesignStore.getState().surfaces.front?.x, 0.425)
  assert.equal(useDesignStore.getState().surfaces.front?.rotation, 20)
})

test('artwork asset URL resolution and shared CORS-safe asset cache handle deduplication, retry, and cleanup', async () => {
  assert.equal(
    resolveBackendAssetUrl('/api/v1/artworks/abc/file'),
    'http://127.0.0.1:8000/api/v1/artworks/abc/file',
  )
  assert.equal(
    resolveBackendAssetUrl('api/v1/artworks/abc/file'),
    'http://127.0.0.1:8000/api/v1/artworks/abc/file',
  )
  assert.equal(resolveBackendAssetUrl('blob:http://127.0.0.1:5173/1234'), 'blob:http://127.0.0.1:5173/1234')
  assert.equal(resolveBackendAssetUrl('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA')
  assert.equal(resolveBackendAssetUrl('   '), '')

  clearArtworkAssetCache()
  const origFetch = globalThis.fetch
  const origCreateObj = URL.createObjectURL
  const origRevokeObj = URL.revokeObjectURL
  let fetchCount = 0
  let failOnce = true
  const createdBlobs: string[] = []
  const revokedBlobs: string[] = []

  globalThis.fetch = (async () => {
    fetchCount += 1
    if (failOnce) {
      failOnce = false
      return new Response('temporary error', { status: 503 })
    }
    return new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { 'Content-Type': 'image/png' },
    })
  }) as typeof fetch

  URL.createObjectURL = () => {
    const id = `blob:mock-${createdBlobs.length + 1}`
    createdBlobs.push(id)
    return id
  }
  URL.revokeObjectURL = (url: string) => {
    revokedBlobs.push(url)
  }

  try {
    // Concurrent callers share one single-flight load and recover automatically from transient 503
    const release = retainArtworkAsset('/api/v1/artworks/test-1/file')
    const [a, b] = await Promise.all([
      loadArtworkAsset('/api/v1/artworks/test-1/file'),
      loadArtworkAsset('/api/v1/artworks/test-1/file'),
    ])
    assert.equal(a.objectUrl, 'blob:mock-1')
    assert.equal(b.objectUrl, 'blob:mock-1')
    assert.equal(fetchCount, 2, 'Expected 1 failed attempt + 1 automatic retry across deduplicated callers')
    assert.equal(getCachedArtworkAsset('/api/v1/artworks/test-1/file')?.objectUrl, 'blob:mock-1')
    release()

    clearArtworkAssetCache()
    assert.deepEqual(revokedBlobs, ['blob:mock-1'])
  } finally {
    globalThis.fetch = origFetch
    URL.createObjectURL = origCreateObj
    URL.revokeObjectURL = origRevokeObj
    clearArtworkAssetCache()
  }
})

test('garment-shaped planar coordinates and live physical measurements compute accurate collar, side, hem, sleeve, and rotated clearances', () => {
  // Centered 20x20cm artwork on Size M Front (51cm flat chest, 72cm length, collar dip 8cm, print top 15cm, print 30x40cm)
  const frontPlacement = {
    activeVariantId: 'art-m1',
    originalAssetId: 'art-m1',
    activeVariantType: 'original' as const,
    fileUrl: '/api/v1/artworks/art-m1/file',
    pixelWidth: 2400,
    pixelHeight: 2400,
    hasTransparency: true,
    x: 0.5,
    y: 0.5,
    widthCm: 20,
    heightCm: 20,
    rotation: 0,
    aspectRatioLocked: true,
    isLocked: false,
  }

  const m0 = computePlanarArtworkMeasurements(frontPlacement, 'front', SAMPLE_GARMENT)
  assert.ok(m0)
  // Print top = 8 + 7 = 15cm, center Y = 15 + 20 = 35cm, bbox top = 25cm -> from front collar (8cm) = 17.0cm
  assert.equal(m0.fromTopReferenceCm, 17.0)
  // Bottom hem = 72cm, bbox bottom = 45cm -> from bottom hem = 27.0cm
  assert.equal(m0.fromBottomBoundaryCm, 27.0)
  // Symmetric left/right side clearances (~15.2cm each) and 0.0cm center offset
  assert.equal(m0.horizontalCenterOffsetCm, 0)
  assert.ok(Math.abs(m0.fromLeftEdgeCm - m0.fromRightEdgeCm) < 0.05)
  assert.ok(m0.fromLeftEdgeCm > 14 && m0.fromLeftEdgeCm < 16.5)
  assert.equal(m0.isRotated, false)
  assert.equal(m0.intrinsicWidthCm, 20)
  assert.equal(m0.bbox.width, 20)

  // Rotating 45 degrees keeps intrinsic size 20x20cm while expanding rotated bounding box to ~28.3x28.3cm
  const m45 = computePlanarArtworkMeasurements({ ...frontPlacement, rotation: 45 }, 'front', SAMPLE_GARMENT)
  assert.ok(m45)
  assert.equal(m45.isRotated, true)
  assert.equal(m45.intrinsicWidthCm, 20)
  assert.equal(m45.intrinsicHeightCm, 20)
  assert.ok(Math.abs(m45.bbox.width - 28.3) < 0.15)
  assert.ok(m45.fromTopReferenceCm < m0.fromTopReferenceCm)
  assert.ok(m45.fromLeftEdgeCm < m0.fromLeftEdgeCm)

  // Left sleeve planar measurements (10x10cm printable 5cm below shoulder seam on 21cm sleeve)
  const sleeveM = computePlanarArtworkMeasurements(
    { ...frontPlacement, widthCm: 8, heightCm: 8, x: 0.5, y: 0.5 },
    'left_sleeve',
    SAMPLE_GARMENT,
  )
  assert.ok(sleeveM)
  assert.equal(sleeveM.topReferenceLabel, 'Shoulder Seam')
  assert.equal(sleeveM.bottomBoundaryLabel, 'Sleeve Cuff')
  // Printable top = 5cm, center Y = 10cm, halfH = 4cm -> bbox top = 6.0cm below shoulder, cuff = 21cm -> 7.0cm above cuff
  assert.equal(sleeveM.fromTopReferenceCm, 6.0)
  assert.equal(sleeveM.fromBottomBoundaryCm, 7.0)
  assert.ok(sleeveM.fromLeftEdgeCm > 4 && sleeveM.fromRightEdgeCm > 4)

  // Negative clearance reported honestly when artwork extends past printable/garment edge
  const shifted = computePlanarArtworkMeasurements(
    { ...frontPlacement, x: 1.45, widthCm: 24, heightCm: 24 },
    'front',
    SAMPLE_GARMENT,
  )
  assert.ok(shifted)
  assert.ok(shifted.fromRightEdgeCm < 0, 'Expected negative right clearance past garment edge')
  assert.ok(shifted.printableClearance.right < 0)

  // Uncalibrated garment returns null honestly (never fabricates cm measurements)
  const uncalGarment: GarmentRecord = {
    ...SAMPLE_GARMENT,
    surface_config: {
      calibration_status: 'uncalibrated',
      surfaces: { front: null, back: null, left_sleeve: null, right_sleeve: null },
    },
  }
  assert.equal(computePlanarArtworkMeasurements(frontPlacement, 'front', uncalGarment), null)

  // Verify coherent size progression across S..XXL chart and planar outline monotonicity
  const sPlanar = buildSurfacePlanarGeometryCm('front', PROVISIONAL_SIZE_CHART.S)
  const xxlPlanar = buildSurfacePlanarGeometryCm('front', PROVISIONAL_SIZE_CHART.XXL)
  assert.ok(xxlPlanar.bottomBoundaryY > sPlanar.bottomBoundaryY)
  assert.ok(xxlPlanar.printableRect.width > sPlanar.printableRect.width)
  assert.equal(extractGarment3DSizeParams(SAMPLE_GARMENT).chestWidthCm, 51)
})

test('multi-size S–XXL 3D geometry scales proportionally, and size switching preserves physical artwork cm, references, and undo/redo', () => {
  // 1. Verify all 5 sizes produce valid, distinct, non-uniformly-proportioned hollow 3D meshes
  const bboxBySize: Record<string, { w: number; h: number }> = {}
  for (const size of GARMENT_SIZE_ORDER) {
    const dims = PROVISIONAL_SIZE_CHART[size]
    const gRec: GarmentRecord = {
      id: `11111111-1111-4111-8111-11111111110${GARMENT_SIZE_ORDER.indexOf(size)}`,
      name: 'Classic Crew-Neck T-Shirt',
      size,
      calibration_version: 1,
      model_url: `procedural://classic-crewneck-tshirt-${size.toLowerCase()}-v1`,
      surface_config: {
        calibration_status: 'provisional',
        garment_reference: {
          size,
          measurement_basis: 'flat_garment',
          chest_width_cm: dims.chestWidthCm,
          body_length_cm: dims.bodyLengthCm,
          shoulder_width_cm: dims.shoulderWidthCm,
          sleeve_length_cm: dims.sleeveLengthCm,
          sleeve_opening_width_cm: dims.sleeveOpeningWidthCm,
          collar_width_cm: dims.collarWidthCm,
          front_collar_dip_cm: dims.frontCollarDipCm,
          back_collar_dip_cm: dims.backCollarDipCm,
          armhole_drop_cm: dims.armholeDropCm,
        },
        print_validation: { low_resolution_dpi_threshold: 150, recommended_dpi_threshold: 300 },
        surfaces: {
          front: {
            label: 'Front',
            printable_width_cm: dims.frontPrintable.widthCm,
            printable_height_cm: dims.frontPrintable.heightCm,
            reference_point: {
              name: 'collar',
              label: 'Below Front Collar',
              origin_offset_y_cm: dims.frontPrintable.offsetBelowCollarCm,
              center_x_cm: dims.frontPrintable.widthCm / 2,
            },
          },
          back: {
            label: 'Back',
            printable_width_cm: dims.backPrintable.widthCm,
            printable_height_cm: dims.backPrintable.heightCm,
            reference_point: {
              name: 'collar',
              label: 'Below Back Collar',
              origin_offset_y_cm: dims.backPrintable.offsetBelowCollarCm,
              center_x_cm: dims.backPrintable.widthCm / 2,
            },
          },
          left_sleeve: {
            label: 'Left Sleeve',
            printable_width_cm: dims.sleevePrintable.widthCm,
            printable_height_cm: dims.sleevePrintable.heightCm,
            reference_point: {
              name: 'shoulder_seam',
              label: 'Below Shoulder Seam',
              origin_offset_y_cm: dims.sleevePrintable.offsetBelowShoulderCm,
              center_x_cm: dims.sleevePrintable.widthCm / 2,
            },
          },
          right_sleeve: {
            label: 'Right Sleeve',
            printable_width_cm: dims.sleevePrintable.widthCm,
            printable_height_cm: dims.sleevePrintable.heightCm,
            reference_point: {
              name: 'shoulder_seam',
              label: 'Below Shoulder Seam',
              origin_offset_y_cm: dims.sleevePrintable.offsetBelowShoulderCm,
              center_x_cm: dims.sleevePrintable.widthCm / 2,
            },
          },
        },
      },
    }

    const params = extractGarment3DSizeParams(gRec)
    const built = createProceduralTShirtGeometries(params)
    built.torso.computeBoundingBox()
    const box = built.torso.boundingBox!
    bboxBySize[size] = {
      w: box.max.x - box.min.x,
      h: box.max.y - box.min.y,
    }
    assert.ok(built.innerLining.attributes.position.count > 0)
    assert.ok(built.sleeveCaps.attributes.position.count > 0)
    assert.ok(built.printMeshes.front.attributes.position.count > 0)
    assert.equal(built.printMeshes.left_sleeve.attributes.position.count, 512 * 4)
    assert.equal(built.printMeshes.right_sleeve.attributes.position.count, 512 * 4)
    // Verify unwrapped 2D sleeve geometry matches 360-degree wrap circumference across all 5 sizes
    const lsPlanar = buildSurfacePlanarGeometryCm('left_sleeve', dims)
    const rsPlanar = buildSurfacePlanarGeometryCm('right_sleeve', dims)
    assert.ok(lsPlanar.sleeveUnwrap && lsPlanar.sleeveUnwrap.wrapCircumferenceCm > dims.sleeveOpeningWidthCm * 2)
    assert.equal(lsPlanar.sleeveUnwrap.leftDirectionLabel, '← Front')
    assert.equal(rsPlanar.sleeveUnwrap?.leftDirectionLabel, '← Back')
    built.dispose()
  }

  assert.ok(bboxBySize.XXL.w > bboxBySize.M.w && bboxBySize.M.w > bboxBySize.S.w)
  assert.ok(bboxBySize.XXL.h > bboxBySize.M.h && bboxBySize.M.h > bboxBySize.S.h)

  // 2. Build S..XXL catalog records and verify store defaults to Size M, preserves exact 20cm artwork across S <-> XXL,
  //    preserves collar reference distance + horizontal center, warns on Size S overflow, and integrates with undo/redo.
  const catalog: GarmentRecord[] = GARMENT_SIZE_ORDER.map((size, idx) => {
    const dims = PROVISIONAL_SIZE_CHART[size]
    return {
      id: `99999999-9999-4999-8999-99999999990${idx}`,
      name: 'Classic Crew-Neck T-Shirt',
      size,
      calibration_version: 1,
      model_url: `procedural://classic-crewneck-tshirt-${size.toLowerCase()}-v1`,
      surface_config: {
        calibration_status: 'provisional',
        garment_reference: {
          size,
          measurement_basis: 'flat_garment',
          chest_width_cm: dims.chestWidthCm,
          body_length_cm: dims.bodyLengthCm,
          shoulder_width_cm: dims.shoulderWidthCm,
          sleeve_length_cm: dims.sleeveLengthCm,
          sleeve_opening_width_cm: dims.sleeveOpeningWidthCm,
          collar_width_cm: dims.collarWidthCm,
          front_collar_dip_cm: dims.frontCollarDipCm,
          back_collar_dip_cm: dims.backCollarDipCm,
          armhole_drop_cm: dims.armholeDropCm,
        },
        print_validation: { low_resolution_dpi_threshold: 150, recommended_dpi_threshold: 300 },
        surfaces: {
          front: {
            label: 'Front',
            printable_width_cm: dims.frontPrintable.widthCm,
            printable_height_cm: dims.frontPrintable.heightCm,
            reference_point: {
              name: 'collar',
              label: 'Below Front Collar',
              origin_offset_y_cm: dims.frontPrintable.offsetBelowCollarCm,
              center_x_cm: dims.frontPrintable.widthCm / 2,
            },
          },
          back: {
            label: 'Back',
            printable_width_cm: dims.backPrintable.widthCm,
            printable_height_cm: dims.backPrintable.heightCm,
            reference_point: {
              name: 'collar',
              label: 'Below Back Collar',
              origin_offset_y_cm: dims.backPrintable.offsetBelowCollarCm,
              center_x_cm: dims.backPrintable.widthCm / 2,
            },
          },
          left_sleeve: {
            label: 'Left Sleeve',
            printable_width_cm: dims.sleevePrintable.widthCm,
            printable_height_cm: dims.sleevePrintable.heightCm,
            reference_point: {
              name: 'shoulder_seam',
              label: 'Below Shoulder Seam',
              origin_offset_y_cm: dims.sleevePrintable.offsetBelowShoulderCm,
              center_x_cm: dims.sleevePrintable.widthCm / 2,
            },
          },
          right_sleeve: {
            label: 'Right Sleeve',
            printable_width_cm: dims.sleevePrintable.widthCm,
            printable_height_cm: dims.sleevePrintable.heightCm,
            reference_point: {
              name: 'shoulder_seam',
              label: 'Below Shoulder Seam',
              origin_offset_y_cm: dims.sleevePrintable.offsetBelowShoulderCm,
              center_x_cm: dims.sleevePrintable.widthCm / 2,
            },
          },
        },
      },
    }
  })

  const garmentS = catalog[0]
  const garmentM = catalog[1]
  const garmentXXL = catalog[4]

  const store = useDesignStore.getState()
  store.resetToNewProject()
  useDesignStore.setState({ garment: null })
  store.setGarments(catalog)
  assert.equal(useDesignStore.getState().garment?.size, 'M', 'Initial default garment must remain Size M')

  const projectId = '22222222-2222-4222-8222-222222222299'
  const artId = '33333333-3333-4333-8333-333333333399'
  useDesignStore.getState().attachDraftProject({
    id: projectId,
    garment_id: garmentM.id,
    calibration_version: 1,
    name: 'Multi-Size Switch Test',
    garment_color: '#F8FAFC',
    status: 'draft',
    surfaces: { front: null, back: null, left_sleeve: null, right_sleeve: null },
    artworks: [],
    created_at: '2026-12-14T12:00:00Z',
    updated_at: '2026-12-14T12:00:00Z',
  })

  const upCtx = { operationId: 'op-ms-1', projectId, surface: 'front' as const }
  useDesignStore.getState().startSurfaceUpload(upCtx, 'graphic.png')
  assert.equal(
    useDesignStore.getState().completeSurfaceUpload(upCtx, makeUploadResponse(artId, projectId, 'front', 'op-ms-1')),
    true,
  )

  // Configure exact 20cm x 15cm artwork centered horizontally with 12 deg rotation on Size M
  useDesignStore.getState().setSurfaceNumericDimensions('front', { widthCm: 20, heightCm: 15 })
  useDesignStore.getState().setSurfaceNumericTransform('front', { x: 0.5, y: 0.45, rotation: 12 })
  useDesignStore.getState().toggleSurfaceLock('front')

  const mBefore = computePlanarArtworkMeasurements(
    useDesignStore.getState().surfaces.front!,
    'front',
    garmentM,
  )!

  // Switch M -> S: physical dimensions (20x15cm), rotation (12°), lock, artwork ID, and collar distance stay identical!
  useDesignStore.getState().switchGarmentSize(garmentS.id)
  const frontOnS = useDesignStore.getState().surfaces.front!
  assert.equal(useDesignStore.getState().garment?.size, 'S')
  assert.equal(frontOnS.activeVariantId, artId)
  assert.equal(frontOnS.widthCm, 20)
  assert.equal(frontOnS.heightCm, 15)
  assert.equal(frontOnS.rotation, 12)
  assert.equal(frontOnS.isLocked, true)
  assert.equal(frontOnS.x, 0.5)

  const mOnS = computePlanarArtworkMeasurements(frontOnS, 'front', garmentS)!
  assert.ok(
    Math.abs(mOnS.fromTopReferenceCm - mBefore.fromTopReferenceCm) < 0.05,
    `Collar distance must be preserved on M->S (${mBefore.fromTopReferenceCm} vs ${mOnS.fromTopReferenceCm})`,
  )
  assert.ok(mOnS.fromLeftEdgeCm < mBefore.fromLeftEdgeCm, 'Smaller Size S must have tighter side clearance')

  // Switch S -> XXL: physical dimensions STILL 20x15cm, side clearances grow!
  useDesignStore.getState().switchGarmentSize(garmentXXL.id)
  const frontOnXXL = useDesignStore.getState().surfaces.front!
  assert.equal(useDesignStore.getState().garment?.size, 'XXL')
  assert.equal(frontOnXXL.widthCm, 20)
  assert.equal(frontOnXXL.heightCm, 15)
  assert.equal(frontOnXXL.rotation, 12)
  const mOnXXL = computePlanarArtworkMeasurements(frontOnXXL, 'front', garmentXXL)!
  assert.ok(Math.abs(mOnXXL.fromTopReferenceCm - mBefore.fromTopReferenceCm) < 0.05)
  assert.ok(mOnXXL.fromLeftEdgeCm > mBefore.fromLeftEdgeCm, 'Larger Size XXL must have wider side clearance')

  // Undo restores S, second undo restores M, redo restores S
  useDesignStore.getState().undo()
  assert.equal(useDesignStore.getState().garment?.size, 'S')
  useDesignStore.getState().undo()
  assert.equal(useDesignStore.getState().garment?.size, 'M')
  useDesignStore.getState().redo()
  assert.equal(useDesignStore.getState().garment?.size, 'S')

  // Unlock, resize to 30cm wide on XXL (fits 36cm print box -> 0% OOB), then switch to Size S (28cm box -> OOB warning!)
  useDesignStore.getState().switchGarmentSize(garmentXXL.id)
  useDesignStore.getState().toggleSurfaceLock('front')
  useDesignStore.getState().setSurfaceNumericTransform('front', { rotation: 0 })
  useDesignStore.getState().setSurfaceNumericDimensions('front', { widthCm: 30 })
  const valXXL = evaluateSurfaceValidation(
    useDesignStore.getState().surfaces.front,
    'front',
    garmentXXL.surface_config,
  )!
  assert.equal(valXXL.outOfBoundsPercentage, 0)

  useDesignStore.getState().switchGarmentSize(garmentS.id)
  assert.equal(useDesignStore.getState().surfaces.front?.widthCm, 30, 'Must NOT silently shrink 30cm artwork on Size S')
  const valS = evaluateSurfaceValidation(
    useDesignStore.getState().surfaces.front,
    'front',
    garmentS.surface_config,
  )!
  assert.ok(valS.outOfBoundsPercentage !== null && valS.outOfBoundsPercentage > 0)
  assert.ok(valS.warnings.includes('OUT_OF_BOUNDS'))
})
