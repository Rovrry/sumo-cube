import { describe, expect, it } from 'vitest'
import { sanitizeSvg, svgToDataUri } from '@/core/svgSanitizer'

describe('svgSanitizer', () => {
  it('preserves safe geometry tags, styling, and data-cell attributes', () => {
    const input = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><g><rect x="10" y="10" width="30" height="30" fill="#FACC15" stroke="#111827" data-cell="U0"/></g></svg>`
    const out = sanitizeSvg(input)
    expect(out).toContain('<svg')
    expect(out).toContain('data-cell="U0"')
    expect(out).toContain('fill="#FACC15"')
  })

  it('strips script tags, foreignObject, inline event handlers, javascript: and external hrefs', () => {
    const malicious = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)" viewBox="0 0 100 100">
      <script>alert('xss')</script>
      <foreignObject width="100" height="100"><body xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="alert(2)"/></body></foreignObject>
      <a href="javascript:alert(3)"><rect x="0" y="0" width="20" height="20" onclick="evil()" fill="red"/></a>
      <image xlink:href="https://evil.example/track.png" width="10" height="10"/>
      <path d="M0 0 L10 10" stroke="#000"/>
    </svg>`
    const out = sanitizeSvg(malicious)
    expect(out).toContain('<svg')
    expect(out).toContain('<path')
    expect(out.toLowerCase()).not.toContain('<script')
    expect(out.toLowerCase()).not.toContain('foreignobject')
    expect(out.toLowerCase()).not.toContain('onload')
    expect(out.toLowerCase()).not.toContain('onclick')
    expect(out.toLowerCase()).not.toContain('javascript:')
    expect(out.toLowerCase()).not.toContain('https://evil.example')
  })

  it('returns empty string for non-SVG input and produces clean data URI for valid SVG', () => {
    expect(sanitizeSvg('<div>not svg</div>')).toBe('')
    expect(sanitizeSvg('')).toBe('')
    const uri = svgToDataUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="blue"/></svg>')
    expect(uri.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
  })

  it('is idempotent across repeated sanitizeSvg calls (no duplicate xmlns)', () => {
    const raw = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect x="10" y="10" width="20" height="20" fill="#FACC15" data-cell="U0"/></svg>'
    const once = sanitizeSvg(raw)
    const twice = sanitizeSvg(once)
    expect(once).toContain('<svg')
    expect(twice).toContain('<svg')
    expect(twice).toContain('data-cell="U0"')
    expect((once.match(/xmlns=/g) ?? []).length).toBe(1)
  })

  it('blocks uppercase URL() external references in fill and stroke', () => {
    const raw = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="10" height="10" fill="URL(//evil.example/x)" stroke="Url(https://evil.example/y)"/></svg>'
    const clean = sanitizeSvg(raw)
    expect(clean.toLowerCase()).not.toContain('evil.example')
  })
})
