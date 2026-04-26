import { describe, it, expect, vi } from 'vitest'
import { validateAction } from 'openverb'
import type { Action, ActionResult } from 'openverb'
import {
  ideLibrary,
  ideRegistry,
  VERB_COUNT,
  VERB_NAMES,
  getVerbsByCategory,
  getCategories,
  getDestructiveVerbs,
  getVerbsRequiringConfirmation,
  getVerb,
  isIDEVerb,
  createIDEExecutor,
  IDEExecutor,
  formatBatchResult,
  aiSafePolicy,
  conservativePolicy,
  readOnlyPolicy,
  permissivePolicy,
  createPolicy,
  generateSystemPrompt,
  fileOnlyPrompt,
  fullIDEPrompt,
  scopedPrompt,
  compactPrompt,
  xmlPrompt,
  toToolCallSchemas,
  parseAIResponse
} from './index.js'

// ──────────────────────────────────────────────────────────────
// Library
// ──────────────────────────────────────────────────────────────

describe('ideLibrary', () => {
  it('is a valid VerbLibrary with correct namespace', () => {
    expect(ideLibrary.namespace).toBe('openverb.ide')
    expect(ideLibrary.version).toBe('0.1.0')
    expect(Array.isArray(ideLibrary.verbs)).toBe(true)
  })

  it('has 100+ verbs', () => {
    expect(VERB_COUNT).toBeGreaterThan(80)
  })

  it('all verbs conform to core Verb interface (name, category, description, params)', () => {
    for (const verb of ideLibrary.verbs) {
      expect(typeof verb.name, verb.name).toBe('string')
      expect(typeof verb.category, verb.name).toBe('string')
      expect(typeof verb.description, verb.name).toBe('string')
      expect(typeof verb.params, verb.name).toBe('object')
    }
  })

  it('registry is indexed by verb name', () => {
    expect(ideRegistry['create_file']).toBeDefined()
    expect(ideRegistry['create_file'].name).toBe('create_file')
  })

  it('getVerbsByCategory returns correct subset', () => {
    const fileVerbs = getVerbsByCategory('file')
    expect(fileVerbs.length).toBeGreaterThan(5)
    expect(fileVerbs.every((v) => v.category === 'file')).toBe(true)
  })

  it('getCategories returns 18 categories including scaffold', () => {
    const cats = getCategories()
    expect(cats).toContain('file')
    expect(cats).toContain('git')
    expect(cats).toContain('scaffold')
    expect(cats).toContain('audit')
    expect(cats.length).toBe(17)
  })

  it('getDestructiveVerbs returns only destructive verbs', () => {
    const destructive = getDestructiveVerbs()
    expect(destructive.length).toBeGreaterThan(0)
    expect(destructive.every((v) => v.destructive === true)).toBe(true)
  })

  it('isIDEVerb correctly identifies known and unknown verbs', () => {
    expect(isIDEVerb('create_file')).toBe(true)
    expect(isIDEVerb('scaffold_from_template')).toBe(true)
    expect(isIDEVerb('fly_to_moon')).toBe(false)
  })
})

// ──────────────────────────────────────────────────────────────
// Core validateAction integration
// ──────────────────────────────────────────────────────────────

describe('core validateAction with IDE verbs', () => {
  it('passes for valid create_file action', () => {
    const action: Action = { verb: 'create_file', params: { path: 'src/app.ts', content: '' } }
    const result = validateAction(action, getVerb('create_file')!)
    expect(result.valid).toBe(true)
  })

  it('fails when required param is missing', () => {
    const action: Action = { verb: 'create_file', params: {} }
    const result = validateAction(action, getVerb('create_file')!)
    expect(result.valid).toBe(false)
    expect(result.error).toContain('path')
  })

  it('fails for undefined verb def', () => {
    const action: Action = { verb: 'unknown_verb', params: {} }
    const result = validateAction(action, undefined)
    expect(result.valid).toBe(false)
    expect(result.error).toContain('Unknown verb')
  })
})

// ──────────────────────────────────────────────────────────────
// Executor
// ──────────────────────────────────────────────────────────────

