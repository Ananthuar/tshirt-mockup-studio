/**
 * Spherical orbital camera transition utilities for GarmentViewer.
 *
 * Why spherical interpolation instead of Cartesian Vector3.lerp:
 * - Linearly lerping between opposite presets (e.g. Front [0, 0.02, +1.62] ->
 *   Back [0, 0.02, -1.62] around target [0, -0.01, 0]) drives the camera straight
 *   through the garment center where OrbitControls clamps radius to minDistance
 *   and pushes the polar angle to minPolarAngle, trapping 60/120 FPS clients in a
 *   fixed-point singularity looking down at the collar.
 * - Interpolating spherical coordinates (radius, phi, theta) around the orbiting
 *   target with shortest-arc azimuth and deterministic 180-degree tie-breaking
 *   guarantees smooth, frame-rate-independent orbital arcs that never clip through
 *   the garment or stall at a pole.
 */

import * as THREE from 'three'
import type { CameraPreset } from '../types/design.ts'
import { CAMERA_PRESETS } from './tshirtGeometry.ts'

export const CAMERA_MIN_DISTANCE = 0.48
export const CAMERA_MAX_DISTANCE = 2.5
export const CAMERA_MIN_POLAR_ANGLE = Math.PI * 0.04
export const CAMERA_MAX_POLAR_ANGLE = Math.PI * 0.96
export const CAMERA_TRANSITION_DURATION_SEC = 0.62

export interface CameraOrbitalTransition {
  startTarget: THREE.Vector3
  endTarget: THREE.Vector3
  startRadius: number
  endRadius: number
  startPhi: number
  endPhi: number
  startTheta: number
  deltaTheta: number
  startGarmentYaw: number
  elapsedSec: number
  durationSec: number
}

export interface CameraSample {
  position: THREE.Vector3
  target: THREE.Vector3
  garmentYaw: number
  completed: boolean
}

/**
 * Wrap any angle in radians into (-PI, PI].
 */
export function wrapAngleSignedPi(angleRad: number): number {
  let wrapped = ((angleRad + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI
  if (wrapped <= -Math.PI) {
    wrapped += Math.PI * 2
  }
  return wrapped
}

/**
 * Smooth cubic ease-in-out in [0, 1].
 */
export function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2
}

/**
 * Compute canonical spherical distance of a preset from its target.
 */
export function getPresetBaseRadius(preset: CameraPreset): number {
  const cfg = CAMERA_PRESETS[preset]
  const dx = cfg.position[0] - cfg.target[0]
  const dy = cfg.position[1] - cfg.target[1]
  const dz = cfg.position[2] - cfg.target[2]
  return Math.hypot(dx, dy, dz)
}

/**
 * Compute shortest azimuthal delta from startTheta to endTheta, with a deterministic
 * positive (+PI) orbital tie-breaker for opposite (180-degree) views such as Front <-> Back.
 */
export function computeShortestAzimuthDelta(
  startTheta: number,
  endTheta: number,
): number {
  const rawDelta = wrapAngleSignedPi(endTheta - startTheta)
  // For exact or near-exact opposite presets (e.g. Front 0 <-> Back PI), always orbit
  // smoothly in a deterministic direction (+PI) rather than flickering near +/-PI.
  if (Math.abs(Math.abs(rawDelta) - Math.PI) < 1e-4) {
    return Math.PI
  }
  return rawDelta
}

/**
 * Create a smooth, bounded spherical orbital transition from the live camera state
 * to a target CameraPreset, optionally preserving the user's relative zoom scale.
 */
export function createCameraOrbitalTransition(params: {
  currentPosition: THREE.Vector3
  currentTarget: THREE.Vector3
  currentGarmentYaw: number
  preset: CameraPreset
  zoomScale?: number
  durationSec?: number
}): CameraOrbitalTransition {
  const cfg = CAMERA_PRESETS[params.preset]
  const startTarget = params.currentTarget.clone()
  const endTarget = new THREE.Vector3(...cfg.target)

  const startOffset = params.currentPosition.clone().sub(startTarget)
  const startSpherical = new THREE.Spherical().setFromVector3(startOffset)

  const endOffset = new THREE.Vector3(...cfg.position).sub(endTarget)
  const endSpherical = new THREE.Spherical().setFromVector3(endOffset)

  // Preserve user zoom ratio on surface presets; Reset View ('overview') always restores canonical distance.
  const effectiveZoomScale =
    params.preset === 'overview'
      ? 1.0
      : Math.max(0.65, Math.min(1.35, params.zoomScale ?? 1.0))

  const startRadius = THREE.MathUtils.clamp(
    startSpherical.radius,
    CAMERA_MIN_DISTANCE,
    CAMERA_MAX_DISTANCE,
  )
  const endRadius = THREE.MathUtils.clamp(
    endSpherical.radius * effectiveZoomScale,
    CAMERA_MIN_DISTANCE,
    CAMERA_MAX_DISTANCE,
  )
  const startPhi = THREE.MathUtils.clamp(
    startSpherical.phi,
    CAMERA_MIN_POLAR_ANGLE,
    CAMERA_MAX_POLAR_ANGLE,
  )
  const endPhi = THREE.MathUtils.clamp(
    endSpherical.phi,
    CAMERA_MIN_POLAR_ANGLE,
    CAMERA_MAX_POLAR_ANGLE,
  )

  const deltaTheta = computeShortestAzimuthDelta(startSpherical.theta, endSpherical.theta)
  const startGarmentYaw = wrapAngleSignedPi(params.currentGarmentYaw)

  return {
    startTarget,
    endTarget,
    startRadius,
    endRadius,
    startPhi,
    endPhi,
    startTheta: startSpherical.theta,
    deltaTheta,
    startGarmentYaw,
    elapsedSec: 0,
    durationSec: params.durationSec ?? CAMERA_TRANSITION_DURATION_SEC,
  }
}

/**
 * Advance a spherical orbital transition by `deltaSec` and return the exact camera
 * position, orbit target, garment yaw, and completion flag.
 */
export function advanceCameraOrbitalTransition(
  transition: CameraOrbitalTransition,
  deltaSec: number,
): CameraSample {
  const safeDelta = Math.max(0, Math.min(deltaSec, 0.1))
  transition.elapsedSec = Math.min(transition.durationSec, transition.elapsedSec + safeDelta)

  const rawT =
    transition.durationSec > 0 ? transition.elapsedSec / transition.durationSec : 1
  const eased = rawT >= 1 ? 1 : easeInOutCubic(rawT)

  const radius = THREE.MathUtils.lerp(transition.startRadius, transition.endRadius, eased)
  const phi = THREE.MathUtils.clamp(
    THREE.MathUtils.lerp(transition.startPhi, transition.endPhi, eased),
    CAMERA_MIN_POLAR_ANGLE,
    CAMERA_MAX_POLAR_ANGLE,
  )
  const theta = transition.startTheta + transition.deltaTheta * eased

  const target = new THREE.Vector3().lerpVectors(
    transition.startTarget,
    transition.endTarget,
    eased,
  )
  const offset = new THREE.Vector3().setFromSpherical(
    new THREE.Spherical(radius, phi, theta),
  )
  const position = target.clone().add(offset)
  const garmentYaw = rawT >= 1 ? 0 : transition.startGarmentYaw * (1 - eased)

  return {
    position,
    target,
    garmentYaw,
    completed: rawT >= 1,
  }
}
