import { create } from 'zustand'

type RotationSpeed = 'off' | 'slow' | 'normal' | 'fast'

interface VerificationState {
  color: string
  rotationSpeed: RotationSpeed
  setColor: (color: string) => void
  setRotationSpeed: (speed: RotationSpeed) => void
  reset: () => void
}

export const useVerificationStore =
  create<VerificationState>()((set) => ({
    color: '#10b981',
    rotationSpeed: 'normal',

    setColor: (color) => set({ color }),

    setRotationSpeed: (rotationSpeed) =>
      set({ rotationSpeed }),

    reset: () =>
      set({
        color: '#10b981',
        rotationSpeed: 'normal',
      }),
  }))
