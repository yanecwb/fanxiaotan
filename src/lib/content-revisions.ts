import type { Section } from './operations'

const revisions: Partial<Record<Section, number>> = {}

export function sectionRevision(section: Section) {
  return revisions[section] ?? 0
}

export function markSectionsChanged(...sections: Section[]) {
  for (const section of sections) revisions[section] = sectionRevision(section) + 1
}