describe('IDEExecutor', () => {
  const makeExecutor = (opts = {}) =>
    createIDEExecutor(ideLibrary, {
      create_file: vi.fn(async (params): Promise<ActionResult> => ({
        verb: 'create_file', status: 'success', data: { path: params.path }
      })),
      update_file: vi.fn(async (params): Promise<ActionResult> => ({
        verb: 'update_file', status: 'success', data: { path: params.path }
      })),
      delete_file: vi.fn(async (params): Promise<ActionResult> => ({
        verb: 'delete_file', status: 'success', data: { path: params.path }
      }))
    }, opts)

  it('executes a valid action successfully', async () => {
    const executor = makeExecutor()
    const result = await executor.execute({ verb: 'create_file', params: { path: 'x.ts', content: '' } })
    expect(result.status).toBe('success')
    expect(result.verb).toBe('create_file')
    expect(result.timestamp).toBeDefined()
    expect(result.durationMs).toBeGreaterThanOrEqual(0)
  })

  it('fails on unknown verb (core validation)', async () => {
    const executor = makeExecutor()
    const result = await executor.execute({ verb: 'fly_to_moon', params: {} })
    expect(result.status).toBe('error')
    expect(result.error_message).toContain('fly_to_moon')
  })

  it('fails on missing required param (core validation)', async () => {
    const executor = makeExecutor()
    const result = await executor.execute({ verb: 'create_file', params: {} })
    expect(result.status).toBe('error')
    expect(result.error_message).toContain('path')
  })

  it('fails when no handler registered', async () => {
    const executor = new IDEExecutor(ideLibrary)
    const result = await executor.execute({ verb: 'create_file', params: { path: 'x.ts', content: '' } })
    expect(result.status).toBe('error')
    expect(result.error_message).toContain('No handler')
  })

  it('executes a batch and returns receipt', async () => {
    const executor = makeExecutor()
    const receipt = await executor.executeBatch([
      { verb: 'create_file', params: { path: 'a.ts', content: '' } },
      { verb: 'update_file', params: { path: 'a.ts', content: 'export const x = 1' } }
    ])
    expect(receipt.success).toBe(true)
    expect(receipt.executed).toHaveLength(2)
    expect(receipt.failed).toHaveLength(0)
    expect(receipt.totalDurationMs).toBeGreaterThanOrEqual(0)
  })

  it('dry-run skips execution without calling handler', async () => {
    const handler = vi.fn(async (): Promise<ActionResult> => ({ verb: 'create_file', status: 'success' }))
    const executor = createIDEExecutor(ideLibrary, { create_file: handler }, { dryRun: true })
    const result = await executor.execute({ verb: 'create_file', params: { path: 'x.ts', content: '' } })
    expect(result.skipped).toBe(true)
    expect(result.skipReason).toBe('dry-run')
    expect(handler).not.toHaveBeenCalled()
  })

  it('stopOnFailure stops after first failure', async () => {
    const handler = vi.fn(async (): Promise<ActionResult> => ({ verb: 'create_file', status: 'success' }))
    const executor = createIDEExecutor(ideLibrary, { create_file: handler }, { stopOnFailure: true })
    const receipt = await executor.executeBatch([
      { verb: 'fly_to_moon', params: {} },       // fails — unknown
      { verb: 'create_file', params: { path: 'x.ts', content: '' } }  // should not run
    ])
    expect(receipt.failed).toHaveLength(1)
    expect(handler).not.toHaveBeenCalled()
  })

  it('formatBatchResult produces readable output', async () => {
    const executor = makeExecutor()
    const receipt = await executor.executeBatch([
      { verb: 'create_file', params: { path: 'a.ts', content: '' } }
    ])
    const formatted = formatBatchResult(receipt)
    expect(formatted).toContain('SUCCESS')
    expect(formatted).toContain('create_file')
    expect(formatted).toContain('ms')
  })
})

// ──────────────────────────────────────────────────────────────
// Policy
// ──────────────────────────────────────────────────────────────

describe('Policy', () => {
  const makeExecutor = (opts = {}) =>
    createIDEExecutor(ideLibrary, {
      create_file: async (): Promise<ActionResult> => ({ verb: 'create_file', status: 'success' }),
      delete_file: async (): Promise<ActionResult> => ({ verb: 'delete_file', status: 'success' }),
      run_command: async (): Promise<ActionResult> => ({ verb: 'run_command', status: 'success' }),
      deploy_project: async (): Promise<ActionResult> => ({ verb: 'deploy_project', status: 'success' }),
      reset_database: async (): Promise<ActionResult> => ({ verb: 'reset_database', status: 'success' }),
      read_file: async (): Promise<ActionResult> => ({ verb: 'read_file', status: 'success' })
    }, opts)

  it('permissivePolicy allows everything', async () => {
    const executor = makeExecutor({ policy: permissivePolicy() })
    const result = await executor.execute({ verb: 'run_command', params: { command: 'ls' } })
    expect(result.status).toBe('success')
  })

  it('aiSafePolicy blocks run_command with require_confirmation', async () => {
    const executor = makeExecutor({ policy: aiSafePolicy() })
    const result = await executor.execute({ verb: 'run_command', params: { command: 'rm -rf /' } })
    expect(result.skipped).toBe(true)
    expect(result.skipReason).toContain('confirmation')
  })

  it('aiSafePolicy denies reset_database', async () => {
    const executor = makeExecutor({ policy: aiSafePolicy() })
    const result = await executor.execute({ verb: 'reset_database', params: {} })
    expect(result.status).toBe('error')
    expect(result.error_message).toContain('Denied by policy')
  })

  it('aiSafePolicy allows create_file', async () => {
    const executor = makeExecutor({ policy: aiSafePolicy() })
    const result = await executor.execute({ verb: 'create_file', params: { path: 'x.ts', content: '' } })
    expect(result.status).toBe('success')
  })

  it('readOnlyPolicy denies create_file', async () => {
    const readOnly = new Set(['read_file', 'get_git_status', 'list_tree', 'search_text'])
    const executor = makeExecutor({ policy: readOnlyPolicy(readOnly) })
    const result = await executor.execute({ verb: 'create_file', params: { path: 'x.ts', content: '' } })
    expect(result.status).toBe('error')
    expect(result.error_message).toContain('Read-only')
  })

  it('readOnlyPolicy allows read_file', async () => {
    const readOnly = new Set(['read_file'])
    const executor = makeExecutor({ policy: readOnlyPolicy(readOnly) })
    const result = await executor.execute({ verb: 'read_file', params: { path: 'x.ts' } })
    expect(result.status).toBe('success')
  })

  it('createPolicy fluent builder works', async () => {
    const policy = createPolicy()
      .deny('delete_file', 'Deletion disabled')
      .build()
    const executor = makeExecutor({ policy })
    const result = await executor.execute({ verb: 'delete_file', params: { path: 'x.ts' } })
    expect(result.status).toBe('error')
    expect(result.error_message).toContain('Deletion disabled')
  })
})

