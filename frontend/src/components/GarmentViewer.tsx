/**
 * Interactive 3D T-Shirt Garment Viewer (Three.js + React Three Fiber).
 *
 * - Renders a unified Catmull-Clark sculpted procedural short-sleeve crew-neck T-shirt
 *   with PBR cotton jersey cloth materials, cloth sheen, procedural knit normal/roughness
 *   maps, studio softbox PMREM lighting, grounded contact shadow, and four ray-projected
 *   surface-conforming UV print meshes (front, back, left_sleeve, right_sleeve).
 * - Full mouse & touch interaction: left-drag 360° orbital rotation, wheel zoom, bounded
 *   right-drag pan, smooth damping, grab/grabbing cursors, turntable auto-pause during
 *   manual interaction with smooth resume, and safe interruption of orbital camera presets.
 * - Subscribes to garment color, viewer preferences, and ALL four surfaces so any 2D edit,
 *   upload, AI result, or undo/redo updates the 3D garment in real time without remounting
 *   the WebGL canvas.
 * - Explicitly disposes all manually created geometries, textures, environments, and materials.
 * - Never writes to Zustand inside useFrame.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useDesignStore } from '../store/useDesignStore.ts'
import { resolveBackendAssetUrl } from '../services/apiClient.ts'
import {
  getCachedArtworkAsset,
  loadArtworkAsset,
} from '../utils/artworkAssetCache.ts'
import type { GarmentRecord, SurfaceName } from '../types/api.ts'
import type {
  CameraPreset,
  LightingMode,
  SurfacePlacementState,
  TurntableSpeed,
} from '../types/design.ts'
import { SURFACE_LABELS, SURFACE_ORDER } from '../types/design.ts'
import {
  CAMERA_MAX_DISTANCE,
  CAMERA_MAX_POLAR_ANGLE,
  CAMERA_MIN_DISTANCE,
  CAMERA_MIN_POLAR_ANGLE,
  advanceCameraOrbitalTransition,
  createCameraOrbitalTransition,
  getPresetBaseRadius,
} from '../utils/cameraTransition.ts'
import type { CameraOrbitalTransition } from '../utils/cameraTransition.ts'
import {
  computeAdaptiveCottonPalette,
  createFabricTextureSet,
  createStudioEnvironmentTexture,
} from '../utils/fabricMaterials.ts'
import {
  buildSurfacePlanarGeometryCm,
  extractGarment3DSizeParams,
  getSurfaceVisualCanvasBoundsCm,
  resolveGarmentPhysicalProfile,
} from '../utils/garmentCalibration.ts'
import { createProceduralTShirtGeometries } from '../utils/tshirtGeometry.ts'

const TURNTABLE_RAD_PER_SEC: Record<TurntableSpeed, number> = {
  off: 0,
  slow: 0.28,
  normal: 0.68,
  fast: 1.38,
}

const TURNTABLE_RESUME_DELAY_MS = 1600

const PAN_LIMIT_X = 0.34
const PAN_LIMIT_Y_MIN = -0.30
const PAN_LIMIT_Y_MAX = 0.30
const PAN_LIMIT_Z = 0.22

const SURFACE_CANVAS_SIZE: Record<SurfaceName, readonly [number, number]> = {
  front: [1280, 1600],
  back: [1280, 1600],
  left_sleeve: [1280, 896],
  right_sleeve: [1280, 896],
}

const CAMERA_PRESET_LABELS: Record<CameraPreset, string> = {
  overview: '3/4 Hero',
  front: 'Front View',
  back: 'Back View',
  left_sleeve: 'Left Sleeve',
  right_sleeve: 'Right Sleeve',
}

interface SurfaceTextureBundle {
  canvas: HTMLCanvasElement
  texture: THREE.CanvasTexture
}

function drawPlacementOntoCanvas(
  bundle: SurfaceTextureBundle,
  placement: SurfacePlacementState | null,
  image: HTMLImageElement | null,
  surface: SurfaceName,
  garment: GarmentRecord | null,
): void {
  const { canvas, texture } = bundle
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height)

  if (!placement || !image || !image.complete || image.naturalWidth === 0) {
    texture.needsUpdate = true
    return
  }

  // Map artwork directly into the full-garment extended physical cm frame matching
  // `tshirtGeometry.ts` and `DesignEditor.tsx`, allowing visual preview beyond the
  // recommended rectangular manufacturing print box while clipping at exact garment seams.
  const profile = resolveGarmentPhysicalProfile(garment)
  const planar = buildSurfacePlanarGeometryCm(surface, profile.dims, garment?.surface_config)
  const visualBounds = getSurfaceVisualCanvasBoundsCm(surface, profile.dims)

  const artCenterXCm = planar.printableRect.left + placement.x * planar.printableRect.width
  const artCenterYCm = planar.printableRect.top + placement.y * planar.printableRect.height

  const isSleeve = surface === 'left_sleeve' || surface === 'right_sleeve'
  const centerY = ((artCenterYCm - visualBounds.minYCm) / visualBounds.heightCm) * canvas.height
  const drawW = (placement.widthCm / visualBounds.widthCm) * canvas.width
  const drawH = (placement.heightCm / visualBounds.heightCm) * canvas.height
  const rotRad = (placement.rotation * Math.PI) / 180

  if (isSleeve) {
    // Seamless 360-degree periodic wrapping across the underarm seam (u = 0 <-> u = 1):
    // Clip horizontally to a single circumference window centered at `artCenterXCm` so
    // oversized artwork (>= full circumference) meets cleanly without self-overlapping,
    // while smaller artwork stays strictly single-copy with zero unintended duplication.
    const wrapCircCm = visualBounds.widthCm
    const halfCircCm = wrapCircCm * 0.5
    // Wrap artCenterXCm modulo circumference into [-halfCircCm, +halfCircCm)
    const wrappedCenterXCm =
      ((((artCenterXCm + halfCircCm) % wrapCircCm) + wrapCircCm) % wrapCircCm) - halfCircCm

    const drawWrappedCopy = (shiftCm: number) => {
      const shiftedCenterCm = wrappedCenterXCm + shiftCm
      const clipLeftCm = shiftedCenterCm - halfCircCm
      const clipRightCm = shiftedCenterCm + halfCircCm
      const clipLeftPx = ((clipLeftCm - visualBounds.minXCm) / wrapCircCm) * canvas.width
      const clipRightPx = ((clipRightCm - visualBounds.minXCm) / wrapCircCm) * canvas.width
      if (clipRightPx <= 0 || clipLeftPx >= canvas.width) {
        return
      }
      const cxPx = ((shiftedCenterCm - visualBounds.minXCm) / wrapCircCm) * canvas.width
      ctx.save()
      ctx.beginPath()
      ctx.rect(clipLeftPx, 0, clipRightPx - clipLeftPx, canvas.height)
      ctx.clip()
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.translate(cxPx, centerY)
      ctx.rotate(rotRad)
      ctx.drawImage(image, -drawW / 2, -drawH / 2, drawW, drawH)
      ctx.restore()
    }

    drawWrappedCopy(0)
    drawWrappedCopy(-wrapCircCm)
    drawWrappedCopy(wrapCircCm)

    // Clear ONLY top & bottom 2px border (left & right wrap continuously across underarm seam via RepeatWrapping!)
    ctx.clearRect(0, 0, canvas.width, 2)
    ctx.clearRect(0, canvas.height - 2, canvas.width, 2)
  } else {
    const centerX = ((artCenterXCm - visualBounds.minXCm) / visualBounds.widthCm) * canvas.width
    ctx.save()
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.translate(centerX, centerY)
    ctx.rotate(rotRad)
    ctx.drawImage(image, -drawW / 2, -drawH / 2, drawW, drawH)
    ctx.restore()

    // Keep a 2px transparent outer frame so ClampToEdge UV sampling never streaks oversized graphics
    ctx.clearRect(0, 0, canvas.width, 2)
    ctx.clearRect(0, canvas.height - 2, canvas.width, 2)
    ctx.clearRect(0, 0, 2, canvas.height)
    ctx.clearRect(canvas.width - 2, 0, 2, canvas.height)
  }

  texture.needsUpdate = true
}

function clampPanTarget(target: THREE.Vector3): void {
  target.x = THREE.MathUtils.clamp(target.x, -PAN_LIMIT_X, PAN_LIMIT_X)
  target.y = THREE.MathUtils.clamp(target.y, PAN_LIMIT_Y_MIN, PAN_LIMIT_Y_MAX)
  target.z = THREE.MathUtils.clamp(target.z, -PAN_LIMIT_Z, PAN_LIMIT_Z)
}

function StudioEnvironment({ mode }: { mode: LightingMode }) {
  const gl = useThree((s) => s.gl)

  const studioEnv = useMemo(
    () => createStudioEnvironmentTexture(gl, mode),
    [gl, mode],
  )

  useEffect(() => {
    return () => {
      studioEnv.dispose()
    }
  }, [studioEnv])

  return <primitive object={studioEnv.envMap} attach="environment" />
}

function CameraRig({
  preset,
  focusNonce,
  garmentGroupRef,
  isTransitioningRef,
  isUserInteractingRef,
  turntableResumeAtRef,
  onManualOrbitChange,
  onDraggingChange,
}: {
  preset: CameraPreset
  focusNonce: number
  garmentGroupRef: React.RefObject<THREE.Group | null>
  isTransitioningRef: React.MutableRefObject<boolean>
  isUserInteractingRef: React.MutableRefObject<boolean>
  turntableResumeAtRef: React.MutableRefObject<number>
  onManualOrbitChange: (isManual: boolean) => void
  onDraggingChange: (isDragging: boolean) => void
}) {
  const { camera, gl } = useThree()
  const controlsRef = useRef<OrbitControls | null>(null)
  const transitionRef = useRef<CameraOrbitalTransition | null>(null)
  const activePresetRef = useRef<CameraPreset>(preset)
  const userZoomScaleRef = useRef<number>(1.0)
  const hasInitializedRef = useRef<boolean>(false)

  useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.075
    controls.enableRotate = true
    controls.rotateSpeed = 0.82
    controls.enableZoom = true
    controls.zoomSpeed = 0.85
    controls.enablePan = true
    controls.panSpeed = 0.65
    controls.screenSpacePanning = true
    controls.minDistance = CAMERA_MIN_DISTANCE
    controls.maxDistance = CAMERA_MAX_DISTANCE
    controls.minPolarAngle = CAMERA_MIN_POLAR_ANGLE
    controls.maxPolarAngle = CAMERA_MAX_POLAR_ANGLE
    controls.minAzimuthAngle = -Infinity
    controls.maxAzimuthAngle = Infinity
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    }
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    }
    controls.target.set(0, -0.01, 0)
    controls.update()

    const onStartInteraction = () => {
      // Immediately cancel any active preset orbital animation and pause turntable spin.
      transitionRef.current = null
      isTransitioningRef.current = false
      isUserInteractingRef.current = true
      controls.enableDamping = true
      onManualOrbitChange(true)
      onDraggingChange(true)
    }

    const onEndInteraction = () => {
      isUserInteractingRef.current = false
      turntableResumeAtRef.current = performance.now() + TURNTABLE_RESUME_DELAY_MS
      onDraggingChange(false)

      // Record relative zoom ratio after manual user zoom so surface switches preserve user zoom.
      if (!transitionRef.current) {
        const baseRadius = getPresetBaseRadius(activePresetRef.current)
        if (baseRadius > 0) {
          const liveRadius = camera.position.distanceTo(controls.target)
          userZoomScaleRef.current = THREE.MathUtils.clamp(liveRadius / baseRadius, 0.65, 1.35)
        }
      }
    }

    controls.addEventListener('start', onStartInteraction)
    controls.addEventListener('end', onEndInteraction)
    controlsRef.current = controls

    return () => {
      controls.removeEventListener('start', onStartInteraction)
      controls.removeEventListener('end', onEndInteraction)
      controls.dispose()
      controlsRef.current = null
      isTransitioningRef.current = false
      isUserInteractingRef.current = false
    }
  }, [
    camera,
    gl,
    isTransitioningRef,
    isUserInteractingRef,
    onDraggingChange,
    onManualOrbitChange,
    turntableResumeAtRef,
  ])

  useEffect(() => {
    const controls = controlsRef.current
    if (!controls) {
      return
    }
    if (!hasInitializedRef.current && focusNonce === 0) {
      // Initial mount starts at canonical Front camera position; avoid pointless initial lerp.
      hasInitializedRef.current = true
      activePresetRef.current = preset
      return
    }
    hasInitializedRef.current = true
    onManualOrbitChange(false)

    if (preset === 'overview') {
      userZoomScaleRef.current = 1.0
    } else if (!transitionRef.current) {
      // Capture any live manual zoom before orbiting to the next surface preset.
      const prevBaseRadius = getPresetBaseRadius(activePresetRef.current)
      if (prevBaseRadius > 0) {
        const liveRadius = camera.position.distanceTo(controls.target)
        userZoomScaleRef.current = THREE.MathUtils.clamp(liveRadius / prevBaseRadius, 0.65, 1.35)
      }
    }
    activePresetRef.current = preset

    // Flush any residual OrbitControls damping momentum before starting deterministic spherical orbit.
    controls.enableDamping = false
    controls.update()

    const currentGarmentYaw = garmentGroupRef.current?.rotation.y ?? 0
    transitionRef.current = createCameraOrbitalTransition({
      currentPosition: camera.position,
      currentTarget: controls.target,
      currentGarmentYaw,
      preset,
      zoomScale: userZoomScaleRef.current,
    })
    isTransitioningRef.current = true
  }, [camera, focusNonce, garmentGroupRef, isTransitioningRef, onManualOrbitChange, preset])

  useFrame((_state, delta) => {
    const controls = controlsRef.current
    if (!controls) {
      return
    }

    const active = transitionRef.current
    if (active) {
      const sample = advanceCameraOrbitalTransition(active, delta)
      camera.position.copy(sample.position)
      controls.target.copy(sample.target)
      if (garmentGroupRef.current) {
        garmentGroupRef.current.rotation.y = sample.garmentYaw
      }
      controls.update()

      if (sample.completed) {
        transitionRef.current = null
        isTransitioningRef.current = false
        controls.enableDamping = true
      }
      return
    }

    controls.update()
    // Gently keep right-drag pan bounded around the garment so it never drifts off-screen
    clampPanTarget(controls.target)
  })

  return null
}

function LightingRig({ mode }: { mode: LightingMode }) {
  if (mode === 'cinematic') {
    return (
      <>
        <hemisphereLight args={['#94a3b8', '#090e1a', 0.28]} />
        {/* Warm editorial key from upper front-left */}
        <directionalLight position={[2.6, 2.9, 2.3]} intensity={1.75} color="#fff2de" />
        {/* Subtle cool fill preserving shadow modeling */}
        <directionalLight position={[-2.6, 1.4, 1.8]} intensity={0.46} color="#93c5fd" />
        {/* Crisp rear rim lights accentuating dark cotton shoulders & collar */}
        <directionalLight position={[-2.2, 2.2, -2.8]} intensity={1.35} color="#60a5fa" />
        <directionalLight position={[2.1, 1.8, -2.5]} intensity={0.95} color="#e2e8f0" />
      </>
    )
  }

  return (
    <>
      <hemisphereLight args={['#f8fafc', '#94a3b8', 0.34]} />
      {/* Sculptural directional studio key (3.2:1 key-to-fill ratio reveals cotton folds & shoulder modeling cleanly) */}
      <directionalLight position={[3.0, 3.1, 1.9]} intensity={1.68} color="#fffcf6" />
      {/* Restrained cool-neutral fill keeping fold shadow depth natural on white, black, and colored cotton */}
      <directionalLight position={[-3.0, 1.4, 1.5]} intensity={0.36} color="#e2ecfb" />
      {/* Back / rim softbox for clean silhouette separation on both white and jet black cotton */}
      <directionalLight position={[0.5, 2.5, -3.0]} intensity={0.96} color="#f8fafc" />
      {/* Subtle grazing rim accentuating sleeve folds and shoulder slope */}
      <directionalLight position={[-2.9, 1.2, -2.0]} intensity={0.48} color="#eef2f6" />
    </>
  )
}

