import { useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import type { Mesh } from 'three'

function RotatingCube() {
  const meshRef = useRef<Mesh>(null)

  useFrame((_, delta) => {
    if (meshRef.current) {
      meshRef.current.rotation.y += delta * 0.6
    }
  })

  return (
    <mesh ref={meshRef} rotation={[0.3, 0.4, 0]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#10b981" />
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
