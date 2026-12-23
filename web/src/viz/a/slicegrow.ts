/**
 * Exact model of the Go 1.27 runtime's slice growth for 8-byte, pointer-free
 * elements (e.g. []int on amd64/arm64): runtime.nextslicecap followed by
 * runtime.roundupsize (malloc size classes). This is a runtime implementation
 * detail, not a language-spec guarantee.
 *
 * Source: $GOROOT/src/runtime/slice.go (growslice, nextslicecap),
 * runtime/msize.go (roundupsize), internal/runtime/gc/sizeclasses.go.
 */

/** Malloc size classes in bytes (internal/runtime/gc.SizeClassToSize). */
export const SIZE_CLASSES = [
  0, 8, 16, 24, 32, 48, 64, 80, 96, 112, 128, 144, 160, 176, 192, 208, 224, 240, 256, 288, 320, 352, 384, 416,
  448, 480, 512, 576, 640, 704, 768, 896, 1024, 1152, 1280, 1408, 1536, 1792, 2048, 2304, 2688, 3072, 3200,
  3456, 4096, 4864, 5376, 6144, 6528, 6784, 6912, 8192, 9472, 9728, 10240, 10880, 12288, 13568, 14336, 16384,
  18432, 19072, 20480, 21760, 24576, 27264, 28672, 32768,
]
const MAX_SMALL_SIZE = 32768
const MALLOC_HEADER_SIZE = 8
const PAGE_SIZE = 8192

/** runtime.nextslicecap */
export function nextSliceCap(newLen: number, oldCap: number): number {
  let newcap = oldCap
  const doublecap = newcap + newcap
  if (newLen > doublecap) return newLen
  const threshold = 256
  if (oldCap < threshold) return doublecap
  for (;;) {
    newcap += Math.floor((newcap + 3 * threshold) / 4)
    if (newcap >= newLen) break
  }
  return newcap
}

/** runtime.roundupsize for noscan (pointer-free) allocations. */
export function roundUpSize(size: number): number {
  if (size <= MAX_SMALL_SIZE - MALLOC_HEADER_SIZE) {
    for (const c of SIZE_CLASSES) if (c >= size) return c
  }
  return Math.ceil(size / PAGE_SIZE) * PAGE_SIZE
}

export interface Growth {
  /** cap chosen by nextslicecap (elements). */
  rawCap: number
  /** bytes requested before rounding. */
  requestedBytes: number
  /** bytes actually allocated (size class / page rounding). */
  allocBytes: number
  /** final capacity in elements. */
  newCap: number
}

/** Capacity of the new backing array when appending grows a slice of 8-byte elements. */
export function growSlice(oldCap: number, newLen: number, elemSize = 8): Growth {
  const rawCap = nextSliceCap(newLen, oldCap)
  const requestedBytes = rawCap * elemSize
  const allocBytes = roundUpSize(requestedBytes)
  return { rawCap, requestedBytes, allocBytes, newCap: Math.floor(allocBytes / elemSize) }
}

/** cap after `s = append(s, n values...)` given current len/cap. */
export function capAfterAppend(len: number, cap: number, n: number): number {
  const newLen = len + n
  if (newLen <= cap) return cap
  return growSlice(cap, newLen).newCap
}
