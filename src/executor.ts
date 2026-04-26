import { createExecutor, validateAction } from 'openverb'
import type { VerbLibrary, Action, ActionResult, VerbHandler } from 'openverb'
import { evaluatePolicy } from './policy.js'
import type { PolicyConfig } from './policy.js'

// ──────────────────────────────────────────────────────────────
// Extended types — built on core ActionResult
// ──────────────────────────────────────────────────────────────

export interface IDEActionResult extends ActionResult {
  durationMs?: number
  timestamp: string
  skipped?: boolean
  skipReason?: string
}

export interface BatchResult {
  success: boolean
  executed: IDEActionResult[]
  failed: IDEActionResult[]
  skipped: IDEActionResult[]
  summary: string
  totalDurationMs: number
  timestamp: string
}

export interface IDEExecutorOptions {
  policy?: PolicyConfig
  dryRun?: boolean
  stopOnFailure?: boolean
  onBefore?: (action: Action) => void | Promise<void>
  onAfter?: (action: Action, result: IDEActionResult) => void | Promise<void>
}

// ──────────────────────────────────────────────────────────────
// IDE Executor
//
// Wraps the core createExecutor() with:
//   - Policy evaluation (allow / deny / require_confirmation)
//   - Dry-run mode
//   - Batch execution with receipts
//   - Before/after hooks for audit logging
// ──────────────────────────────────────────────────────────────

export class IDEExecutor {
  private core: ReturnType<typeof createExecutor>
  private options: IDEExecutorOptions

  constructor(library: VerbLibrary, options: IDEExecutorOptions = {}) {
    this.core = createExecutor(library)
    this.options = options
  }

  /** Register a handler — delegates to core, preserving verb validation */
  register(verbName: string, handler: VerbHandler): this {
    this.core.register(verbName, handler)
    return this
  }

  registerMany(handlers: Record<string, VerbHandler>): this {
    for (const [verb, handler] of Object.entries(handlers)) {
      this.core.register(verb, handler)
    }
    return this
  }

  /** Execute a single action with policy + receipt */
  async execute(action: Action): Promise<IDEActionResult> {
    const timestamp = new Date().toISOString()
    const start = Date.now()

    // 1. Policy check
    if (this.options.policy) {
      const verbDef = this.core.getVerb(action.verb)
      const policyResult = evaluatePolicy(action, verbDef, this.options.policy)

      if (policyResult.decision === 'deny') {
        return {
          verb: action.verb,
          status: 'error',
          error_message: `Denied by policy: ${policyResult.reason ?? 'No reason given'}`,
          timestamp,
          durationMs: Date.now() - start
        }
      }

      if (policyResult.decision === 'require_confirmation') {
        return {
          verb: action.verb,
          status: 'error',
          skipped: true,
          skipReason: policyResult.reason ?? 'Requires user confirmation',
          error_message: `Requires confirmation: ${policyResult.reason ?? 'User confirmation needed'}`,
          timestamp,
          durationMs: Date.now() - start
        }
      }
    }

    // 2. Dry run
    if (this.options.dryRun) {
      return {
        verb: action.verb,
        status: 'success',
        skipped: true,
        skipReason: 'dry-run',
        data: { dryRun: true, params: action.params },
        timestamp,
        durationMs: Date.now() - start
      }
    }

    // 3. Before hook
    if (this.options.onBefore) await this.options.onBefore(action)

    // 4. Delegate to core executor (handles validation + handler lookup)
    const coreResult = await this.core.execute(action)
    const result: IDEActionResult = {
      ...coreResult,
      timestamp,
      durationMs: Date.now() - start
    }

    // 5. After hook
    if (this.options.onAfter) await this.options.onAfter(action, result)

    return result
  }

  /** Execute a batch of actions, returning a structured receipt */
  async executeBatch(actions: Action[]): Promise<BatchResult> {
    const batchStart = Date.now()
    const executed: IDEActionResult[] = []
    const failed: IDEActionResult[] = []
    const skipped: IDEActionResult[] = []

    for (const action of actions) {
      const result = await this.execute(action)

      if (result.skipped) {
        skipped.push(result)
      } else if (result.status === 'success') {
        executed.push(result)
      } else {
        failed.push(result)
        if (this.options.stopOnFailure) break
      }
    }

    const parts: string[] = []
    if (executed.length) parts.push(`${executed.length} succeeded`)
    if (failed.length) parts.push(`${failed.length} failed`)
    if (skipped.length) parts.push(`${skipped.length} skipped`)

    return {
      success: failed.length === 0,
      executed,
      failed,
      skipped,
      summary: parts.join(', ') || 'No actions executed',
      totalDurationMs: Date.now() - batchStart,
      timestamp: new Date().toISOString()
    }
  }

  /** Pass-through to core registry utilities */
  getVerb(name: string) { return this.core.getVerb(name) }
  getVerbs() { return this.core.getVerbs() }
  getRegistry() { return this.core.getRegistry() }
}

// ──────────────────────────────────────────────────────────────
// Functional API
// ──────────────────────────────────────────────────────────────

export function createIDEExecutor(
  library: VerbLibrary,
  handlers: Record<string, VerbHandler>,
  options: IDEExecutorOptions = {}
): IDEExecutor {
  const executor = new IDEExecutor(library, options)
  executor.registerMany(handlers)
  return executor
}

/** Format a BatchResult as a human-readable string */
export function formatBatchResult(result: BatchResult): string {
  const lines = [
    `@openverb/ide Receipt — ${result.timestamp}`,
    `Status: ${result.success ? '✓ SUCCESS' : '✗ FAILED'}`,
    `Summary: ${result.summary}`,
    ''
  ]
  if (result.executed.length) {
    lines.push('Executed:')
    for (const r of result.executed) {
      lines.push(`  ✓ ${r.verb}${r.durationMs != null ? ` (${r.durationMs}ms)` : ''}`)
    }
  }
  if (result.failed.length) {
    lines.push('Failed:')
    for (const r of result.failed) {
      lines.push(`  ✗ ${r.verb}: ${r.error_message}`)
    }
  }
  if (result.skipped.length) {
    lines.push('Skipped:')
    for (const r of result.skipped) {
      lines.push(`  ⊘ ${r.verb}: ${r.skipReason ?? r.error_message}`)
    }
  }
  lines.push(`\nTotal: ${result.totalDurationMs}ms`)
  return lines.join('\n')
}
