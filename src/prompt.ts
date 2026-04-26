import type { Verb, VerbLibrary } from 'openverb'

// ──────────────────────────────────────────────────────────────
// Prompt Generator
//
// Turns a VerbLibrary into ready-to-use AI system prompt fragments.
// Uses core Verb types directly — no custom types.
// ──────────────────────────────────────────────────────────────

export interface PromptOptions {
  /** Only include these categories */
  categories?: string[]
  /** Only include these specific verb names */
  verbs?: string[]
  /** Include full param schema. Default: true */
  includeSchema?: boolean
  /** Include destructive/confirmation flags. Default: true */
  includeFlags?: boolean
  /** Include a JSON example. Default: true */
  includeExample?: boolean
  /** Custom instructions appended at the end */
  customInstructions?: string
  /** Output style. Default: 'markdown' */
  style?: 'markdown' | 'xml' | 'plain'
}

export interface ToolCallSchema {
  name: string
  description: string
  parameters: {
    type: 'object'
    properties: Record<string, { type: string; description: string; enum?: string[] }>
    required: string[]
  }
}

// ──────────────────────────────────────────────────────────────
// Core generator
// ──────────────────────────────────────────────────────────────

export function generateSystemPrompt(library: VerbLibrary, options: PromptOptions = {}): string {
  const {
    categories,
    verbs: verbFilter,
    includeSchema = true,
    includeFlags = true,
    includeExample = true,
    customInstructions,
    style = 'markdown'
  } = options

  // Select verbs
  let verbList: Verb[]
  if (verbFilter && verbFilter.length > 0) {
    verbList = verbFilter
      .map((name) => library.verbs.find((v) => v.name === name))
      .filter(Boolean) as Verb[]
  } else if (categories && categories.length > 0) {
    verbList = library.verbs.filter((v) => categories.includes(v.category))
  } else {
    verbList = library.verbs
  }

  // Group by category
  const grouped = new Map<string, Verb[]>()
  for (const verb of verbList) {
    if (!grouped.has(verb.category)) grouped.set(verb.category, [])
    grouped.get(verb.category)!.push(verb)
  }

  const sections: string[] = []

  // Header
  if (style === 'markdown') {
    sections.push(`## OpenVerb IDE Protocol

You are an AI coding assistant operating inside an OpenVerb-powered IDE.

When you need to create, modify, or interact with files and the development environment, respond with a JSON **action batch** — an array of actions. Never return raw file contents or freeform instructions when you need to take an action.

The executor validates each action against the verb library, applies policy checks, and returns a receipt.`)
  } else if (style === 'xml') {
    sections.push(`<openverb_protocol>
You are an AI coding assistant in an OpenVerb-powered IDE.
When taking actions, return a JSON array of action objects.
The executor validates, applies policy, and returns a receipt.
</openverb_protocol>`)
  } else {
    sections.push(`OPENVERB IDE PROTOCOL
Return a JSON array of { verb, params } objects when taking actions.`)
  }

  // Output format
  if (style === 'markdown') {
    sections.push(`### Output Format

Return a JSON array of actions:

\`\`\`json
[
  { "verb": "<verb_name>", "params": { ... } },
  { "verb": "<verb_name>", "params": { ... } }
]
\`\`\`

- Return **only** the JSON array when taking actions — no prose before or after
- Actions execute in order
- For text-only responses (answering questions, explaining code), reply normally without JSON`)
  } else if (style === 'xml') {
    sections.push(`<output_format>
Return a JSON array: [{ "verb": "name", "params": { ... } }]
Only return JSON when taking actions. Actions execute in order.
</output_format>`)
  } else {
    sections.push(`OUTPUT: [{ "verb": "name", "params": { ... } }]
Only return JSON when taking actions.`)
  }

  // Verb definitions
  const verbSections: string[] = []
  for (const [category, verbs] of grouped.entries()) {
    const lines: string[] = []

    if (style === 'markdown') {
      lines.push(`### ${formatCategoryName(category)}`)
    } else if (style === 'xml') {
      lines.push(`<category name="${category}">`)
    } else {
      lines.push(`[${category.toUpperCase()}]`)
    }

    for (const verb of verbs) {
      lines.push(...formatVerb(verb, { includeSchema, includeFlags, style }))
    }

    if (style === 'xml') lines.push(`</category>`)
    verbSections.push(lines.join('\n'))
  }

  const verbHeader = style === 'markdown' ? `### Available Verbs\n\n` : ''
  sections.push(verbHeader + verbSections.join('\n\n'))

  // Example
  if (includeExample) {
    const ex = buildExample(verbList, style)
    if (ex) sections.push(ex)
  }

  // Custom instructions
  if (customInstructions) {
    sections.push(style === 'markdown'
      ? `### Additional Instructions\n\n${customInstructions}`
      : customInstructions)
  }

  return sections.join('\n\n')
}

