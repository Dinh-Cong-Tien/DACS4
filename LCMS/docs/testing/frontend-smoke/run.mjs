await import('/tmp/e2e/mock.mjs')
import { createRequire } from 'node:module'
const require = createRequire('/home/claude/.npm-global/lib/node_modules/@mermaid-js/mermaid-cli/')
const puppeteer = require('puppeteer')
const browser = await puppeteer.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome', args: ['--no-sandbox', '--disable-gpu', '--no-proxy-server'], headless: true })

const ADMIN = [
  ['/admin', 'Tổng quan hệ thống'], ['/admin/devices', 'Thêm thiết bị'], ['/admin/devices/1', 'Thông tin thiết bị'], ['/admin/devices/1/monitoring', 'Mạng (bytes/giây)'],
  ['/admin/devices/1/processes', 'chrome.exe'], ['/admin/devices/1/view', 'Toàn màn hình'], ['/admin/devices/1/control', 'Bắt đầu điều khiển'], ['/admin/devices/1/lockdown', 'Khóa PC-01'],
  ['/admin/devices/4/view', 'Không thể xem màn hình'], ['/admin/grid', 'Xem lưới màn hình'], ['/admin/rooms', 'Room A'], ['/admin/users', 'Thêm người dùng'], ['/admin/agents', 'Cấp lại credential'],
  ['/admin/alerts', 'CPU vượt 90%'], ['/admin/alerts/1', 'Nội dung'], ['/admin/alert-rules', 'Thêm quy tắc'], ['/admin/broadcast', 'Bắt đầu broadcast'], ['/admin/sessions', 'Xem màn hình'],
  ['/admin/audit', 'LOCK_ALL'], ['/admin/settings', 'Chu kỳ heartbeat'], ['/admin/notifications', 'Thông báo'], ['/admin/profile', 'Thông tin tài khoản'], ['/admin/profile/password', 'Mật khẩu hiện tại'],
  ['/admin/profile/preferences', 'Giao diện'], ['/admin/nonexistent', '404'],
]
const USER = [
  ['/dashboard', 'Tổng quan'], ['/devices', 'lab-pc-1'], ['/devices/1', 'Process đang chạy'], ['/devices/1/view', 'Chế độ chỉ xem'], ['/alerts', 'CPU vượt 90%'], ['/alerts/1', 'Nội dung'],
  ['/notifications', 'Thông báo'], ['/activity', 'Xem màn hình'], ['/profile', 'Thông tin tài khoản'], ['/profile/password', 'Mật khẩu hiện tại'], ['/profile/preferences', 'Giao diện'],
]
const PUBLIC = [['/login', 'Đăng nhập'], ['/forgot-password', 'Quên mật khẩu'], ['/reset-password?token=abc', 'Đặt lại mật khẩu']]

let fails = 0
async function visit(role, path, expect) {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('CONSOLE ' + m.text().slice(0, 300)) })
  if (role) await page.evaluateOnNewDocument((r) => localStorage.setItem('lcms.token', r), role)
  await page.goto('http://127.0.0.1:5199' + path, { waitUntil: 'load' })
  await new Promise((r) => setTimeout(r, 900))
  const text = await page.evaluate(() => document.body.innerText)
  const ok = text.includes(expect) && errors.length === 0
  if (!ok) fails++
  console.log((ok ? 'PASS ' : 'FAIL ') + (role || 'anon').padEnd(5) + ' ' + path + (ok ? '' : `\n     expect "${expect}" found=${text.includes(expect)} errors=${JSON.stringify(errors)}\n     text: ${text.replace(/\s+/g, ' ').slice(0, 220)}`))
  await page.close()
}
for (const [p, e] of PUBLIC) await visit(null, p, e)
for (const [p, e] of ADMIN) await visit('admin', p, e)
for (const [p, e] of USER) await visit('user', p, e)

// Guards: USER không vào được /admin, ADMIN vào / được chuyển về /admin, chưa đăng nhập -> /login
async function redirect(role, from, toPrefix) {
  const page = await browser.newPage()
  if (role) await page.evaluateOnNewDocument((r) => localStorage.setItem('lcms.token', r), role)
  else await page.evaluateOnNewDocument(() => localStorage.clear())
  await page.goto('http://127.0.0.1:5199' + from, { waitUntil: 'load' })
  await new Promise((r) => setTimeout(r, 700))
  const path = await page.evaluate(() => location.pathname)
  const ok = path.startsWith(toPrefix)
  if (!ok) fails++
  console.log((ok ? 'PASS ' : 'FAIL ') + `guard ${role || 'anon'} ${from} -> ${path}`)
  await page.close()
}
await redirect('user', '/admin/users', '/dashboard')
await redirect('admin', '/dashboard', '/admin')
await redirect('admin', '/', '/admin')
await redirect('user', '/', '/dashboard')
await redirect(null, '/admin/devices', '/login')

