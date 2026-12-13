/**
 * Interactive 3D T-Shirt Garment Viewer (Three.js + React Three Fiber).
 *
 * - Renders an original procedural short-sleeve crew-neck T-shirt with four
 *   dedicated surface-conforming UV print meshes (front, back, left_sleeve, right_sleeve).
 * - Subscribes to garment color, viewer preferences, and ALL four surfaces so any
 *   2D edit, upload, or undo/redo updates the 3D garment in real time without
 *   remounting the WebGL canvas.
 * - Explicitly disposes all manually created geometries, textures, and materials.
 * - Never writes to Zustand inside useFrame.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useDesignStore } from '../store/useDesignStore.ts'
import { resolveBackendAssetUrl } from '../services/apiClient.ts'
import type { GarmentSurfaceConfig, SurfaceName } from '../types/api.ts'
import type {
  CameraPreset,
  LightingMode,
  SurfacePlacementState,
  TurntableSpeed,
} from '../types/design.ts'
import { SURFACE_ORDER } from '../types/design.ts'
import { getSurfaceCalibration } from '../utils/printValidation.ts'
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
import { createProceduralTShirtGeometries } from '../utils/tshirtGeometry.ts'

const TURNTABLE_RAD_PER_SEC: Record<TurntableSpeed, number> = {
  off: 0,
  slow: 0.3,
  normal: 0.72,
  fast: 1.45,
}

const MAX_CACHED_ARTWORK_IMAGES = 16

const SURFACE_CANVAS_SIZE: Record<SurfaceName, readonly [number, number]> = {
  front: [1024, 1365],
  back: [1024, 1365],
  left_sleeve: [768, 768],
  right_sleeve: [768, 768],
}

function createCottonBumpTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, size, size)
    for (let y = 0; y < size; y += 2) {
      for (let x = 0; x < size; x += 2) {
        const shade = ((x + y) % 4 === 0 ? 136 : 120) + ((x * 7 + y * 13) % 9) - 4
        ctx.fillStyle = `rgb(${shade},${shade},${shade})`
        ctx.fillRect(x, y, 2, 2)
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(14, 14)
  tex.needsUpdate = true
  return tex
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
  surfaceConfig: GarmentSurfaceConfig | null | undefined,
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

  const cal = getSurfaceCalibration(surfaceConfig, surface)
  const printableW = cal ? cal.printable_width_cm : surface.includes('sleeve') ? 10 : 30
  const printableH = cal ? cal.printable_height_cm : surface.includes('sleeve') ? 10 : 40

  const centerX = placement.x * canvas.width
  const centerY = placement.y * canvas.height
  const drawW = (placement.widthCm / printableW) * canvas.width
  const drawH = (placement.heightCm / printableH) * canvas.height

  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(centerX, centerY)
  ctx.rotate((placement.rotation * Math.PI) / 180)
  ctx.drawImage(image, -drawW / 2, -drawH / 2, drawW, drawH)
  ctx.restore()

  texture.needsUpdate = true
}

function CameraRig({
  preset,
  focusNonce,
  garmentGroupRef,
  isTransitioningRef,
}: {
  preset: CameraPreset
  focusNonce: number
  garmentGroupRef: React.RefObject<THREE.Group | null>
  isTransitioningRef: React.MutableRefObject<boolean>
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
    controls.dampingFactor = 0.08
    controls.enablePan = false
    controls.minDistance = CAMERA_MIN_DISTANCE
    controls.maxDistance = CAMERA_MAX_DISTANCE
    controls.minPolarAngle = CAMERA_MIN_POLAR_ANGLE
    controls.maxPolarAngle = CAMERA_MAX_POLAR_ANGLE
    controls.target.set(0, -0.01, 0)
    controls.update()

    const onStartInteraction = () => {
      // Cancel any active preset orbital animation immediately when the user orbits/zooms manually.
      transitionRef.current = null
      isTransitioningRef.current = false
      controls.enableDamping = true
    }

    const onEndInteraction = () => {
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
    }
  }, [camera, gl, isTransitioningRef])

  useEffect(() => {
    const controls = controlsRef.current
    if (!controls) {
      return
    }
    if (!hasInitializedRef.current && focusNonce === 0) {
      // Initial mount already starts at canonical Front camera position; avoid pointless initial lerp.
      hasInitializedRef.current = true
      activePresetRef.current = preset
      return
    }
    hasInitializedRef.current = true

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
  }, [camera, focusNonce, garmentGroupRef, isTransitioningRef, preset])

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
  })

  return null
}

function LightingRig({ mode }: { mode: LightingMode }) {
  if (mode === 'cinematic') {
    return (
      <>
        <ambientLight intensity={0.32} color="#cbd5e1" />
        <hemisphereLight args={['#94a3b8', '#0f172a', 0.45]} />
        <directionalLight position={[2.6, 2.8, 2.2]} intensity={2.15} color="#fff7ed" />
        <directionalLight position={[-2.8, 1.4, -2.2]} intensity={1.35} color="#60a5fa" />
        <directionalLight position={[0, -1.6, 1.8]} intensity={0.35} color="#a5b4fc" />
      </>
    )
  }

  return (
    <>
      <ambientLight intensity={0.78} color="#ffffff" />
      <hemisphereLight args={['#ffffff', '#cbd5e1', 0.65]} />
      <directionalLight position={[2.2, 3.0, 2.6]} intensity={1.25} color="#ffffff" />
      <directionalLight position={[-2.4, 1.8, 1.8]} intensity={0.65} color="#f8fafc" />
      <directionalLight position={[0, 2.2, -2.8]} intensity={0.85} color="#f1f5f9" />
    </>
  )
}

function TShirtScene() {
  const garmentColor = useDesignStore((s) => s.garmentColor)
  const surfaceConfig = useDesignStore((s) => s.garment?.surface_config)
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
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map())
  const inFlightImagesRef = useRef<Map<string, HTMLImageElement>>(new Map())

  const geometries = useMemo(() => createProceduralTShirtGeometries(), [])
  const cottonBump = useMemo(() => createCottonBumpTexture(), [])

  const surfaceTextures = useMemo(() => {
    const map = {} as Record<SurfaceName, SurfaceTextureBundle>
    for (const surface of SURFACE_ORDER) {
      const [width, height] = SURFACE_CANVAS_SIZE[surface]
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = 8
      texture.generateMipmaps = true
      texture.minFilter = THREE.LinearMipmapLinearFilter
      texture.magFilter = THREE.LinearFilter
      map[surface] = { canvas, texture }
    }
    return map
  }, [])

  // Explicit disposal of all manually created Three.js geometries & textures on unmount.
  useEffect(() => {
    const cache = imageCacheRef.current
    const inFlight = inFlightImagesRef.current
    return () => {
      geometries.dispose()
      cottonBump.dispose()
      for (const surface of SURFACE_ORDER) {
        surfaceTextures[surface].texture.dispose()
      }
      cache.clear()
      inFlight.clear()
    }
  }, [geometries, cottonBump, surfaceTextures])

  // Sync each surface independently onto its dedicated CanvasTexture with in-flight
  // deduplication and bounded LRU cache eviction to prevent duplicate fetches or leaks.
  const syncSurfaceTexture = useCallback(
    (surface: SurfaceName, placement: SurfacePlacementState | null) => {
      const bundle = surfaceTextures[surface]
      if (!placement) {
        drawPlacementOntoCanvas(bundle, null, null, surface, surfaceConfig)
        return
      }
      const resolvedUrl = resolveBackendAssetUrl(placement.fileUrl)
      const cache = imageCacheRef.current
      const cached = cache.get(resolvedUrl)
      if (cached && cached.complete && cached.naturalWidth > 0) {
        // Refresh LRU recency on hit.
        cache.delete(resolvedUrl)
        cache.set(resolvedUrl, cached)
        drawPlacementOntoCanvas(bundle, placement, cached, surface, surfaceConfig)
        return
      }
      if (inFlightImagesRef.current.has(resolvedUrl)) {
        // Image fetch already in progress; onload reads latest store state for every surface using it.
        return
      }

      const img = new Image()
      img.crossOrigin = 'anonymous'
      inFlightImagesRef.current.set(resolvedUrl, img)

      img.onload = () => {
        inFlightImagesRef.current.delete(resolvedUrl)
        cache.delete(resolvedUrl)
        cache.set(resolvedUrl, img)

        // Evict oldest inactive artwork images beyond bounded cache cap.
        const currentSurfaces = useDesignStore.getState().surfaces
        const activeUrls = new Set<string>()
        for (const s of SURFACE_ORDER) {
          const p = currentSurfaces[s]
          if (p) {
            activeUrls.add(resolveBackendAssetUrl(p.fileUrl))
          }
        }
        if (cache.size > MAX_CACHED_ARTWORK_IMAGES) {
          for (const key of cache.keys()) {
            if (cache.size <= MAX_CACHED_ARTWORK_IMAGES) {
              break
            }
            if (!activeUrls.has(key)) {
              cache.delete(key)
            }
          }
        }

        // Redraw any surface currently referencing this URL using latest store state.
        const latestCfg = useDesignStore.getState().garment?.surface_config
        for (const s of SURFACE_ORDER) {
          const latest = currentSurfaces[s]
          if (latest && resolveBackendAssetUrl(latest.fileUrl) === resolvedUrl) {
            drawPlacementOntoCanvas(surfaceTextures[s], latest, img, s, latestCfg)
          }
        }
      }

      img.onerror = () => {
        inFlightImagesRef.current.delete(resolvedUrl)
      }

      img.src = resolvedUrl
    },
    [surfaceConfig, surfaceTextures],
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

  // Smooth turntable animation directly on the Three.js Group ref (zero Zustand writes).
  // Pauses cleanly during an active camera preset transition so yaw reset never fights turntable spin.
  useFrame((_state, delta) => {
    const speed = TURNTABLE_RAD_PER_SEC[turntableSpeed]
    if (speed > 0 && garmentGroupRef.current && !isCameraTransitioningRef.current) {
      garmentGroupRef.current.rotation.y += Math.min(delta, 0.05) * speed
    }
  })

  // Slightly darkened rib/collar tint derived from garment colour for visual realism.
  const collarColor = useMemo(() => {
    const c = new THREE.Color(garmentColor)
    c.multiplyScalar(0.93)
    return `#${c.getHexString()}`
  }, [garmentColor])

  return (
    <>
      <LightingRig mode={lightingMode} />
      <CameraRig
        preset={cameraPreset}
        focusNonce={cameraFocusNonce}
        garmentGroupRef={garmentGroupRef}
        isTransitioningRef={isCameraTransitioningRef}
      />

      <group ref={garmentGroupRef} position={[0, 0.01, 0]}>
        {/* Main T-shirt cotton fabric shells */}
        <mesh geometry={geometries.torso}>
          <meshStandardMaterial
            color={garmentColor}
            roughness={0.88}
            metalness={0.02}
            bumpMap={cottonBump}
            bumpScale={0.0014}
          />
        </mesh>

        <mesh geometry={geometries.leftSleeve}>
          <meshStandardMaterial
            color={garmentColor}
            roughness={0.88}
            metalness={0.02}
            bumpMap={cottonBump}
            bumpScale={0.0014}
          />
        </mesh>

        <mesh geometry={geometries.rightSleeve}>
          <meshStandardMaterial
            color={garmentColor}
            roughness={0.88}
            metalness={0.02}
            bumpMap={cottonBump}
            bumpScale={0.0014}
          />
        </mesh>

        {/* Ribbed crew-neck collar and subtle stitched hem/cuff trims */}
        <mesh geometry={geometries.collar}>
          <meshStandardMaterial
            color={collarColor}
            roughness={0.92}
            metalness={0.01}
            bumpMap={cottonBump}
            bumpScale={0.002}
          />
        </mesh>

        <mesh geometry={geometries.hemRings}>
          <meshStandardMaterial
            color={collarColor}
            roughness={0.9}
            metalness={0.01}
          />
        </mesh>

        {/* Dark interior neck/hem/cuff linings */}
        <mesh geometry={geometries.innerLining}>
          <meshStandardMaterial
            color="#1e293b"
            roughness={0.96}
            metalness={0}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh geometry={geometries.sleeveCaps}>
          <meshStandardMaterial
            color="#1e293b"
            roughness={0.96}
            metalness={0}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Four independent conforming UV print layers with transparent compositing */}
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
              <meshStandardMaterial
                map={surfaceTextures[surface].texture}
                transparent
                alphaTest={0.01}
                depthWrite={false}
                roughness={0.78}
                metalness={0.02}
                polygonOffset
                polygonOffsetFactor={-1}
                polygonOffsetUnits={-2}
              />
            </mesh>
          )
        })}
      </group>
    </>
  )
}

