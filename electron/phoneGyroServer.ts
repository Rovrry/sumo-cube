import fs from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { PhoneGyroBridgeInfo, PhoneGyroPacket } from '../src/types/domain'

const execFileAsync = promisify(execFile)

function listLocalIpv4Addresses(): string[] {
  const nets = os.networkInterfaces()
  const ips: string[] = []
  for (const [iface, list] of Object.entries(nets)) {
    if (!list) continue
    for (const info of list) {
      if (info.family !== 'IPv4' || info.internal) continue
      // Prioritize Wi-Fi / Ethernet / Bluetooth PAN (bnep) addresses
      if (/^(bnep|wl|en|eth|usb)/i.test(iface)) {
        ips.unshift(info.address)
      } else {
        ips.push(info.address)
      }
    }
  }
  return Array.from(new Set(ips))
}

async function generateEphemeralSelfSignedCert(): Promise<{ key: string; cert: string } | null> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cubebase-phone-gyro-'))
  const keyPath = path.join(dir, 'key.pem')
  const certPath = path.join(dir, 'cert.pem')
  try {
    await execFileAsync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-days',
        '1',
        '-subj',
        '/CN=cubebase-local-gyro'
      ],
      { timeout: 6000 }
    )
    const [key, cert] = await Promise.all([fs.readFile(keyPath, 'utf8'), fs.readFile(certPath, 'utf8')])
    return { key, cert }
  } catch {
    return null
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

function renderMobileClientHtml(protocolLabel: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>CubeBase 手机陀螺仪与延迟测试端</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #f8fafc; padding: 16px; }
  .card { background: #131c31; border: 1px solid #24324a; border-radius: 16px; padding: 16px; margin-bottom: 14px; }
  h1 { font-size: 18px; margin: 0 0 6px; }
  p { font-size: 12px; color: #94a3b8; margin: 0; line-height: 1.5; }
  button { width: 100%; padding: 12px 14px; border-radius: 12px; border: 0; font-size: 14px; font-weight: 700; cursor: pointer; }
  .primary { background: #2563eb; color: #fff; }
  .danger { background: #dc2626; color: #fff; }
  .ghost { background: #1b263d; color: #e2e8f0; border: 1px solid #334155; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 12px; }
  .stat { background: #0b1120; border: 1px solid #24324a; border-radius: 10px; padding: 10px; text-align: center; }
  .stat .k { font-size: 11px; color: #94a3b8; }
  .stat .v { font-family: ui-monospace, monospace; font-size: 16px; font-weight: 700; margin-top: 3px; color: #38bdf8; }
  .moves { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; margin-top: 10px; }
  .moves button { padding: 10px 0; font-family: ui-monospace, monospace; font-size: 13px; background: #1b263d; color: #f8fafc; border: 1px solid #334155; }
  .pad { margin-top: 10px; height: 120px; border-radius: 12px; background: #0b1120; border: 1px dashed #334155; display: flex; align-items: center; justify-content: center; color: #94a3b8; font-size: 12px; touch-action: none; user-select: none; }
  .status { margin-top: 10px; font-size: 12px; color: #34d399; }
</style>
</head>
<body>
  <div class="card">
    <h1>CubeBase 手机陀螺仪实测端</h1>
    <p>通道：${protocolLabel} · 旋转手机实时驱动电脑 3D 魔方姿态，并同步测量毫秒级往返延迟（RTT）。</p>
    <div style="margin-top:12px;display:flex;gap:8px;">
      <button id="btnStart" class="primary">开启手机陀螺仪同步</button>
      <button id="btnStop" class="danger" style="display:none;">停止同步</button>
    </div>
    <div id="status" class="status">准备就绪：请点击上方按钮授权陀螺仪</div>
    <div class="grid">
      <div class="stat"><div class="k">Yaw (Alpha)</div><div id="vAlpha" class="v">0°</div></div>
      <div class="stat"><div class="k">Pitch (Beta)</div><div id="vBeta" class="v">0°</div></div>
      <div class="stat"><div class="k">Roll (Gamma)</div><div id="vGamma" class="v">0°</div></div>
    </div>
    <div class="grid">
      <div class="stat"><div class="k">实时延迟</div><div id="vRtt" class="v">-- ms</div></div>
      <div class="stat"><div class="k">发送频率</div><div id="vHz" class="v">0 Hz</div></div>
      <div class="stat"><div class="k">已发包数</div><div id="vCnt" class="v">0</div></div>
    </div>
  </div>

  <div class="card">
    <p><strong style="color:#f8fafc">触控姿态垫</strong>（若浏览器未开放陀螺仪，可在此滑动直接测延迟与 3D 联动）</p>
    <div id="touchPad" class="pad">在此区域拖动手指模拟三轴倾斜</div>
    <div class="moves">
      <button data-mv="R">R</button><button data-mv="R'">R'</button>
      <button data-mv="U">U</button><button data-mv="U'">U'</button>
      <button data-mv="F">F</button><button data-mv="F'">F'</button>
    </div>
  </div>

<script>
(function(){
  let running = false, seq = 0, sentInSec = 0, lastSec = performance.now(), inFlight = false;
  let lastAlpha = 0, lastBeta = 45, lastGamma = 0, lastSendMs = 0, latestRtt = 0;

  const el = (id) => document.getElementById(id);
  const setStatus = (t, err) => { el('status').textContent = t; el('status').style.color = err ? '#f87171' : '#34d399'; };

  async function sendPacket(alpha, beta, gamma, move) {
    if (inFlight && !move) return;
    inFlight = true;
    const t0 = performance.now();
    try {
      const res = await fetch('/api/gyro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alpha, beta, gamma, move: move || undefined, rttMs: latestRtt || undefined, seq: ++seq })
      });
      if (res.ok) {
        latestRtt = Math.round((performance.now() - t0) * 10) / 10;
        sentInSec++;
        el('vRtt').textContent = latestRtt + ' ms';
        el('vCnt').textContent = String(seq);
        const now = performance.now();
        if (now - lastSec >= 1000) {
          el('vHz').textContent = Math.round(sentInSec * 1000 / (now - lastSec)) + ' Hz';
          sentInSec = 0;
          lastSec = now;
        }
      }
    } catch (e) {
      setStatus('连接中断，请确认手机与电脑处于同一蓝牙共享/局域网', true);
    } finally {
      inFlight = false;
    }
  }

  function onOrient(ev) {
    if (!running) return;
    lastAlpha = ev.alpha || 0;
    lastBeta = ev.beta || 45;
    lastGamma = ev.gamma || 0;
    el('vAlpha').textContent = Math.round(lastAlpha) + '°';
    el('vBeta').textContent = Math.round(lastBeta) + '°';
    el('vGamma').textContent = Math.round(lastGamma) + '°';
    const now = performance.now();
    if (now - lastSendMs >= 30) {
      lastSendMs = now;
      void sendPacket(lastAlpha, lastBeta, lastGamma);
    }
  }

  el('btnStart').onclick = async () => {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const perm = await DeviceOrientationEvent.requestPermission();
        if (perm !== 'granted') { setStatus('未授予手机陀螺仪权限', true); return; }
      }
      running = true;
      window.addEventListener('deviceorientation', onOrient, true);
      el('btnStart').style.display = 'none';
      el('btnStop').style.display = 'block';
      setStatus('同步中：转动手机即可查看电脑 3D 魔方实时体态与延迟');
      void sendPacket(lastAlpha, lastBeta, lastGamma);
    } catch (e) {
      setStatus('无法启用陀螺仪（请确认使用 HTTPS 或 USB localhost 访问）：' + e, true);
    }
  };

  el('btnStop').onclick = () => {
    running = false;
    window.removeEventListener('deviceorientation', onOrient, true);
    el('btnStart').style.display = 'block';
    el('btnStop').style.display = 'none';
    setStatus('已停止同步');
  };

  const pad = el('touchPad');
  let dragging = false, sx = 0, sy = 0;
  pad.addEventListener('pointerdown', (e) => { dragging = true; sx = e.clientX; sy = e.clientY; pad.setPointerCapture(e.pointerId); });
  pad.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    lastAlpha = ((e.clientX - sx) * 1.4) % 360;
    lastBeta = 45 + Math.max(-70, Math.min(70, (e.clientY - sy) * 0.9));
    lastGamma = Math.max(-60, Math.min(60, (e.clientX - sx) * 0.5));
    el('vAlpha').textContent = Math.round(lastAlpha) + '°';
    el('vBeta').textContent = Math.round(lastBeta) + '°';
    el('vGamma').textContent = Math.round(lastGamma) + '°';
    const now = performance.now();
    if (now - lastSendMs >= 32) { lastSendMs = now; void sendPacket(lastAlpha, lastBeta, lastGamma); }
  });
  pad.addEventListener('pointerup', () => { dragging = false; });

  document.querySelectorAll('.moves button').forEach((btn) => {
    btn.onclick = () => { void sendPacket(lastAlpha, lastBeta, lastGamma, btn.getAttribute('data-mv')); };
  });
})();
</script>
</body>
</html>`
}

export class PhoneGyroBridgeServer {
  private server: http.Server | https.Server | null = null
  private info: PhoneGyroBridgeInfo = {
    running: false,
    protocol: 'https',
    port: 0,
    urls: [],
    adbCommand: ''
  }

  async start(onPacket: (packet: PhoneGyroPacket) => void): Promise<PhoneGyroBridgeInfo> {
    if (this.server && this.info.running) {
      return this.info
    }

    const certPair = await generateEphemeralSelfSignedCert()
    const protocol: 'https' | 'http' = certPair ? 'https' : 'http'
    const html = renderMobileClientHtml(protocol === 'https' ? '本地 HTTPS（支持手机真机陀螺仪）' : '本地 HTTP')

    const handler: http.RequestListener = (req, res) => {
      if (req.method === 'GET' && (req.url === '/' || req.url?.startsWith('/?'))) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(html)
        return
      }

      if (req.method === 'POST' && req.url === '/api/gyro') {
        let body = ''
        req.on('data', (chunk) => {
          if (body.length < 4096) body += chunk.toString('utf8')
        })
        req.on('end', () => {
          try {
            const data = JSON.parse(body) as {
              alpha?: number
              beta?: number
              gamma?: number
              move?: string
              rttMs?: number
            }
            onPacket({
              alpha: Number(data.alpha ?? 0),
              beta: Number(data.beta ?? 45),
              gamma: Number(data.gamma ?? 0),
              move: typeof data.move === 'string' ? data.move : undefined,
              rttMs: typeof data.rttMs === 'number' && Number.isFinite(data.rttMs) ? data.rttMs : undefined,
              receivedAt: Date.now()
            })
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true, serverTs: Date.now() }))
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false }))
          }
        })
        return
      }

      res.writeHead(404)
      res.end('Not Found')
    }

    this.server = certPair ? https.createServer(certPair, handler) : http.createServer(handler)

    const port = await new Promise<number>((resolve, reject) => {
      const srv = this.server!
      srv.once('error', reject)
      srv.listen(0, '0.0.0.0', () => {
        const addr = srv.address()
        if (addr && typeof addr === 'object') resolve(addr.port)
        else reject(new Error('无法分配本地端口'))
      })
    })

    const ips = listLocalIpv4Addresses()
    const urls = ips.map((ip) => `${protocol}://${ip}:${port}`)
    if (urls.length === 0) {
      urls.push(`${protocol}://127.0.0.1:${port}`)
    }

    this.info = {
      running: true,
      protocol,
      port,
      urls,
      adbCommand: `adb reverse tcp:${port} tcp:${port}`
    }
    return this.info
  }

  async stop(): Promise<PhoneGyroBridgeInfo> {
    if (this.server) {
      const srv = this.server
      this.server = null
      await new Promise<void>((resolve) => srv.close(() => resolve()))
    }
    this.info = {
      running: false,
      protocol: 'https',
      port: 0,
      urls: [],
      adbCommand: ''
    }
    return this.info
  }
}