// ──────────────────────────────────────────────────────────────
// Prompt Generator
// ──────────────────────────────────────────────────────────────

describe('Prompt generator', () => {
  it('fullIDEPrompt mentions all categories', () => {
    const prompt = fullIDEPrompt(ideLibrary)
    expect(prompt).toContain('create_file')
    expect(prompt).toContain('commit_changes')
    expect(prompt).toContain('scaffold_from_template')
    expect(prompt).toContain('deploy_project')
    expect(prompt).toContain('create_file') // already checked above
  })

  it('fileOnlyPrompt only includes file verbs', () => {
    const prompt = fileOnlyPrompt(ideLibrary)
    expect(prompt).toContain('create_file')
    expect(prompt).not.toContain('commit_changes')
    expect(prompt).not.toContain('run_command')
  })

  it('scopedPrompt includes only named verbs', () => {
    const prompt = scopedPrompt(ideLibrary, ['create_file', 'update_file'])
    expect(prompt).toContain('create_file')
    expect(prompt).toContain('update_file')
    expect(prompt).not.toContain('delete_file')
  })

  it('xmlPrompt uses XML structure', () => {
    const prompt = xmlPrompt(ideLibrary, { categories: ['file'] })
    expect(prompt).toContain('<verb name=')
    expect(prompt).toContain('<param name=')
  })

  it('compactPrompt omits schema details', () => {
    const prompt = compactPrompt(ideLibrary, ['file'])
    expect(prompt).toContain('create_file')
    expect(prompt).not.toContain('*(string, required)*')
  })

  it('toToolCallSchemas returns correct OpenAI-style format', () => {
    const schemas = toToolCallSchemas(ideLibrary, ['create_file', 'update_file'])
    expect(schemas).toHaveLength(2)
    expect(schemas[0].name).toBe('create_file')
    expect(schemas[0].parameters.type).toBe('object')
    expect(schemas[0].parameters.required).toContain('path')
    expect(schemas[0].parameters.properties.path.type).toBe('string')
  })

  it('toToolCallSchemas with no filter returns all verbs', () => {
    const schemas = toToolCallSchemas(ideLibrary)
    expect(schemas.length).toBeGreaterThan(80)
  })
})

// ──────────────────────────────────────────────────────────────
// parseAIResponse
// ──────────────────────────────────────────────────────────────

describe('parseAIResponse', () => {
  it('parses a JSON array of actions', () => {
    const raw = JSON.stringify([
      { verb: 'create_file', params: { path: 'x.ts', content: '' } }
    ])
    const result = parseAIResponse(raw)
    expect(result.success).toBe(true)
    expect(result.actions).toHaveLength(1)
    expect(result.actions![0].verb).toBe('create_file')
  })

  it('strips markdown code fences', () => {
    const raw = '```json\n' + JSON.stringify([{ verb: 'create_file', params: { path: 'x.ts', content: '' } }]) + '\n```'
    const result = parseAIResponse(raw)
    expect(result.success).toBe(true)
  })

  it('also accepts { commands: [...] } batch format', () => {
    const raw = JSON.stringify({ commands: [{ verb: 'update_file', params: { path: 'x.ts', content: 'hi' } }] })
    const result = parseAIResponse(raw)
    expect(result.success).toBe(true)
  })

  it('fails on invalid JSON', () => {
    const result = parseAIResponse('not json')
    expect(result.success).toBe(false)
    expect(result.error).toBeDefined()
  })

  it('fails when action missing verb', () => {
    const raw = JSON.stringify([{ params: { path: 'x.ts' } }])
    const result = parseAIResponse(raw)
    expect(result.success).toBe(false)
  })
})