// ---------- Tương tác ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function newPage(role) {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('CONSOLE ' + m.text().slice(0, 300)) })
  await page.evaluateOnNewDocument((r) => { if (r) localStorage.setItem('lcms.token', r); else localStorage.clear() }, role)
  return { page, errors }
}
function check(name, ok, extra = '') { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' ' + extra)) }
const clickText = (page, text, tag = 'button') => page.evaluate((t, tg) => { const el = [...document.querySelectorAll(tg)].find((e) => e.innerText.trim().includes(t)); if (el) { el.click(); return true } return false }, text, tag)

{ // 1. Đăng nhập
  const { page, errors } = await newPage(null)
  await page.goto('http://127.0.0.1:5199/login', { waitUntil: 'load' })
  await page.type('input[autocomplete=username]', 'admin'); await page.type('input[autocomplete=current-password]', 'Admin@123')
  await clickText(page, 'Đăng nhập')
  await sleep(1000)
  check('login flow -> /admin', (await page.evaluate(() => location.pathname)) === '/admin' && errors.length === 0, JSON.stringify(errors))
  // WS đã mở sau khi đăng nhập?
  check('websocket opened after login', await page.evaluate(() => !!window.__ws && window.__ws.readyState === 1))
  // 2. Sự kiện realtime: METRIC_UPDATED + NOTIFICATION_CREATED
  await page.evaluate(() => { window.__ws.emit('NOTIFICATION_CREATED', { id: 9, type: 'DEVICE', title: 'Thiết bị offline', message: 'PC-03 mất kết nối', isRead: false, createdAt: new Date().toISOString() }) })
  await sleep(300)
  const txt = await page.evaluate(() => document.body.innerText)
  check('toast + unread badge on NOTIFICATION_CREATED', txt.includes('PC-03 mất kết nối'), txt.slice(0, 120))
  await page.close()
}
{ // 3. Khóa thiết bị
  const { page, errors } = await newPage('admin')
  await page.goto('http://127.0.0.1:5199/admin/devices/1/lockdown', { waitUntil: 'load' }); await sleep(600)
  await clickText(page, 'Khóa PC-01'); await sleep(200)
  const dlg = await page.evaluate(() => document.body.innerText.includes('Khóa PC-01?'))
  await clickText(page, 'Khóa', 'button')  // có nhiều nút 'Khóa' -> bấm nút xác nhận cuối
  const clicked = await page.evaluate(() => { const b = [...document.querySelectorAll('[role=dialog] button')].find((e) => e.innerText.trim() === 'Khóa'); if (b) { b.click(); return true } return false })
  await sleep(900)
  const t = await page.evaluate(() => document.body.innerText)
  check('lock dialog + group result', dlg && clicked && t.includes('Thành công một phần') && t.includes('Thiết bị đang offline'), `${dlg} ${clicked} ${t.slice(-300)}`)
  check('no errors in lock flow', errors.length === 0, JSON.stringify(errors))
  await page.close()
}
{ // 4. Xem màn hình trực tiếp: subscribe -> frame -> hiển thị
  const { page, errors } = await newPage('admin')
  await page.goto('http://127.0.0.1:5199/admin/devices/1/view', { waitUntil: 'load' }); await sleep(700)
  const sent = await page.evaluate(() => window.__sent || [])
  check('SUBSCRIBE_SCREEN sent', sent.some((m) => m.action === 'SUBSCRIBE_SCREEN' && m.deviceId === 1 && m.mode === 'FOCUS'), JSON.stringify(sent))
  const px = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  await page.evaluate((d) => window.__ws.emit('SCREEN_FRAME', { deviceId: 1, mode: 'FOCUS', width: 1280, height: 720, seq: 1, data: d }), px)
  await sleep(400)
  const live = await page.evaluate(() => ({ src: (document.querySelector('img[alt="Màn hình thiết bị"]') || {}).src || '', text: document.body.innerText }))
  check('frame rendered + live badge', live.src.startsWith('data:image/jpeg;base64,') && live.text.includes('Đang xem trực tiếp') && live.text.includes('1280×720'), live.text.slice(0, 200))
  await page.evaluate(() => window.__ws.emit('SESSION_UPDATED', { kind: 'VIEW', deviceId: 1, state: 'DEVICE_OFFLINE', message: 'Thiết bị PC-01 đã offline' }))
  await sleep(300)
  // sau khi rời trang phải UNSUBSCRIBE
  await page.evaluate(() => { history.pushState(null, '', '/admin/devices/1'); window.dispatchEvent(new PopStateEvent('popstate')) }); await sleep(400)
  const sent2 = await page.evaluate(() => window.__sent)
  check('UNSUBSCRIBE_SCREEN on leave', sent2.some((m) => m.action === 'UNSUBSCRIBE_SCREEN'), JSON.stringify(sent2.map((m) => m.action)))
  check('no errors in view flow', errors.length === 0, JSON.stringify(errors))
  await page.close()
}
{ // 5. Điều khiển từ xa
  const { page, errors } = await newPage('admin')
  await page.goto('http://127.0.0.1:5199/admin/devices/1/control', { waitUntil: 'load' }); await sleep(700)
  await clickText(page, 'Bắt đầu điều khiển'); await sleep(300)
  let sent = await page.evaluate(() => window.__sent)
  check('CONTROL_START sent', sent.some((m) => m.action === 'CONTROL_START' && m.deviceId === 1))
  const px = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  await page.evaluate((d) => { window.__ws.emit('SESSION_UPDATED', { kind: 'CONTROL', deviceId: 1, state: 'ACTIVE', message: 'Đang điều khiển PC-01' }); window.__ws.emit('SCREEN_FRAME', { deviceId: 1, mode: 'FOCUS', width: 1280, height: 720, seq: 1, data: d }) }, px)
  await sleep(400)
  const t = await page.evaluate(() => document.body.innerText)
  check('control active state', t.includes('Đang điều khiển') && t.includes('Kết thúc điều khiển'), t.slice(0, 300))
  // gửi chuột/phím lên khung
  const box = await page.$('div.cursor-crosshair')
  check('control surface focusable', !!box)
  if (box) {
    const bb = await box.boundingBox()
    // ép kích thước ảnh tự nhiên để hàm chuẩn hóa tọa độ hoạt động (ảnh test 1x1)
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2)
    await page.mouse.down(); await page.mouse.up()
    await page.keyboard.press('KeyA')
    await sleep(300)
    sent = await page.evaluate(() => window.__sent)
    check('MOUSE/KEY events forwarded', sent.some((m) => m.action === 'MOUSE' && m.op === 'move') && sent.some((m) => m.action === 'MOUSE' && m.op === 'down') && sent.some((m) => m.action === 'KEY' && m.op === 'down' && m.keyCode === 65), JSON.stringify(sent.map((m) => m.action + '/' + (m.op||'') + ':' + (m.keyCode || m.x))))
  }
  await clickText(page, 'Kết thúc điều khiển'); await sleep(200)
  sent = await page.evaluate(() => window.__sent)
  check('CONTROL_STOP sent', sent.some((m) => m.action === 'CONTROL_STOP'))
  check('no errors in control flow', errors.length === 0, JSON.stringify(errors))
  await page.close()
}
{ // 6. USER: không hiện quyền ngoài phạm vi, thiết bị không có quyền xem màn hình bị chặn nút
  const { page, errors } = await newPage('user')
  await page.goto('http://127.0.0.1:5199/devices/5', { waitUntil: 'load' }); await sleep(700)
  const disabled = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((e) => e.innerText.includes('Xem màn hình')); return b ? b.disabled : null })
  check('user without screen permission: button disabled', disabled === true, String(disabled))
  check('no errors user device detail', errors.length === 0, JSON.stringify(errors))
  await page.close()
}
{ // 7. Theme toggle + logout
  const { page, errors } = await newPage('admin')
  await page.goto('http://127.0.0.1:5199/admin', { waitUntil: 'load' }); await sleep(600)
  const before = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  await page.evaluate(() => document.querySelector('button[aria-label^="Đổi giao diện"]').click()); await sleep(200)
  const after = await page.evaluate(() => document.documentElement.getAttribute('data-theme'))
  check('theme toggle', before !== after, `${before}->${after}`)
  await page.evaluate(() => document.querySelector('button[aria-haspopup=menu]').click()); await sleep(150)
  await clickText(page, 'Đăng xuất', '[role=menuitem]'); await sleep(700)
  check('logout -> /login & token cleared', (await page.evaluate(() => location.pathname)) === '/login' && (await page.evaluate(() => localStorage.getItem('lcms.token'))) === null)
  check('no errors theme/logout', errors.length === 0, JSON.stringify(errors))
  await page.close()
}

await browser.close()
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED')
process.exit(fails ? 1 : 0)
