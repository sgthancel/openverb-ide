import { loadLibrary, buildRegistry } from 'openverb'
import type { VerbLibrary, VerbRegistry } from 'openverb'
import ideJson from '../openverb.ide.json' assert { type: 'json' }
import type { VerbLibrary as CoreVerbLibrary } from 'openverb'

// ──────────────────────────────────────────────────────────────
// IDE Verb Library
//
// The @openverb/ide verb library loaded through the core
// loadLibrary() function — fully spec-compliant.
// ──────────────────────────────────────────────────────────────

export const ideLibrary: VerbLibrary = loadLibrary(ideJson as unknown as CoreVerbLibrary)

export const ideRegistry: VerbRegistry = buildRegistry(ideLibrary)

/** Total number of IDE verbs */
export const VERB_COUNT = ideLibrary.verbs.length

/** All IDE verb names */
export const VERB_NAMES = ideLibrary.verbs.map((v) => v.name)

/** Get verbs by category */
export function getVerbsByCategory(category: string) {
  return ideLibrary.verbs.filter((v) => v.category === category)
}

/** Get all unique categories */
export function getCategories(): string[] {
  return [...new Set(ideLibrary.verbs.map((v) => v.category))]
}

/** Get all destructive verbs */
export function getDestructiveVerbs() {
  return ideLibrary.verbs.filter((v) => v.destructive)
}

/** Get all verbs that require confirmation */
export function getVerbsRequiringConfirmation() {
  return ideLibrary.verbs.filter((v) => v.requires_confirmation)
}

/** Look up a single verb definition */
export function getVerb(name: string) {
  return ideRegistry[name] ?? null
}

/** Check if a verb name exists in the IDE library */
export function isIDEVerb(name: string): boolean {
  return name in ideRegistry
}