export default function GarmentViewer() {
  const lightingMode = useDesignStore((s) => s.viewer.lightingMode)
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const garmentColor = useDesignStore((s) => s.garmentColor)

  const backdropClass =
    lightingMode === 'cinematic'
      ? 'bg-gradient-to-b from-slate-900 via-slate-950 to-black'
      : 'bg-gradient-to-b from-slate-100 via-slate-200 to-slate-300'

  return (
    <div
      data-testid="garment-viewer"
      data-lighting-mode={lightingMode}
      data-garment-color={garmentColor}
      className={`relative h-full min-h-[420px] w-full overflow-hidden rounded-xl border border-slate-700/80 ${backdropClass} transition-colors duration-300`}
    >
      <div className="pointer-events-none absolute top-3 left-3 z-10 flex items-center gap-2 rounded-full bg-slate-950/75 px-3 py-1 text-xs font-medium text-slate-200 backdrop-blur-sm">
        <span className="h-2 w-2 rounded-full bg-emerald-400" />
        <span>3D Preview</span>
        <span className="text-slate-400">·</span>
        <span className="capitalize">{activeSurface.replace('_', ' ')}</span>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-md bg-slate-950/65 px-2.5 py-1 text-[11px] text-slate-300 backdrop-blur-sm">
        Drag to orbit · Scroll to zoom
      </div>

      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0.0, 0.02, 1.62], fov: 38, near: 0.05, far: 25 }}
        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
      >
        <TShirtScene />
      </Canvas>
    </div>
  )
}
