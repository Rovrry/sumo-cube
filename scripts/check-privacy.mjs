import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-electron',
  'release',
  '.superpowers',
  '.gradle',
  'captures'
])

const IGNORED_REL_PREFIXES = [
  'android/app/build',
  'android/build',
  'android/app/src/main/assets/public',
  'android/capacitor-cordova-android-plugins/build'
]

const BINARY_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.ico',
  '.icns',
  '.deb',
  '.exe',
  '.apk',
  '.aab',
  '.jar',
  '.keystore',
  '.jks',
  '.so',
  '.dex',
  '.flat',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf'
])

const ALLOWED_EMAIL_DOMAINS = new Set([
  'sumo-cube.invalid',
  'cubebase-linux.invalid',
  'example.invalid',
  'example.com',
  'users.noreply.github.com'
])

const HOME_PATH_RE = /(?:\/home\/[a-zA-Z0-9._-]+|\/Users\/[a-zA-Z0-9._-]+|[A-Za-z]:\\{1,2}Users\\{1,2}[a-zA-Z0-9._-]+)/g
const EMAIL_RE = /\b[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g
const QQ_RE = /(?:QQ群|QQ号|Q群)\s*[:：]?\s*\d{6,12}/gi
const DONATE_RE = new RegExp('donate' + '[-_](?:wechat|alipay)|收款' + '码|打赏' + '码', 'gi')
const SECRET_RE = /\b(?:ghp_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----)/g

/**
 * Scan a text file's content for personal or machine-sensitive data.
 * @param {string} content
 * @param {string} relativePath
 * @returns {string[]} list of human-readable violation strings
 */
export function scanContentForPii(content, relativePath) {
  const violations = []
  const lines = content.split(/\r?\n/)

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]
    const lineNo = idx + 1

    const homeMatches = line.match(HOME_PATH_RE)
    if (homeMatches) {
      for (const m of homeMatches) {
        // Allow regex documentation examples like /home/[a-zA-Z0-9_-]+, /home/<user>, or /home/...
        if (m.includes('[') || m.includes('<') || m.includes('...')) continue
        violations.push(`${relativePath}:${lineNo} contains absolute user home path (${m})`)
      }
    }

    let emailMatch
    EMAIL_RE.lastIndex = 0
    while ((emailMatch = EMAIL_RE.exec(line)) !== null) {
      const domain = emailMatch[1].toLowerCase()
      if (!ALLOWED_EMAIL_DOMAINS.has(domain)) {
        violations.push(`${relativePath}:${lineNo} contains non-placeholder email (${emailMatch[0]})`)
      }
    }

    if (QQ_RE.test(line)) {
      QQ_RE.lastIndex = 0
      violations.push(`${relativePath}:${lineNo} contains personal QQ identifier`)
    }
    QQ_RE.lastIndex = 0

    if (DONATE_RE.test(line) && !relativePath.startsWith('docs/')) {
      DONATE_RE.lastIndex = 0
      violations.push(`${relativePath}:${lineNo} contains donation/payment asset reference`)
    }
    DONATE_RE.lastIndex = 0

    if (SECRET_RE.test(line)) {
      SECRET_RE.lastIndex = 0
      violations.push(`${relativePath}:${lineNo} contains potential secret/private key`)
    }
    SECRET_RE.lastIndex = 0
  }

  return violations
}

function walkFiles(rootDir, currentDir = rootDir, out = []) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue
    const fullPath = path.join(currentDir, entry.name)
    const relNorm = path.relative(rootDir, fullPath).replace(/\\/g, '/')
    if (IGNORED_REL_PREFIXES.some((prefix) => relNorm === prefix || relNorm.startsWith(`${prefix}/`))) continue
    if (relNorm === 'android/local.properties') continue
    if (entry.isDirectory()) {
      walkFiles(rootDir, fullPath, out)
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase()
      if (BINARY_EXTS.has(ext)) {
        const rel = path.relative(rootDir, fullPath)
        if (/donate[-_](?:wechat|alipay)/i.test(entry.name)) {
          out.push({ fullPath, rel, forbiddenBinary: true })
        }
        continue
      }
      if (entry.name === 'pnpm-lock.yaml' || entry.name === 'package-lock.json') continue
      out.push({ fullPath, rel: path.relative(rootDir, fullPath), forbiddenBinary: false })
    }
  }
  return out
}

export function scanRepository(rootDir) {
  const files = walkFiles(rootDir)
  const violations = []
  for (const file of files) {
    if (file.forbiddenBinary) {
      violations.push(`${file.rel}: forbidden donation image asset`)
      continue
    }
    const content = fs.readFileSync(file.fullPath, 'utf8')
    violations.push(...scanContentForPii(content, file.rel))
  }
  return { fileCount: files.length, violations }
}

const isMain = Boolean(
  process.argv[1] &&
    path.resolve(process.argv[1]).toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase()
)
if (isMain) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const { fileCount, violations } = scanRepository(repoRoot)
  if (violations.length > 0) {
    console.error(`[check-privacy] FAILED with ${violations.length} violation(s):`)
    for (const v of violations) console.error(`  - ${v}`)
    process.exit(1)
  }
  console.log(`[check-privacy] PASS — scanned ${fileCount} files, 0 personal/sensitive leaks found.`)
}
