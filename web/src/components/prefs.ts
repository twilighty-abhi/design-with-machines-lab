/**
 * Reading preferences that belong to this browser, not to learning progress:
 * text size, focus mode and code wrapping. Kept apart from the progress store
 * so exporting or resetting progress never touches them.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { renamedKey } from '../lib/storageKeys'

export const TEXT_SIZES = ['s', 'm', 'l', 'xl'] as const
export type TextSize = (typeof TEXT_SIZES)[number]

interface Prefs {
  textSize: TextSize
  focus: boolean
  wrapCode: boolean
  setTextSize(t: TextSize): void
  stepTextSize(by: 1 | -1): void
  setFocus(v: boolean): void
  setWrapCode(v: boolean): void
}

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      textSize: 'm',
      focus: false,
      wrapCode: false,
      setTextSize: (textSize) => set({ textSize }),
      stepTextSize: (by) => set((s) => ({ textSize: TEXT_SIZES[Math.max(0, Math.min(TEXT_SIZES.length - 1, TEXT_SIZES.indexOf(s.textSize) + by))] })),
      setFocus: (focus) => set({ focus }),
      setWrapCode: (wrapCode) => set({ wrapCode }),
    }),
    { name: renamedKey('go-academy:ui-prefs', 'dwm-lab:ui-prefs'), version: 1 },
  ),
)
