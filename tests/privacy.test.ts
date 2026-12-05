import { describe, expect, it } from 'vitest'
import { scanContentForPii } from '../scripts/check-privacy.mjs'

describe('check-privacy gate', () => {
  it('flags absolute Linux and Windows user home paths', () => {
    const linuxSample = 'const p = "' + '/' + 'home/' + 'alice/projects/app"'
    const winSample = 'const p = "C:\\\\' + 'Users\\\\' + 'bob\\\\Desktop"'
    expect(scanContentForPii(linuxSample, 'src/example.ts').length).toBeGreaterThan(0)
    expect(scanContentForPii(winSample, 'src/example.ts').length).toBeGreaterThan(0)
  })

  it('flags personal email addresses and QQ numbers', () => {
    const emailSample = 'contact: ' + 'someone123' + '@' + 'qq.com'
    const qqSample = 'Q' + 'Q群：' + '437667062'
    expect(scanContentForPii(emailSample, 'README.md').length).toBeGreaterThan(0)
    expect(scanContentForPii(qqSample, 'src/views/AboutView.vue').length).toBeGreaterThan(0)
  })

  it('flags donation QR asset references', () => {
    const donateSample = 'import qr from "./' + 'donate' + '-wechat.jpg"'
    expect(scanContentForPii(donateSample, 'src/views/AboutView.vue').length).toBeGreaterThan(0)
  })

  it('allows approved open-source placeholders and upstream repo links', () => {
    const clean = [
      'maintainer: CubeBase Linux Contributors <maintainers@cubebase-linux.invalid>',
      'repo: https://github.com/Kidd-ing/CubeBase',
      'license: MIT License Copyright (c) 2026 Kidd-ing'
    ].join('\n')
    expect(scanContentForPii(clean, 'NOTICE.md')).toEqual([])
  })
})
