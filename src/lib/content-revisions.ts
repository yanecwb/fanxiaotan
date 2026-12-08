import type { Section } from './operations'

type ContentSection = Section | 'favorites'

const revisions: Partial<Record<ContentSection, number>> = {}

export function sectionRevision(section: ContentSection) {
  return revisions[section] ?? 0
}

export function markSectionsChanged(...sections: ContentSection[]) {
  for (const section of sections) revisions[section] = sectionRevision(section) + 1
}
