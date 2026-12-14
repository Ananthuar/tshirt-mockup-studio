/**
 * Unified, CORS-safe artwork asset loader & bounded LRU blob cache shared by BOTH
 * the 2D Design Editor / AI Comparison Modal and the 3D GarmentViewer.
 *
 * Why this eliminates broken 2D image placeholders:
 * - Previously, GarmentViewer fetched artwork URLs with `img.crossOrigin = 'anonymous'`
 *   while DesignEditor rendered raw `<img src={url} />` without `crossOrigin` against
 *   `Cache-Control: private, no-store` backend responses — inviting mixed CORS/no-CORS
 *   cache collisions, transient load failures, and permanent broken-image icons with no
 *   loading indicator or retry path.
 * - Loading every artwork once via `fetch(url, { mode: 'cors', credentials: 'omit' })`
 *   -> verified `Blob` -> managed `objectUrl` + decoded `HTMLImageElement` guarantees
 *   100% consistent CORS behavior, zero duplicate network fetches between 2D and 3D,
 *   clean loading/error/retry states, and leak-free LRU `URL.revokeObjectURL` cleanup.
 */

import { useCallback, useEffect, useState } from 'react'
import { resolveBackendAssetUrl } from '../services/apiClient.ts'

export interface LoadedArtworkAsset {
  resolvedUrl: string
  objectUrl: string
  image: HTMLImageElement
  byteSize: number
}

export interface ArtworkAssetHookState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  objectUrl: string | null
  image: HTMLImageElement | null
  errorMessage: string | null
  retry: () => void
}

const MAX_CACHED_ASSETS = 24
const RETRY_DELAY_MS = 260

const assetCache = new Map<string, LoadedArtworkAsset>()
const inFlightLoads = new Map<string, Promise<LoadedArtworkAsset>>()
const activeRefCounts = new Map<string, number>()

function touchLru(key: string, entry: LoadedArtworkAsset): void {
  assetCache.delete(key)
  assetCache.set(key, entry)
}

function evictOverflow(): void {
  if (assetCache.size <= MAX_CACHED_ASSETS) {
    return
  }
  for (const [key, entry] of assetCache.entries()) {
    if (assetCache.size <= MAX_CACHED_ASSETS) {
      break
    }
    if ((activeRefCounts.get(key) ?? 0) > 0) {
      continue
    }
    assetCache.delete(key)
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(entry.objectUrl)
    }
  }
}

export function retainArtworkAsset(fileUrl: string): () => void {
  const key = resolveBackendAssetUrl(fileUrl)
  if (!key) {
    return () => {}
  }
  activeRefCounts.set(key, (activeRefCounts.get(key) ?? 0) + 1)
  return () => {
    const next = Math.max(0, (activeRefCounts.get(key) ?? 1) - 1)
    if (next === 0) {
      activeRefCounts.delete(key)
    } else {
      activeRefCounts.set(key, next)
    }
    evictOverflow()
  }
}

function decodeImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      // Headless Node unit-test fallback
      resolve({ complete: true, naturalWidth: 1, naturalHeight: 1 } as HTMLImageElement)
      return
    }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => {
      if (img.naturalWidth === 0 || img.naturalHeight === 0) {
        reject(new Error('Decoded image has empty dimensions.'))
        return
      }
      resolve(img)
    }
    img.onerror = () => {
      reject(new Error('Browser failed to decode artwork image.'))
    }
    img.src = url
  })
}

async function fetchAndDecodeOnce(resolvedUrl: string): Promise<LoadedArtworkAsset> {
  if (/^(blob:|data:)/i.test(resolvedUrl)) {
    const image = await decodeImageFromUrl(resolvedUrl)
    return { resolvedUrl, objectUrl: resolvedUrl, image, byteSize: 0 }
  }

  const response = await fetch(resolvedUrl, {
    method: 'GET',
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-cache',
  })
  if (!response.ok) {
    throw new Error(`Artwork file request returned HTTP ${response.status}.`)
  }
  const blob = await response.blob()
  if (blob.size === 0) {
    throw new Error('Artwork file response was empty.')
  }

  const objectUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(blob)
      : resolvedUrl

  try {
    const image = await decodeImageFromUrl(objectUrl)
    return {
      resolvedUrl,
      objectUrl,
      image,
      byteSize: blob.size,
    }
  } catch (err) {
    if (
      objectUrl !== resolvedUrl &&
      typeof URL !== 'undefined' &&
      typeof URL.revokeObjectURL === 'function'
    ) {
      URL.revokeObjectURL(objectUrl)
    }
    throw err
  }
}

/**
 * Load and cache a verified artwork image + managed blob object URL with single-flight
 * deduplication and automatic single retry on transient failure.
 */
