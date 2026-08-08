const automator = require('miniprogram-automator')
const fs = require('fs')

async function main() {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9421', timeout: 15000 })
  console.log('connected, appid =', mp.appid)

  const logs = []
  mp.on('console', (msg) => {
    const line = `[${msg.type}] ${msg.text || ''}`
    logs.push(line)
    console.log('CONSOLE:', line.slice(0, 400))
  })
  mp.on('pageError', (err) => {
    const line = `[pageError] ${err && err.message}`
    logs.push(line)
    console.log('PAGEERROR:', line.slice(0, 400))
  })

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  await sleep(8000)

  // 当前页面
  try {
    const page = await mp.currentPage()
    console.log('currentPage:', page ? page.path : 'none')
  } catch (e) { console.log('currentPage err:', e.message) }

  // launch 首页
  try {
    await mp.reLaunch('/pages/home/home')
    await sleep(6000)
    const page2 = await mp.currentPage()
    console.log('after reLaunch -> page:', page2 ? page2.path : 'none')
  } catch (e) { console.log('reLaunch err:', e.message) }

  try {
    await mp.screenshot({ path: 'diag-shot.png' })
    console.log('screenshot saved diag-shot.png')
  } catch (e) { console.log('screenshot err:', e.message) }

  fs.writeFileSync('console.log.txt', logs.join('\n'), 'utf8')
  await mp.close()
}

main().catch((e) => { console.error('FATAL:', e.message); process.exit(1) })
