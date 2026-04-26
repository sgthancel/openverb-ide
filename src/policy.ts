import type { Action, Verb } from 'openverb'

// ──────────────────────────────────────────────────────────────
// Policy Layer
//
// Uses core Action and Verb types directly.
// ──────────────────────────────────────────────────────────────

export type PolicyDecision = 'allow' | 'deny' | 'require_confirmation'

export interface PolicyResult {
  decision: PolicyDecision
  reason?: string
}

export interface PolicyRule {
  verb: string | '*'
  decision: PolicyDecision
  reason?: string
  condition?: (action: Action, verbDef?: Verb) => boolean
}

export interface PolicyConfig {
  rules: PolicyRule[]
  defaultDecision?: PolicyDecision
}

export function evaluatePolicy(
  action: Action,
  verbDef: Verb | undefined,
  config: PolicyConfig
): PolicyResult {
  const { rules, defaultDecision = 'allow' } = config

  for (const rule of rules) {
    const verbMatches = rule.verb === '*' || rule.verb === action.verb
    if (!verbMatches) continue
    if (rule.condition && !rule.condition(action, verbDef)) continue
    return { decision: rule.decision, reason: rule.reason }
  }

  return { decision: defaultDecision }
}

// ──────────────────────────────────────────────────────────────
// Built-in policy presets
// ──────────────────────────────────────────────────────────────

/**
 * AI-safe policy: allows file/edit operations, requires confirmation
 * for terminal commands, deployments, and database resets.
 */
export function aiSafePolicy(): PolicyConfig {
  return {
    defaultDecision: 'allow',
    rules: [
      { verb: 'run_command', decision: 'require_confirmation', reason: 'AI-initiated shell commands require user confirmation' },
      { verb: 'deploy_project', decision: 'require_confirmation', reason: 'AI-initiated deployments require user confirmation' },
      { verb: 'reset_database', decision: 'deny', reason: 'AI cannot reset the database' },
      { verb: 'delete_folder', decision: 'require_confirmation', reason: 'AI-initiated folder deletion requires confirmation' },
      { verb: 'rollback_deployment', decision: 'require_confirmation', reason: 'AI-initiated rollbacks require confirmation' },
      { verb: 'rollback_migration', decision: 'require_confirmation', reason: 'AI-initiated DB rollbacks require confirmation' },
      { verb: 'publish_template', decision: 'require_confirmation', reason: 'Publishing requires confirmation' }
    ]
  }
}

/**
 * Conservative policy: requires confirmation for all verbs marked
 * requires_confirmation or destructive in the library JSON.
 */
export function conservativePolicy(destructiveVerbs: string[], confirmationVerbs: string[]): PolicyConfig {
  const rules: PolicyRule[] = [
    ...destructiveVerbs.map((verb): PolicyRule => ({
      verb,
      decision: 'require_confirmation',
      reason: 'Destructive action requires confirmation'
    })),
    ...confirmationVerbs
      .filter((v) => !destructiveVerbs.includes(v))
      .map((verb): PolicyRule => ({
        verb,
        decision: 'require_confirmation',
        reason: 'Action requires confirmation'
      }))
  ]
  return { rules, defaultDecision: 'allow' }
}

/**
 * Read-only policy: denies all writes, allows only reads/inspects.
 */
export function readOnlyPolicy(readOnlyVerbs: Set<string>): PolicyConfig {
  return {
    rules: [
      {
        verb: '*',
        decision: 'deny',
        reason: 'Read-only mode: only read and inspect verbs are permitted',
        condition: (action) => !readOnlyVerbs.has(action.verb)
      }
    ],
    defaultDecision: 'allow'
  }
}

/**
 * Permissive policy: allows everything.
 */
export function permissivePolicy(): PolicyConfig {
  return { rules: [], defaultDecision: 'allow' }
}

// ──────────────────────────────────────────────────────────────
// Fluent builder
// ──────────────────────────────────────────────────────────────

export class PolicyBuilder {
  private rules: PolicyRule[] = []
  private _default: PolicyDecision = 'allow'

  allow(verb: string, reason?: string): this {
    this.rules.push({ verb, decision: 'allow', reason })
    return this
  }

  deny(verb: string, reason?: string): this {
    this.rules.push({ verb, decision: 'deny', reason })
    return this
  }

  requireConfirmation(verb: string, reason?: string): this {
    this.rules.push({ verb, decision: 'require_confirmation', reason })
    return this
  }

  denyAll(): this {
    this._default = 'deny'
    return this
  }

  build(): PolicyConfig {
    return { rules: this.rules, defaultDecision: this._default }
  }
}

export function createPolicy(): PolicyBuilder {
  return new PolicyBuilder()
}
