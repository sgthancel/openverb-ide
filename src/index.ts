/**
 * @openverb/ide
 *
 * The OpenVerb verb library for AI-native IDEs.
 * 100 verbs across 18 categories — built on the openverb core protocol.
 *
 * @example
 * import { ideLibrary, createIDEExecutor, aiSafePolicy } from '@openverb/ide'
 *
 * const executor = createIDEExecutor(ideLibrary, {
 *   create_file: async (params) => {
 *     await fs.writeFile(params.path, params.content ?? '')
 *     return { verb: 'create_file', status: 'success', data: { path: params.path } }
 *   }
 * }, {
 *   policy: aiSafePolicy()
 * })
 *
 * const result = await executor.executeBatch([
 *   { verb: 'create_file', params: { path: 'src/app.ts', content: 'export {}' } }
 * ])
 */

// Re-export core types so consumers get everything from one place
export type {
  Verb,
  VerbLibrary,
  VerbRegistry,
  Action,
  ActionResult,
  VerbHandler,
  ParamDefinition,
  ReturnDefinition
} from 'openverb'

// Library
export {
  ideLibrary,
  ideRegistry,
  VERB_COUNT,
  VERB_NAMES,
  getVerbsByCategory,
  getCategories,
  getDestructiveVerbs,
  getVerbsRequiringConfirmation,
  getVerb,
  isIDEVerb
} from './library.js'

// Executor
export {
  IDEExecutor,
  createIDEExecutor,
  formatBatchResult
} from './executor.js'
export type { IDEActionResult, BatchResult, IDEExecutorOptions } from './executor.js'

// Policy
export {
  evaluatePolicy,
  aiSafePolicy,
  conservativePolicy,
  readOnlyPolicy,
  permissivePolicy,
  createPolicy,
  PolicyBuilder
} from './policy.js'
export type { PolicyConfig, PolicyRule, PolicyResult, PolicyDecision } from './policy.js'

// Prompt
export {
  generateSystemPrompt,
  fileOnlyPrompt,
  fullIDEPrompt,
  compactPrompt,
  xmlPrompt,
  scopedPrompt,
  toToolCallSchemas,
  parseAIResponse
} from './prompt.js'
export type { PromptOptions, ToolCallSchema } from './prompt.js'

export const VERSION = '0.1.0'
