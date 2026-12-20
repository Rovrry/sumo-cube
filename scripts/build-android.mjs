import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
const version = pkg.version || '1.0.0'

function firstExistingDir(candidates) {
  for (const dir of candidates) {
    if (dir && fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
      return dir
    }
  }
  return ''
}

function getJavaMajorVersion(javaHome) {
  if (!javaHome) return 0
  const javaBin = path.join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
  if (!fs.existsSync(javaBin)) return 0
  const probe = spawnSync(javaBin, ['-version'], { encoding: 'utf8' })
  const text = `${probe.stdout || ''}\n${probe.stderr || ''}`
  const m = text.match(/version\s+"(\d+)/)
  return m ? Number(m[1]) : 0
}

function resolveJava21Home() {
  const home = os.homedir()
  const candidates = [
    process.env.ANDROID_JAVA_HOME,
    process.env.JAVA_HOME,
    path.join(home, 'tools', 'jdk'),
    path.join(home, 'tools', 'jdk21'),
    path.join(home, '.local', 'jdks', 'jdk-21'),
    '/usr/lib/jvm/temurin-21-jdk-amd64',
    '/usr/lib/jvm/java-21-openjdk-amd64'
  ]
  for (const dir of candidates) {
    if (!dir || !fs.existsSync(dir)) continue
    const major = getJavaMajorVersion(dir)
    if (major >= 17 && major <= 21) {
      return dir
    }
  }
  return process.env.JAVA_HOME || ''
}

function resolveAndroidSdkHome() {
  const home = os.homedir()
  return firstExistingDir([
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(home, 'tools', 'android-sdk'),
    path.join(home, 'Android', 'Sdk'),
    '/usr/local/lib/android/sdk',
    '/usr/lib/android-sdk'
  ])
}

function runStep(label, cmd, args, cwd, env) {
  console.log(`\n[build-android] ${label}...`)
  const res = spawnSync(cmd, args, {
    cwd,
    env,
    stdio: 'inherit'
  })
  if (res.error) {
    console.error(`[build-android] FAILED (${label}): ${res.error.message}`)
    process.exit(1)
  }
  if (res.status !== 0) {
    console.error(`[build-android] FAILED (${label}) with exit code ${res.status ?? 1}`)
    process.exit(res.status ?? 1)
  }
}

const mode = process.argv[2] || 'debug'
const javaHome = resolveJava21Home()
const androidSdk = resolveAndroidSdkHome()

if (!androidSdk) {
  console.error('[build-android] Android SDK not found. Set ANDROID_HOME or install Android SDK.')
  process.exit(1)
}

const env = {
  ...process.env,
  ANDROID_HOME: androidSdk,
  ANDROID_SDK_ROOT: androidSdk,
  ...(javaHome ? { JAVA_HOME: javaHome, PATH: `${path.join(javaHome, 'bin')}${path.delimiter}${process.env.PATH || ''}` } : {})
}

console.log(`[build-android] Mode: ${mode}`)
console.log(`[build-android] JAVA_HOME: ${javaHome || '(system default)'} (Java ${getJavaMajorVersion(javaHome) || 'unknown'})`)
console.log(`[build-android] ANDROID_HOME: ${androidSdk}`)

const capBin = path.join(repoRoot, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor')
const viteBin = path.join(repoRoot, 'node_modules', 'vite', 'bin', 'vite.js')

runStep('Build web assets (Vite)', process.execPath, [viteBin, 'build'], repoRoot, env)
runStep('Sync Capacitor Android project', process.execPath, [capBin, 'sync', 'android'], repoRoot, env)

if (mode === 'sync-only') {
  console.log('[build-android] Sync complete.')
  process.exit(0)
}

const androidDir = path.join(repoRoot, 'android')
const gradlew = path.join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew')
const gradleTask = mode === 'release' ? 'assembleRelease' : 'assembleDebug'
runStep(`Gradle ${gradleTask}`, gradlew, [gradleTask, '--no-daemon'], androidDir, env)

const apkSrc =
  mode === 'release'
    ? path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk')
    : path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')

const releaseApkSigned = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
const resolvedApk = mode === 'release' && fs.existsSync(releaseApkSigned) ? releaseApkSigned : apkSrc

if (!fs.existsSync(resolvedApk)) {
  console.error(`[build-android] Expected APK not found: ${resolvedApk}`)
  process.exit(1)
}

const outDir = path.join(repoRoot, 'release')
fs.mkdirSync(outDir, { recursive: true })
const outName = `SuMo-Cube-${version}-android-${mode === 'release' ? 'release' : 'debug'}.apk`
const outPath = path.join(outDir, outName)
fs.copyFileSync(resolvedApk, outPath)
const sizeMb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2)
console.log(`\n[build-android] PASS — APK ready: ${outPath} (${sizeMb} MB)`)
