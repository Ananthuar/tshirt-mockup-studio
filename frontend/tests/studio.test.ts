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

import {
  computeRotatedOutOfBoundsPercentage,
  evaluateSurfaceValidation,
  normalizeDimensionCm,
  normalizeRotationDeg,
  roundHalfUp2,
} from '../src/utils/printValidation.ts'
import { createProceduralTShirtGeometries } from '../src/utils/tshirtGeometry.ts'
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
      geo.leftSleeve,
      geo.rightSleeve,
      geo.printMeshes.front,
      geo.printMeshes.back,
      geo.printMeshes.left_sleeve,
      geo.printMeshes.right_sleeve,
    ]
    for (const mesh of meshes) {
      const pos = mesh.getAttribute('position')
      const normal = mesh.getAttribute('normal')
      assert.ok(pos.count > 100, 'Expected sufficient geometry resolution')
      assert.equal(normal.count, pos.count)
      for (let i = 0; i < pos.count; i += 1) {
        assert.ok(Number.isFinite(pos.getX(i)))
        assert.ok(Number.isFinite(pos.getY(i)))
        assert.ok(Number.isFinite(pos.getZ(i)))
      }
    }

    for (const surface of ['front', 'back', 'left_sleeve', 'right_sleeve'] as const) {
      const uv = geo.printMeshes[surface].getAttribute('uv')
      assert.ok(uv && uv.count > 100)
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
      assert.equal(minU, 0)
      assert.equal(maxU, 1)
      assert.equal(minV, 0)
      assert.equal(maxV, 1)
    }
  } finally {
    geo.dispose()
  }
})
