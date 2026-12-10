import { useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import type { Mesh } from 'three'
import { useVerificationStore } from '../store/useVerificationStore'

type RotationSpeed = ReturnType<
  typeof useVerificationStore.getState
>['rotationSpeed']

const ROTATION_SPEEDS: Record<RotationSpeed, number> = {
  off: 0,
  slow: 0.3,
  normal: 0.6,
  fast: 1.2,
}

const INITIAL_CUBE_ROTATION: [number, number, number] = [0.3, 0.4, 0]

function RotatingCube() {
  const meshRef = useRef<Mesh>(null)
  const color = useVerificationStore((state) => state.color)
  const rotationSpeed = useVerificationStore((state) => state.rotationSpeed)
  const rotationRate = ROTATION_SPEEDS[rotationSpeed]

  useFrame((_, delta) => {
    if (meshRef.current && rotationRate > 0) {
      meshRef.current.rotation.y += delta * rotationRate
    }
  })

  return (
    <mesh ref={meshRef} rotation={INITIAL_CUBE_ROTATION}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color={color} />
    </mesh>
  )
}

export default function ThreeVerification() {
  return (
    <section
      data-testid="three-verification"
      className="w-full px-6 py-6"
    >
      <h2>3D Rendering Verification</h2>

      <div className="h-80 w-full overflow-hidden rounded-lg">
        <Canvas
          camera={{ position: [3, 2, 4], fov: 45 }}
          dpr={[1, 2]}
          fallback={<p>WebGL is unavailable in this browser.</p>}
        >
          <color attach="background" args={['#111827']} />
          <ambientLight intensity={0.5} />
          <directionalLight position={[3, 4, 5]} intensity={2} />
          <RotatingCube />
        </Canvas>
      </div>
    </section>
  )
}
