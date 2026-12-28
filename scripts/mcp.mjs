#!/usr/bin/env node
// uitune Zero-Dependency MCP Server (stdio JSON-RPC 2.0)
// Streams live selected DOM element, device viewport (Web / Electron / Tauri / Mobile),
// exact file:line, and scrubbed visual tweaks directly to Claude Code, Cursor, or Antigravity.

import { createHash } from 'node:crypto'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const pkgRoot = resolve(__dirname, '..')

const args = process.argv.slice(2).filter((a) => a !== '--mcp')
function readFlag(name, fallback) {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const flagValues = new Set(['--bridge', '--token'])
let dirArg = '.'
for (let i = 0; i < args.length; i++) {
  if (flagValues.has(args[i])) {
    i++
    continue
  }
  if (!args[i].startsWith('-')) {
    dirArg = args[i]
    break
  }
}

const projectRoot = await realpath(resolve(dirArg)).catch(() => resolve(dirArg))
const explicitBridge = readFlag('--bridge', process.env.UITUNE_BRIDGE_URL || '')
const explicitToken = readFlag('--token', process.env.UITUNE_BRIDGE_TOKEN || '')

function sessionFileFor(rootPath) {
  const hash = createHash('sha256').update(rootPath).digest('hex').slice(0, 16)
  return join(tmpdir(), `uitune-session-${hash}.json`)
}

async function resolveBridgeSession() {
  if (explicitBridge) {
    return { url: explicitBridge.replace(/\/+$/, ''), token: explicitToken }
  }
  try {
    const raw = await readFile(sessionFileFor(projectRoot), 'utf8')
    const data = JSON.parse(raw)
    if (data && typeof data.url === 'string' && typeof data.token === 'string') {
      const res = await fetch(`${data.url}/health`, {
        headers: { 'X-Uitune-Token': data.token },
        signal: AbortSignal.timeout(600)
      })
      if (res.ok) return { url: data.url, token: data.token }
    }
  } catch {}
  return null
}

async function readSnippet(relOrAbsPath, line = 0) {
  if (!relOrAbsPath) return null
  let clean = relOrAbsPath.replace(/\\/g, '/').split(/[?#]/)[0]
  try {
    if (/^https?:\/\//i.test(clean)) clean = new URL(clean).pathname
  } catch {}
  let target = resolve(projectRoot, clean.replace(/^\/+/, ''))
  if (clean.startsWith('/')) {
    const normRoot = projectRoot.replace(/\\/g, '/')
    if (clean.startsWith(normRoot + '/')) target = resolve(clean)
  }
  if (target !== projectRoot && !target.startsWith(projectRoot + sep)) return null
  try {
    const content = await readFile(target, 'utf8')
    const lines = content.split(/\r?\n/)
    const center = line > 0 ? line : 1
    const start = Math.max(0, center - 6)
    const end = Math.min(lines.length, center + 8)
    return {
      path: relative(projectRoot, target).split(sep).join('/'),
      snippet: lines
        .slice(start, end)
        .map((t, idx) => `${start + idx + 1}: ${t}`)
        .join('\n')
    }
  } catch {
    return null
  }
}

async function scanStackSummary() {
  let pkg = {}
  try {
    pkg = JSON.parse(await readFile(join(projectRoot, 'package.json'), 'utf8'))
  } catch {}
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  const stack = []
  if (deps['@tauri-apps/api'] || deps['@tauri-apps/cli']) stack.push('Tauri Desktop/Mobile')
  if (deps.electron) stack.push('Electron Desktop')
  if (deps['@capacitor/core']) stack.push('Capacitor Mobile')
  if (deps.next) stack.push(`Next.js (${deps.next})`)
  if (deps.nuxt) stack.push(`Nuxt (${deps.nuxt})`)
  if (deps.react) stack.push(`React (${deps.react})`)
  if (deps.vue) stack.push(`Vue (${deps.vue})`)
  if (deps.tailwindcss) stack.push(`Tailwind CSS (${deps.tailwindcss})`)
  if (deps.vite) stack.push(`Vite (${deps.vite})`)

  const files = []
  async function walk(dir, depth = 0) {
    if (depth > 3 || files.length >= 40) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      if (e.name.startsWith('.') || ['node_modules', 'dist', 'build', '.next'].includes(e.name))
        continue
      const full = join(dir, e.name)
      if (e.isDirectory()) await walk(full, depth + 1)
      else if (/\.(tsx|jsx|vue|svelte|css|html)$/i.test(e.name)) {
        const info = await stat(full).catch(() => null)
        if (info && info.size < 512 * 1024)
          files.push(relative(projectRoot, full).split(sep).join('/'))
      }
      if (files.length >= 40) break
    }
  }
  await walk(projectRoot)
  return {
    projectRoot,
    name: pkg.name || projectRoot.split(sep).pop(),
    stack: stack.length ? stack : ['Static HTML / CSS'],
    entryCandidates: files
  }
}

function formatSelectionPrompt(selection, snippetInfo) {
  const el = selection.element || {}
  const tweaks = Array.isArray(selection.tweaks) ? selection.tweaks : []
  const fileLabel = snippetInfo?.path || el.sourceFile || '(unmapped source file)'
  const lineLabel = el.sourceLine
    ? `:${el.sourceLine}${el.sourceCol ? ':' + el.sourceCol : ''}`
    : ''
  const vp = selection.viewport
  const vpLabel = vp && vp.width && vp.height ? ` (${vp.width}×${vp.height})` : ''
  const stateLabel = selection.syncState ? ` [${selection.syncState}]` : ''
  const lines = [
    '# uitune Live Multi-Device Selection & Minimal-Diff Context',
    '',
    `- **Target Source**: \`${fileLabel}${lineLabel}\`${stateLabel}`,
    ...(el.component ? [`- **Component**: \`${el.component}\``] : []),
    `- **Device / Viewport / Route**: \`${selection.deviceKind || 'web'}\`${vpLabel} · \`${selection.route || '/'}\``,
    `- **DOM Element**: \`<${el.tag || 'div'}>\`${el.id ? ` #${el.id}` : ''}${el.className ? ` class="${el.className}"` : ''}`,
    ...(el.text ? [`- **Visible Text**: ${JSON.stringify(el.text)}`] : [])
  ]

  if (selection.nextText !== undefined && selection.nextText !== el.text) {
    lines.push(
      '',
      '## Requested Text Update',
      `- ${JSON.stringify(el.text)} → ${JSON.stringify(selection.nextText)}`
    )
  }
  if (tweaks.length > 0) {
    lines.push('', '## Requested Visual Tweaks')
    for (const t of tweaks) {
      lines.push(`- **${t.prop}**: \`${t.before || 'current'}\` → \`${t.after}\``)
    }
  }
  if (snippetInfo?.snippet) {
    lines.push('', '## Source Context', '```', snippetInfo.snippet, '```')
  }
  lines.push(
    '',
    '## Minimal-Diff Guardrails',
    '- Apply the smallest possible diff (preserve formatting, comments, and existing component logic).',
    '- Prefer existing Tailwind utilities or CSS design tokens when present.'
  )
  return lines.join('\n')
}

const TOOLS = [
  {
    name: 'get_selected_element',
    description:
      'Get the currently selected UI element, device type (web, desktop-client, mobile), source file:line, and live visual tweaks from uitune.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'get_visual_handoff_prompt',
    description:
      'Generate a structured minimal-diff prompt with exact file:line, component name, source snippet, and scrubbed CSS/Tailwind tweaks.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'inspect_project_ui_stack',
    description:
      'Inspect the frontend/desktop/mobile framework, Tailwind/CSS stack, and UI source files of the workspace.',
    inputSchema: { type: 'object', properties: {} }
  }
]

const pkg = JSON.parse(await readFile(join(pkgRoot, 'package.json'), 'utf8'))

async function handleCallTool(name) {
  if (name === 'inspect_project_ui_stack') {
    return { content: [{ type: 'text', text: JSON.stringify(await scanStackSummary(), null, 2) }] }
  }
  const session = await resolveBridgeSession()
  if (!session) {
    const info = await scanStackSummary()
    return {
      content: [
        {
          type: 'text',
          text:
            `No active uitune session detected for ${projectRoot}.\n` +
            `Run \`npx uitune\` (or add \`uitune/vite\`) and Alt+Click / tap any element on Web, Electron/Tauri, or Mobile.\n\n` +
            `Detected stack: ${info.stack.join(', ')}`
        }
      ]
    }
  }
  const res = await fetch(`${session.url}/selection`, {
    headers: { 'X-Uitune-Token': session.token },
    signal: AbortSignal.timeout(1500)
  })
  const data = await res.json().catch(() => ({}))
  const selection = data?.selection
  if (!selection || !selection.element) {
    return {
      content: [
        {
          type: 'text',
          text: `Connected to uitune (${session.url}), but no element is currently selected. Alt+Click or tap an element first.`
        }
      ]
    }
  }
  const snippetInfo = await readSnippet(
    selection.element.sourceFile,
    Number(selection.element.sourceLine) || 0
  )
  if (name === 'get_selected_element') {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            { bridgeUrl: session.url, ...selection, sourceContext: snippetInfo },
            null,
            2
          )
        }
      ]
    }
  }
  if (name === 'get_visual_handoff_prompt') {
    return { content: [{ type: 'text', text: formatSelectionPrompt(selection, snippetInfo) }] }
  }
  return { isError: true, content: [{ type: 'text', text: `Unknown tool: ${name}` }] }
}