function formatVerb(
  verb: Verb,
  opts: { includeSchema: boolean; includeFlags: boolean; style: string }
): string[] {
  const lines: string[] = []
  const { includeSchema, includeFlags, style } = opts
  const flags: string[] = []
  if (includeFlags) {
    if (verb.destructive) flags.push('⚠ destructive')
    if (verb.requires_confirmation) flags.push('⚠ requires-confirmation')
  }
  const flagStr = flags.length ? ` [${flags.join(', ')}]` : ''

  if (style === 'markdown') {
    lines.push(`**\`${verb.name}\`**${flagStr} — ${verb.description}`)
    if (includeSchema) {
      const params = Object.entries(verb.params ?? {})
      if (params.length === 0) {
        lines.push(`  *(no params required)*`)
      } else {
        for (const [name, def] of params) {
          const req = def.required ? 'required' : 'optional'
          const enumNote = def.enum ? `, enum: [${def.enum.join(', ')}]` : ''
          lines.push(`  - \`${name}\` *(${def.type}, ${req}${enumNote})*: ${def.description}`)
        }
      }
    }
  } else if (style === 'xml') {
    lines.push(`  <verb name="${verb.name}"${flags.length ? ` flags="${flags.join(',')}"` : ''}>`)
    lines.push(`    <description>${verb.description}</description>`)
    if (includeSchema) {
      for (const [name, def] of Object.entries(verb.params ?? {})) {
        lines.push(`    <param name="${name}" type="${def.type}" required="${def.required}">${def.description}</param>`)
      }
    }
    lines.push(`  </verb>`)
  } else {
    lines.push(`${verb.name}${flagStr}: ${verb.description}`)
    if (includeSchema) {
      for (const [name, def] of Object.entries(verb.params ?? {})) {
        lines.push(`  ${name} (${def.type}${def.required ? ', required' : ''}): ${def.description}`)
      }
    }
  }
  return lines
}

function buildExample(verbs: Verb[], style: string): string | null {
  const hasCreate = verbs.some((v) => v.name === 'create_file')
  const hasUpdate = verbs.some((v) => v.name === 'update_file')
  const hasScaffold = verbs.some((v) => v.name === 'scaffold_from_template')

  const actions: Record<string, unknown>[] = []

  if (hasScaffold) {
    actions.push({ verb: 'scaffold_from_template', params: { templateId: 'nextjs-saas', projectName: 'MyApp' } })
  } else if (hasCreate) {
    actions.push({ verb: 'create_file', params: { path: 'src/components/Button.tsx', content: 'export function Button({ children }) {\n  return <button>{children}</button>\n}' } })
  }
  if (hasUpdate) {
    actions.push({ verb: 'update_file', params: { path: 'src/app/page.tsx', content: "import { Button } from '../components/Button'\nexport default function Page() {\n  return <Button>Click me</Button>\n}" } })
  }

  if (actions.length === 0) return null
  const json = JSON.stringify(actions, null, 2)

  if (style === 'markdown') {
    return `### Example Response\n\n\`\`\`json\n${json}\n\`\`\``
  } else if (style === 'xml') {
    return `<example>\n${json}\n</example>`
  }
  return `EXAMPLE:\n${json}`
}

function formatCategoryName(cat: string): string {
  return cat.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') + ' Verbs'
}

// ──────────────────────────────────────────────────────────────
// Preset generators
// ──────────────────────────────────────────────────────────────

export function fileOnlyPrompt(library: VerbLibrary, customInstructions?: string): string {
  return generateSystemPrompt(library, { categories: ['file'], includeExample: true, customInstructions })
}

export function fullIDEPrompt(library: VerbLibrary, customInstructions?: string): string {
  return generateSystemPrompt(library, { includeExample: true, customInstructions })
}

export function compactPrompt(library: VerbLibrary, categories?: string[]): string {
  return generateSystemPrompt(library, { categories, includeSchema: false, includeExample: false, style: 'plain' })
}

export function xmlPrompt(library: VerbLibrary, options?: Omit<PromptOptions, 'style'>): string {
  return generateSystemPrompt(library, { ...options, style: 'xml' })
}

export function scopedPrompt(library: VerbLibrary, verbNames: string[], customInstructions?: string): string {
  return generateSystemPrompt(library, { verbs: verbNames, includeExample: true, customInstructions })
}

// ──────────────────────────────────────────────────────────────
// Tool-call schema generator (OpenAI / Anthropic tool_use format)
// ──────────────────────────────────────────────────────────────

export function toToolCallSchemas(library: VerbLibrary, verbNames?: string[]): ToolCallSchema[] {
  const verbs = verbNames
    ? verbNames.map((n) => library.verbs.find((v) => v.name === n)).filter(Boolean) as Verb[]
    : library.verbs

  return verbs.map((verb) => {
    const properties: Record<string, { type: string; description: string; enum?: string[] }> = {}
    const required: string[] = []

    for (const [name, def] of Object.entries(verb.params ?? {})) {
      properties[name] = { type: def.type, description: def.description }
      if (def.enum) properties[name].enum = def.enum
      if (def.required) required.push(name)
    }

    return {
      name: verb.name,
      description: verb.description,
      parameters: { type: 'object', properties, required }
    }
  })
}

/** Parse an AI response (JSON array of actions) into Action[] */
export function parseAIResponse(raw: string): { success: boolean; actions?: Array<{ verb: string; params?: Record<string, unknown> }>; error?: string } {
  const cleaned = raw.replace(/^```(?:json)?\n?/m, '').replace(/\n?```$/m, '').trim()
  try {
    const parsed = JSON.parse(cleaned)
    const arr = Array.isArray(parsed) ? parsed : parsed.commands ?? parsed.actions ?? null
    if (!Array.isArray(arr)) return { success: false, error: 'Expected a JSON array of actions' }
    for (let i = 0; i < arr.length; i++) {
      if (typeof arr[i]?.verb !== 'string') return { success: false, error: `Action at index ${i} missing "verb" string` }
    }
    return { success: true, actions: arr }
  } catch {
    return { success: false, error: 'Response is not valid JSON' }
  }
}