function TShirtScene({
  onManualOrbitChange,
  onDraggingChange,
}: {
  onManualOrbitChange: (isManual: boolean) => void
  onDraggingChange: (isDragging: boolean) => void
}) {
  const garment = useDesignStore((s) => s.garment)
  const garmentColor = useDesignStore((s) => s.garmentColor)
  const front = useDesignStore((s) => s.surfaces.front)
  const back = useDesignStore((s) => s.surfaces.back)
  const leftSleeve = useDesignStore((s) => s.surfaces.left_sleeve)
  const rightSleeve = useDesignStore((s) => s.surfaces.right_sleeve)
  const lightingMode = useDesignStore((s) => s.viewer.lightingMode)
  const turntableSpeed = useDesignStore((s) => s.viewer.turntableSpeed)
  const cameraPreset = useDesignStore((s) => s.viewer.cameraPreset)
  const cameraFocusNonce = useDesignStore((s) => s.viewer.cameraFocusNonce)

  const garmentGroupRef = useRef<THREE.Group | null>(null)
  const isCameraTransitioningRef = useRef<boolean>(false)
  const isUserInteractingRef = useRef<boolean>(false)
  const turntableResumeAtRef = useRef<number>(0)

  // Material refs for smooth zero-re-render garment color transitions
  const torsoMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null)
  const leftSleeveMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null)
  const rightSleeveMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null)
  const collarMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null)
  const innerMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null)
  const sleeveCapsMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null)
  const neckTapeMatRef = useRef<THREE.MeshStandardMaterial | null>(null)
  const stitchMatRef = useRef<THREE.MeshStandardMaterial | null>(null)

  // Rebuild 3D procedural geometry ONLY when active garment size/calibration changes
  // (never during artwork drags, color switches, or camera movement).
  const sizeParams = useMemo(() => extractGarment3DSizeParams(garment), [garment])
  const geometries = useMemo(() => createProceduralTShirtGeometries(sizeParams), [sizeParams])
  const fabricTextures = useMemo(() => createFabricTextureSet(), [])

  const cottonNormalScale = useMemo(() => new THREE.Vector2(0.30, 0.30), [])
  const printNormalScale = useMemo(() => new THREE.Vector2(0.16, 0.16), [])
  const collarNormalScale = useMemo(() => new THREE.Vector2(0.32, 0.32), [])

  const targetPalette = useMemo(() => computeAdaptiveCottonPalette(garmentColor), [garmentColor])
  const targetColors = useMemo(
    () => ({
      body: new THREE.Color(targetPalette.bodyHex),
      collar: new THREE.Color(targetPalette.collarHex),
      inner: new THREE.Color(targetPalette.innerLiningHex),
      neckTape: new THREE.Color(targetPalette.neckTapeHex),
      sheen: new THREE.Color(targetPalette.sheenHex),
      stitch: new THREE.Color(targetPalette.stitchHex),
      sheenStrength: targetPalette.sheenStrength,
      sheenRoughness: targetPalette.sheenRoughness,
    }),
    [targetPalette],
  )

  // Initial snapshot colors so materials mount with the exact first color and smoothly lerp subsequent changes
  const [initialPalette] = useState(() => computeAdaptiveCottonPalette(garmentColor))

  const surfaceTextures = useMemo(() => {
    const map = {} as Record<SurfaceName, SurfaceTextureBundle>
    for (const surface of SURFACE_ORDER) {
      const [width, height] = SURFACE_CANVAS_SIZE[surface]
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.wrapS = surface.includes('sleeve') ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
      texture.wrapT = THREE.ClampToEdgeWrapping
      texture.anisotropy = 8
      texture.generateMipmaps = true
      texture.minFilter = THREE.LinearMipmapLinearFilter
      texture.magFilter = THREE.LinearFilter
      map[surface] = { canvas, texture }
    }
    return map
  }, [])

  // Dispose obsolete procedural garment geometries immediately on size change or unmount.
  useEffect(() => {
    return () => {
      geometries.dispose()
    }
  }, [geometries])

  // Dispose shared procedural fabric textures and 4 print canvas textures on unmount only.
  useEffect(() => {
    return () => {
      fabricTextures.dispose()
      for (const surface of SURFACE_ORDER) {
        surfaceTextures[surface].texture.dispose()
      }
    }
  }, [fabricTextures, surfaceTextures])

  // Sync each surface independently onto its dedicated CanvasTexture via the shared
  // CORS-safe artworkAssetCache so 2D and 3D always render the exact same verified asset.
  const syncSurfaceTexture = useCallback(
    (surface: SurfaceName, placement: SurfacePlacementState | null) => {
      const bundle = surfaceTextures[surface]
      if (!placement) {
        drawPlacementOntoCanvas(bundle, null, null, surface, garment)
        return
      }
      const cached = getCachedArtworkAsset(placement.fileUrl)
      if (cached) {
        drawPlacementOntoCanvas(bundle, placement, cached.image, surface, garment)
        return
      }

      const targetResolvedUrl = resolveBackendAssetUrl(placement.fileUrl)
      void loadArtworkAsset(placement.fileUrl)
        .then((loaded) => {
          const latestState = useDesignStore.getState()
          const currentSurfaces = latestState.surfaces
          const latestGarment = latestState.garment
          for (const s of SURFACE_ORDER) {
            const latest = currentSurfaces[s]
            if (latest && resolveBackendAssetUrl(latest.fileUrl) === targetResolvedUrl) {
              drawPlacementOntoCanvas(surfaceTextures[s], latest, loaded.image, s, latestGarment)
            }
          }
        })
        .catch(() => {
          // 2D editor exposes explicit Retry recovery; avoid throwing unhandled rejections in WebGL sync.
        })
    },
    [garment, surfaceTextures],
  )

  useEffect(() => {
    syncSurfaceTexture('front', front)
  }, [front, syncSurfaceTexture])

  useEffect(() => {
    syncSurfaceTexture('back', back)
  }, [back, syncSurfaceTexture])

  useEffect(() => {
    syncSurfaceTexture('left_sleeve', leftSleeve)
  }, [leftSleeve, syncSurfaceTexture])

  useEffect(() => {
    syncSurfaceTexture('right_sleeve', rightSleeve)
  }, [rightSleeve, syncSurfaceTexture])

  // Smooth turntable animation (pauses cleanly during manual drag + grace delay & camera transitions)
  // + smooth garment color interpolation directly on Three.js material refs (zero Zustand writes).
  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05)

    // 1. Turntable rotation with automatic pause during manual interaction and graceful resume
    const speed = TURNTABLE_RAD_PER_SEC[turntableSpeed]
    if (
      speed > 0 &&
      garmentGroupRef.current &&
      !isCameraTransitioningRef.current &&
      !isUserInteractingRef.current &&
      performance.now() >= turntableResumeAtRef.current
    ) {
      garmentGroupRef.current.rotation.y += dt * speed
    }

    // 2. Smooth color transition (~11x/sec exponential easing) when switching fabric swatches
    const lerpAlpha = 1 - Math.exp(-dt * 11)
    for (const bm of [torsoMatRef.current, leftSleeveMatRef.current, rightSleeveMatRef.current]) {
      if (bm) {
        bm.color.lerp(targetColors.body, lerpAlpha)
        bm.sheenColor.lerp(targetColors.sheen, lerpAlpha)
        bm.sheen = THREE.MathUtils.lerp(bm.sheen, targetColors.sheenStrength, lerpAlpha)
        bm.sheenRoughness = THREE.MathUtils.lerp(
          bm.sheenRoughness,
          targetColors.sheenRoughness,
          lerpAlpha,
        )
      }
    }
    const cm = collarMatRef.current
    if (cm) {
      cm.color.lerp(targetColors.collar, lerpAlpha)
      cm.sheenColor.lerp(targetColors.sheen, lerpAlpha)
      cm.sheen = THREE.MathUtils.lerp(cm.sheen, targetColors.sheenStrength * 0.9, lerpAlpha)
    }
    if (innerMatRef.current) {
      innerMatRef.current.color.lerp(targetColors.inner, lerpAlpha)
      innerMatRef.current.sheenColor.lerp(targetColors.sheen, lerpAlpha)
      innerMatRef.current.sheen = THREE.MathUtils.lerp(
        innerMatRef.current.sheen,
        targetColors.sheenStrength * 0.65,
        lerpAlpha,
      )
    }
    if (sleeveCapsMatRef.current) {
      sleeveCapsMatRef.current.color.lerp(targetColors.inner, lerpAlpha)
      sleeveCapsMatRef.current.sheenColor.lerp(targetColors.sheen, lerpAlpha)
      sleeveCapsMatRef.current.sheen = THREE.MathUtils.lerp(
        sleeveCapsMatRef.current.sheen,
        targetColors.sheenStrength * 0.65,
        lerpAlpha,
      )
    }
    if (neckTapeMatRef.current) {
      neckTapeMatRef.current.color.lerp(targetColors.neckTape, lerpAlpha)
    }
    if (stitchMatRef.current) {
      stitchMatRef.current.color.lerp(targetColors.stitch, lerpAlpha)
    }
  })

  const envIntensity = lightingMode === 'cinematic' ? 0.34 : 0.24
  const shadowOpacity = lightingMode === 'cinematic' ? 0.55 : 0.72

  return (
    <>
      <StudioEnvironment mode={lightingMode} />
      <LightingRig mode={lightingMode} />
      <CameraRig
        preset={cameraPreset}
        focusNonce={cameraFocusNonce}
        garmentGroupRef={garmentGroupRef}
        isTransitioningRef={isCameraTransitioningRef}
        isUserInteractingRef={isUserInteractingRef}
        turntableResumeAtRef={turntableResumeAtRef}
        onManualOrbitChange={onManualOrbitChange}
        onDraggingChange={onDraggingChange}
      />

      <group ref={garmentGroupRef} position={[0, 0.015, 0]}>
        {/* Unified Catmull-Clark sculpted cotton jersey body & seamlessly draped sleeves */}
        <mesh geometry={geometries.torso}>
          <meshPhysicalMaterial
            ref={torsoMatRef}
            color={initialPalette.bodyHex}
            vertexColors
            roughness={0.94}
            roughnessMap={fabricTextures.cottonRoughness}
            metalness={0.0}
            normalMap={fabricTextures.cottonNormal}
            normalScale={cottonNormalScale}
            sheen={initialPalette.sheenStrength}
            sheenRoughness={initialPalette.sheenRoughness}
            sheenColor={initialPalette.sheenHex}
            envMapIntensity={envIntensity}
          />
        </mesh>
        <mesh geometry={geometries.leftSleeve}>
          <meshPhysicalMaterial
            ref={leftSleeveMatRef}
            color={initialPalette.bodyHex}
            vertexColors
            roughness={0.94}
            roughnessMap={fabricTextures.cottonRoughness}
            metalness={0.0}
            normalMap={fabricTextures.cottonNormal}
            normalScale={cottonNormalScale}
            sheen={initialPalette.sheenStrength}
            sheenRoughness={initialPalette.sheenRoughness}
            sheenColor={initialPalette.sheenHex}
            envMapIntensity={envIntensity}
          />
        </mesh>
        <mesh geometry={geometries.rightSleeve}>
          <meshPhysicalMaterial
            ref={rightSleeveMatRef}
            color={initialPalette.bodyHex}
            vertexColors
            roughness={0.94}
            roughnessMap={fabricTextures.cottonRoughness}
            metalness={0.0}
            normalMap={fabricTextures.cottonNormal}
            normalScale={cottonNormalScale}
            sheen={initialPalette.sheenStrength}
            sheenRoughness={initialPalette.sheenRoughness}
            sheenColor={initialPalette.sheenHex}
            envMapIntensity={envIntensity}
          />
        </mesh>

        {/* Single continuous welded 1x1 ribbed crew-neck collar band (strict FrontSide) */}
        <mesh geometry={geometries.collar}>
          <meshPhysicalMaterial
            ref={collarMatRef}
            color={initialPalette.collarHex}
            vertexColors
            roughness={0.95}
            roughnessMap={fabricTextures.cottonRoughness}
            metalness={0.0}
            normalMap={fabricTextures.collarRibNormal}
            normalScale={collarNormalScale}
            sheen={initialPalette.sheenStrength * 0.9}
            sheenRoughness={0.78}
            sheenColor={initialPalette.sheenHex}
            envMapIntensity={envIntensity * 0.9}
            side={THREE.FrontSide}
          />
        </mesh>

        {/* Subtle tonal double-needle coverstitch lines at bottom hem and sleeve cuffs */}
        <mesh geometry={geometries.hemRings}>
          <meshStandardMaterial
            ref={stitchMatRef}
            color={initialPalette.stitchHex}
            roughness={0.92}
            metalness={0.0}
            envMapIntensity={envIntensity * 0.6}
          />
        </mesh>

        {/* Continuous solidified hollow torso interior + folded bottom hem rim (strict FrontSide) */}
        <mesh geometry={geometries.innerLining}>
          <meshPhysicalMaterial
            ref={innerMatRef}
            color={initialPalette.innerLiningHex}
            vertexColors
            roughness={0.96}
            roughnessMap={fabricTextures.cottonRoughness}
            metalness={0.0}
            normalMap={fabricTextures.cottonNormal}
            normalScale={printNormalScale}
            sheen={initialPalette.sheenStrength * 0.65}
            sheenRoughness={0.84}
            sheenColor={initialPalette.sheenHex}
            envMapIntensity={envIntensity * 0.65}
            side={THREE.FrontSide}
          />
        </mesh>

        <mesh geometry={geometries.neckTape}>
          <meshStandardMaterial
            ref={neckTapeMatRef}
            color={initialPalette.neckTapeHex}
            roughness={0.94}
            metalness={0.0}
            envMapIntensity={envIntensity * 0.35}
            side={THREE.FrontSide}
          />
        </mesh>

        {/* Continuous solidified hollow sleeve interiors + folded cuff rims (strict FrontSide) */}
        <mesh geometry={geometries.sleeveCaps}>
          <meshPhysicalMaterial
            ref={sleeveCapsMatRef}
            color={initialPalette.innerLiningHex}
            vertexColors
            roughness={0.96}
            roughnessMap={fabricTextures.cottonRoughness}
            metalness={0.0}
            normalMap={fabricTextures.cottonNormal}
            normalScale={printNormalScale}
            sheen={initialPalette.sheenStrength * 0.65}
            sheenRoughness={0.84}
            sheenColor={initialPalette.sheenHex}
            envMapIntensity={envIntensity * 0.65}
            side={THREE.FrontSide}
          />
        </mesh>

        {/* Four independent cloth-conforming UV print layers inheriting garment AO & cotton grain */}
        {SURFACE_ORDER.map((surface) => {
          const isVisible =
            (surface === 'front' && front !== null) ||
            (surface === 'back' && back !== null) ||
            (surface === 'left_sleeve' && leftSleeve !== null) ||
            (surface === 'right_sleeve' && rightSleeve !== null)

          return (
            <mesh
              key={surface}
              name={`print-surface-${surface}`}
              geometry={geometries.printMeshes[surface]}
              visible={isVisible}
              renderOrder={2}
            >
              <meshPhysicalMaterial
                map={surfaceTextures[surface].texture}
                vertexColors
                transparent
                alphaTest={0.01}
                depthWrite={false}
                roughness={0.78}
                metalness={0.0}
                normalMap={fabricTextures.cottonNormal}
                normalScale={printNormalScale}
                sheen={0.22}
                sheenRoughness={0.76}
                sheenColor="#f8fafc"
                envMapIntensity={envIntensity * 0.75}
                polygonOffset
                polygonOffsetFactor={-1}
                polygonOffsetUnits={-2}
              />
            </mesh>
          )
        })}
      </group>

      {/* Soft grounded studio contact shadow directly beneath the ghost-mannequin T-shirt */}
      <mesh
        position={[0, -0.405 * (sizeParams.bodyLengthCm / 72.0), 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={1}
      >
        <planeGeometry
          args={[
            0.92 * (sizeParams.chestWidthCm / 51.0),
            0.56 * (sizeParams.chestWidthCm / 51.0),
          ]}
        />
        <meshBasicMaterial
          map={fabricTextures.contactShadow}
          transparent
          opacity={shadowOpacity}
          depthWrite={false}
        />
      </mesh>
    </>
  )
}

export default function GarmentViewer() {
  const lightingMode = useDesignStore((s) => s.viewer.lightingMode)
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const cameraPreset = useDesignStore((s) => s.viewer.cameraPreset)
  const turntableSpeed = useDesignStore((s) => s.viewer.turntableSpeed)
  const garment = useDesignStore((s) => s.garment)
  const garmentColor = useDesignStore((s) => s.garmentColor)
  const focusCameraPreset = useDesignStore((s) => s.focusCameraPreset)

  const [isManualOrbit, setIsManualOrbit] = useState(false)
  const [isDragging, setIsDragging] = useState(false)

  const stageStyle =
    lightingMode === 'cinematic'
      ? {
          background:
            'radial-gradient(ellipse 75% 65% at 50% 42%, #242f44 0%, #111827 56%, #070b14 100%)',
        }
      : {
          background:
            'radial-gradient(ellipse 80% 70% at 50% 42%, #f8fafc 0%, #eef2f6 52%, #dde3ec 100%)',
        }

  const cameraStatusLabel = isManualOrbit
    ? 'Free Orbit'
    : CAMERA_PRESET_LABELS[cameraPreset]

  const hudPillClass =
    lightingMode === 'cinematic'
      ? 'rounded-full border border-white/15 bg-slate-950/65 text-slate-100 shadow-[0_6px_20px_rgba(0,0,0,0.35)] backdrop-blur-md'
      : 'rounded-full border border-white/75 bg-white/72 text-slate-800 shadow-[0_6px_20px_rgba(15,23,42,0.08)] backdrop-blur-md'

  const hudButtonClass =
    lightingMode === 'cinematic'
      ? 'rounded-full border border-white/18 bg-slate-900/72 text-slate-100 shadow-[0_6px_20px_rgba(0,0,0,0.35)] backdrop-blur-md transition hover:bg-slate-800/85 hover:border-white/30'
      : 'rounded-full border border-white/80 bg-white/78 text-slate-800 shadow-[0_6px_20px_rgba(15,23,42,0.08)] backdrop-blur-md transition hover:bg-white/95 hover:border-slate-300'

  return (
    <div
      data-testid="garment-viewer"
      data-lighting-mode={lightingMode}
      data-garment-size={garment?.size ?? 'M'}
      data-garment-color={garmentColor}
      data-camera-mode={isManualOrbit ? 'manual' : cameraPreset}
      style={stageStyle}
      className={`relative h-full min-h-[420px] w-full touch-none overflow-hidden rounded-[22px] select-none transition-all duration-300 ${
        isDragging ? 'cursor-grabbing' : 'cursor-grab'
      }`}
    >
      {/* Top-left floating glass badge: clearly distinguishes Editing Surface vs Camera View */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 z-10 flex flex-wrap items-center gap-2">
        <div
          data-testid="viewport-surface-camera-badge"
          className={`${hudPillClass} flex items-center gap-2 px-3 py-1.5 text-[11px] font-medium`}
        >
          <span className="h-2 w-2 rounded-full bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.65)]" />
          <span className="opacity-65">Editing:</span>
          <span data-testid="viewport-editing-surface" className="font-semibold">
            {SURFACE_LABELS[activeSurface]}
          </span>
          <span className="opacity-35">·</span>
          <span className="opacity-65">Camera:</span>
          <span data-testid="viewport-camera-view" className="font-semibold">
            {cameraStatusLabel}
          </span>
          <span className="opacity-35">·</span>
          <span data-testid="viewport-garment-size" className="font-semibold">
            Size {garment?.size ?? 'M'}
          </span>
        </div>

        {turntableSpeed !== 'off' && (
          <div className={`${hudPillClass} flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium`}>
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isDragging ? 'bg-amber-400' : 'animate-pulse bg-emerald-500'
              }`}
            />
            <span>{isDragging ? 'Turntable Paused' : `Turntable · ${turntableSpeed}`}</span>
          </div>
        )}
      </div>

      {/* Top-right floating Reset View pill */}
      <div className="absolute top-3.5 right-3.5 z-10 flex items-center gap-1.5">
        <button
          type="button"
          data-testid="viewport-reset-view"
          onClick={() => focusCameraPreset('overview')}
          title="Reset 3D camera to three-quarter studio view (R)"
          className={`${hudButtonClass} flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2.5 8a5.5 5.5 0 1 1 1.4 3.7" />
            <path d="M2.5 11.7V8h3.7" />
          </svg>
          <span>Reset View</span>
        </button>
      </div>

      {/* Subtle interaction hint positioned below top-left badge so it never overlaps the floating bottom dock */}
      <div
        data-testid="viewport-interaction-hint"
        className="pointer-events-none absolute top-[52px] left-3.5 z-10 hidden sm:flex"
      >
        <div className={`${hudPillClass} px-2.5 py-0.5 text-[10.5px] opacity-80`}>
          Drag to rotate · Scroll to zoom · Right-drag to pan
        </div>
      </div>

      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0.0, 0.01, 1.58], fov: 36, near: 0.05, far: 25 }}
        gl={{
          antialias: true,
          alpha: true,
          preserveDrawingBuffer: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.96,
        }}
      >
        <TShirtScene
          onManualOrbitChange={setIsManualOrbit}
          onDraggingChange={setIsDragging}
        />
      </Canvas>
    </div>
  )
}
