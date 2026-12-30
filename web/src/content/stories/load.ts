/** Loads one story body on demand (one chunk per story). */
import type { Story } from '../../types/story.ts'

const modules = import.meta.glob<{ story: Story }>(['./*.ts', '!./catalog.ts', '!./load.ts'])

export function loadStory(id: string): Promise<Story | undefined> {
  const m = modules[`./${id}.ts`]
  return m ? m().then((x) => x.story) : Promise.resolve(undefined)
}

/** Ids of stories whose file exists (catalog entries without a file are not shown). */
export const availableStories: ReadonlySet<string> = new Set(Object.keys(modules).map((k) => k.slice(2, -3)))
