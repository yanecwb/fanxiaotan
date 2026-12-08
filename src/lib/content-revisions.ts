import type { Section } from '../pages/ops/lib/operations'

type ContentSection = Section | 'favorites' | 'profiles'

const revisions: Partial<Record<ContentSection, number>> = {}

export function sectionRevision(section: ContentSection) {
  return revisions[section] ?? 0
}

export function publicCatalogRevision() {
  return sectionRevision('shops') + sectionRevision('videos') + sectionRevision('bloggers')
}

export function markSectionsChanged(...sections: ContentSection[]) {
  for (const section of sections) revisions[section] = sectionRevision(section) + 1
}