let useHeaderFraming = false
function sendMessage(msg) {
  const json = JSON.stringify(msg)
  if (useHeaderFraming) {
    process.stdout.write(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`)
  } else {
    process.stdout.write(json + '\n')
  }
}

async function handleRpc(msg) {
  if (!msg || typeof msg !== 'object') return
  const { id, method, params } = msg
  if (id === undefined || id === null) return
  try {
    if (method === 'initialize') {
      return sendMessage({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'uitune', version: pkg.version }
        }
      })
    }
    if (method === 'ping') return sendMessage({ jsonrpc: '2.0', id, result: {} })
    if (method === 'tools/list')
      return sendMessage({ jsonrpc: '2.0', id, result: { tools: TOOLS } })
    if (method === 'tools/call') {
      return sendMessage({ jsonrpc: '2.0', id, result: await handleCallTool(params?.name) })
    }
    return sendMessage({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` }
    })
  } catch (err) {
    return sendMessage({
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err instanceof Error ? err.message : String(err) }
    })
  }
}

let buffer = Buffer.alloc(0)
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)])
  while (buffer.length > 0) {
    const preview = buffer.subarray(0, Math.min(buffer.length, 64)).toString('utf8')
    if (/^Content-Length:/i.test(preview)) {
      useHeaderFraming = true
      const sepIdx = buffer.indexOf('\r\n\r\n')
      if (sepIdx < 0) return
      const m = buffer
        .subarray(0, sepIdx)
        .toString('utf8')
        .match(/Content-Length:\s*(\d+)/i)
      if (!m) {
        buffer = buffer.subarray(sepIdx + 4)
        continue
      }
      const len = Number(m[1])
      if (buffer.length < sepIdx + 4 + len) return
      const rawJson = buffer.subarray(sepIdx + 4, sepIdx + 4 + len).toString('utf8')
      buffer = buffer.subarray(sepIdx + 4 + len)
      try {
        void handleRpc(JSON.parse(rawJson))
      } catch {}
    } else {
      const nlIdx = buffer.indexOf(0x0a)
      if (nlIdx < 0) return
      const line = buffer.subarray(0, nlIdx).toString('utf8').trim()
      buffer = buffer.subarray(nlIdx + 1)
      if (!line) continue
      try {
        void handleRpc(JSON.parse(line))
      } catch {}
    }
  }
})