export async function loadArtworkAsset(
  fileUrl: string,
  options: { forceReload?: boolean } = {},
): Promise<LoadedArtworkAsset> {
  const resolvedUrl = resolveBackendAssetUrl(fileUrl)
  if (!resolvedUrl) {
    throw new Error('Artwork URL is empty.')
  }

  if (options.forceReload) {
    const prev = assetCache.get(resolvedUrl)
    if (prev) {
      assetCache.delete(resolvedUrl)
      if (
        prev.objectUrl !== prev.resolvedUrl &&
        typeof URL !== 'undefined' &&
        typeof URL.revokeObjectURL === 'function'
      ) {
        URL.revokeObjectURL(prev.objectUrl)
      }
    }
  } else {
    const cached = assetCache.get(resolvedUrl)
    if (cached && cached.image.complete && cached.image.naturalWidth > 0) {
      touchLru(resolvedUrl, cached)
      return cached
    }
  }

  const existing = inFlightLoads.get(resolvedUrl)
  if (existing) {
    return existing
  }

  const promise = (async () => {
    try {
      return await fetchAndDecodeOnce(resolvedUrl)
    } catch (firstErr) {
      // Wait briefly and retry once automatically to recover from transient backend/cache races.
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
      try {
        return await fetchAndDecodeOnce(resolvedUrl)
      } catch {
        throw firstErr
      }
    }
  })()
    .then((loaded) => {
      inFlightLoads.delete(resolvedUrl)
      touchLru(resolvedUrl, loaded)
      evictOverflow()
      return loaded
    })
    .catch((err: unknown) => {
      inFlightLoads.delete(resolvedUrl)
      throw err
    })

  inFlightLoads.set(resolvedUrl, promise)
  return promise
}

export function getCachedArtworkAsset(fileUrl: string): LoadedArtworkAsset | null {
  const resolvedUrl = resolveBackendAssetUrl(fileUrl)
  if (!resolvedUrl) {
    return null
  }
  const cached = assetCache.get(resolvedUrl)
  if (cached && cached.image.complete && cached.image.naturalWidth > 0) {
    touchLru(resolvedUrl, cached)
    return cached
  }
  return null
}

/**
 * Clear all cached artwork blob URLs (useful for tests or explicit teardown).
 */
export function clearArtworkAssetCache(): void {
  for (const entry of assetCache.values()) {
    if (
      entry.objectUrl !== entry.resolvedUrl &&
      typeof URL !== 'undefined' &&
      typeof URL.revokeObjectURL === 'function'
    ) {
      URL.revokeObjectURL(entry.objectUrl)
    }
  }
  assetCache.clear()
  inFlightLoads.clear()
  activeRefCounts.clear()
}

/**
 * React hook providing guaranteed CORS-safe artwork loading, loading shimmer state,
 * and explicit error + retry recovery for 2D editor and AI preview dialogs.
 */
export function useArtworkAsset(fileUrl: string | null): ArtworkAssetHookState {
  const [reloadNonce, setReloadNonce] = useState(0)
  const [resolvedState, setResolvedState] = useState<{
    forUrl: string | null
    forNonce: number
    status: 'ready' | 'error'
    objectUrl: string | null
    image: HTMLImageElement | null
    errorMessage: string | null
  }>({
    forUrl: null,
    forNonce: 0,
    status: 'ready',
    objectUrl: null,
    image: null,
    errorMessage: null,
  })

  const retry = useCallback(() => {
    setReloadNonce((n) => n + 1)
  }, [])

  useEffect(() => {
    if (!fileUrl) {
      return
    }
    let active = true
    const release = retainArtworkAsset(fileUrl)

    loadArtworkAsset(fileUrl, { forceReload: reloadNonce > 0 })
      .then((loaded) => {
        if (!active) {
          return
        }
        setResolvedState({
          forUrl: fileUrl,
          forNonce: reloadNonce,
          status: 'ready',
          objectUrl: loaded.objectUrl,
          image: loaded.image,
          errorMessage: null,
        })
      })
      .catch((err: unknown) => {
        if (!active) {
          return
        }
        setResolvedState({
          forUrl: fileUrl,
          forNonce: reloadNonce,
          status: 'error',
          objectUrl: null,
          image: null,
          errorMessage:
            err instanceof Error ? err.message : 'Unable to load artwork image.',
        })
      })

    return () => {
      active = false
      release()
    }
  }, [fileUrl, reloadNonce])

  if (!fileUrl) {
    return { status: 'idle', objectUrl: null, image: null, errorMessage: null, retry }
  }

  // Synchronous cache hit avoids even a 1-frame shimmer when switching between already-loaded surfaces
  const cached = reloadNonce === 0 ? getCachedArtworkAsset(fileUrl) : null
  if (cached) {
    return {
      status: 'ready',
      objectUrl: cached.objectUrl,
      image: cached.image,
      errorMessage: null,
      retry,
    }
  }

  if (resolvedState.forUrl === fileUrl && resolvedState.forNonce === reloadNonce) {
    return {
      status: resolvedState.status,
      objectUrl: resolvedState.objectUrl,
      image: resolvedState.image,
      errorMessage: resolvedState.errorMessage,
      retry,
    }
  }

  return { status: 'loading', objectUrl: null, image: null, errorMessage: null, retry }
}
