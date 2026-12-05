const ALLOWED_TAGS = new Set([
  'svg',
  'g',
  'path',
  'rect',
  'polygon',
  'polyline',
  'circle',
  'ellipse',
  'line',
  'defs',
  'marker',
  'lineargradient',
  'stop',
  'title'
])

const ALLOWED_ATTRS = new Set([
  'version',
  'viewbox',
  'width',
  'height',
  'preserveaspectratio',
  'id',
  'class',
  'd',
  'points',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'rx',
  'ry',
  'cx',
  'cy',
  'r',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-opacity',
  'opacity',
  'transform',
  'marker-end',
  'marker-start',
  'markerwidth',
  'markerheight',
  'refx',
  'refy',
  'orient',
  'markerunits',
  'offset',
  'stop-color',
  'stop-opacity',
  'data-cell',
  'data-face',
  'data-role'
])

const SAFE_URL_REF_RE = /^url\(#[-a-zA-Z0-9_]+\)$/

function isSafeAttrValue(attrLower: string, value: string): boolean {
  const trimmed = value.trim()
  if (/javascript:|vbscript:|data:text\/html/i.test(trimmed)) return false
  if (attrLower === 'marker-end' || attrLower === 'marker-start') {
    return SAFE_URL_REF_RE.test(trimmed)
  }
  if (attrLower === 'fill' || attrLower === 'stroke') {
    if (trimmed.toLowerCase().startsWith('url(')) return SAFE_URL_REF_RE.test(trimmed)
  }
  if (/https?:\/\//i.test(trimmed)) {
    // Only xmlns="http://www.w3.org/2000/svg" is allowed to contain http://
    return attrLower === 'xmlns' && trimmed === 'http://www.w3.org/2000/svg'
  }
  return true
}

function sanitizeNode(el: Element, doc: Document): Element | null {
  const tagLower = el.tagName.toLowerCase()
  if (!ALLOWED_TAGS.has(tagLower)) return null

  const clean = doc.createElementNS('http://www.w3.org/2000/svg', tagLower)

  for (const attr of Array.from(el.attributes)) {
    const nameLower = attr.name.toLowerCase()
    if (nameLower.startsWith('on')) continue
    if (nameLower === 'href' || nameLower === 'xlink:href') continue
    if (!ALLOWED_ATTRS.has(nameLower)) continue
    if (!isSafeAttrValue(nameLower, attr.value)) continue
    clean.setAttribute(attr.name, attr.value)
  }

  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 1) {
      const sanitizedChild = sanitizeNode(child as Element, doc)
      if (sanitizedChild) clean.appendChild(sanitizedChild)
    } else if (child.nodeType === 3 && tagLower === 'title') {
      clean.appendChild(doc.createTextNode(child.textContent ?? ''))
    }
  }

  return clean
}

/**
 * Strictly sanitize an SVG string using DOMParser + element/attribute whitelist.
 * Returns an empty string if the input is not valid SVG.
 */
export function sanitizeSvg(rawSvg: string): string {
  if (!rawSvg || typeof rawSvg !== 'string') return ''
  const trimmed = rawSvg.trim()
  if (!trimmed.toLowerCase().includes('<svg')) return ''

  if (typeof DOMParser !== 'undefined' && typeof XMLSerializer !== 'undefined') {
    const parser = new DOMParser()
    const doc = parser.parseFromString(trimmed, 'image/svg+xml')
    const parseError = doc.querySelector('parsererror')
    if (parseError) return ''

    const root = doc.documentElement
    if (!root || root.tagName.toLowerCase() !== 'svg') return ''

    const cleanRoot = sanitizeNode(root, doc)
    if (!cleanRoot) return ''
    const serialized = new XMLSerializer().serializeToString(cleanRoot)
    return serialized.includes('xmlns=')
      ? serialized
      : serialized.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
  }

  // Fallback for non-DOM Node scripts: reject dangerous patterns outright
  if (/<script|<foreignobject|\bon[a-z]+\s*=|javascript:|xlink:href\s*=\s*["']https?:/i.test(trimmed)) {
    return ''
  }
  return trimmed
}

export function svgToDataUri(rawSvg: string): string {
  const clean = sanitizeSvg(rawSvg)
  if (!clean) return ''
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}`
}
