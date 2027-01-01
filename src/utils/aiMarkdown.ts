/**
 * Safe, zero-dependency Markdown renderer for AI Assistant chat messages & streaming output.
 *
 * - Escapes all raw HTML first (XSS-safe).
 * - Converts **bold**, *italic*, `inline code`, fenced code blocks, headings, and lists into clean typography.
 * - Eliminates raw stray `*` / `**` Markdown markers (even mid-stream before closing delimiters arrive).
 */

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function formatInlineMarkdown(rawLine: string): string {
  // 1. Protect inline code spans first so move notations & code stay untouched
  const codeSpans: string[] = []
  let text = rawLine.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = codeSpans.push(`<code class="ai-md-code">${escapeHtml(code)}</code>`) - 1
    return `\uE000CODE${idx}\uE001`
  })

  // Escape remaining plain text
  text = escapeHtml(text)

  // 2. Bold + italic ***...***
  text = text.replace(/\*\*\*([^*\n]+?)\*\*\*/g, '<strong class="ai-md-strong"><em>$1</em></strong>')

  // 3. Bold **...** and __...__ (works cleanly with CJK punctuation adjacent to **)
  text = text.replace(/\*\*([^*\n]+?)\*\*/g, '<strong class="ai-md-strong">$1</strong>')
  text = text.replace(/__([^_\n]+?)__/g, '<strong class="ai-md-strong">$1</strong>')

  // 4. Italic *...* (avoid breaking digit multiplication like 3*3)
  text = text.replace(/(^|[^\d*])\*([^*\n]+?)\*(?!\d)/g, '$1<em>$2</em>')

  // 5. Strip any leftover unclosed/stray Markdown asterisks (e.g. mid-stream "**不能" or stray "*")
  //    while preserving multiplication between digits (e.g. 3*3)
  text = text.replace(/(?<!\d)\*{1,3}(?!\d)/g, '')

  // 6. Restore inline code placeholders
  text = text.replace(/\uE000CODE(\d+)\uE001/g, (_m, idxStr: string) => codeSpans[Number(idxStr)] ?? '')

  return text
}

export function renderAiMarkdownToHtml(raw: string): string {
  const normalized = String(raw || '').replace(/\r\n?/g, '\n').trim()
  if (!normalized) return ''

  // Extract fenced code blocks into placeholders before line parsing
  const codeBlocks: string[] = []
  const withBlockPlaceholders = normalized.replace(/```([\w-]*)\n?([\s\S]*?)```/g, (_m, _lang: string, body: string) => {
    const cleanBody = body.replace(/\n$/, '')
    const idx =
      codeBlocks.push(`<pre class="ai-md-pre"><code>${escapeHtml(cleanBody)}</code></pre>`) - 1
    return `\n\uE000BLOCK${idx}\uE001\n`
  })

  const lines = withBlockPlaceholders.split('\n')
  const out: string[] = []
  let listType: 'ul' | 'ol' | null = null

  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`)
      listType = null
    }
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) {
      closeList()
      continue
    }

    const blockMatch = trimmed.match(/^\uE000BLOCK(\d+)\uE001$/)
    if (blockMatch) {
      closeList()
      out.push(codeBlocks[Number(blockMatch[1])] ?? '')
      continue
    }

    // Horizontal rule
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      closeList()
      out.push('<hr class="ai-md-hr" />')
      continue
    }

    // Heading (# .. ######)
    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/)
    if (headingMatch) {
      closeList()
      out.push(`<div class="ai-md-heading">${formatInlineMarkdown(headingMatch[1])}</div>`)
      continue
    }

    // Unordered list item (-, *, +, •)
    const ulMatch = trimmed.match(/^[-*+•]\s+(.+)$/)
    if (ulMatch) {
      if (listType !== 'ul') {
        closeList()
        out.push('<ul class="ai-md-ul">')
        listType = 'ul'
      }
      out.push(`<li>${formatInlineMarkdown(ulMatch[1])}</li>`)
      continue
    }

    // Ordered list item (1. / 1) / 1、)
    const olMatch = trimmed.match(/^(\d+)[.)、]\s+(.+)$/)
    if (olMatch) {
      if (listType !== 'ol') {
        closeList()
        out.push('<ol class="ai-md-ol">')
        listType = 'ol'
      }
      out.push(`<li>${formatInlineMarkdown(olMatch[2])}</li>`)
      continue
    }

    // Blockquote
    const quoteMatch = trimmed.match(/^>\s?(.*)$/)
    if (quoteMatch) {
      closeList()
      out.push(`<div class="ai-md-quote">${formatInlineMarkdown(quoteMatch[1])}</div>`)
      continue
    }

    // Normal paragraph line
    closeList()
    out.push(`<p class="ai-md-p">${formatInlineMarkdown(trimmed)}</p>`)
  }

  closeList()
  return out.join('')
}

/**
 * Strips raw Markdown punctuation (`**`, `###`, bullet `*`) from plain reasoning traces so no stray `*` appears.
 */
export function cleanReasoningText(raw: string): string {
  return String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*\*\s+/gm, '• ')
    .replace(/(?<!\d)\*{1,3}(?!\d)/g, '')
    .trim()
}
