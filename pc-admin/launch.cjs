const automator = require('miniprogram-automator')
const path = 'E:/小程序开发/校园小程序V2/pc-admin/校园小程序前端'
const cli = 'C:/Program Files (x86)/Tencent/微信web开发者工具/cli.bat'

async function main() {
  console.log('launching with automator...')
  const mp = await automator.launch({
    projectPath: path,
    cliPath: cli,
    timeout: 60000,
  })
  console.log('launched, appid =', mp.appid)
  const page = await mp.currentPage()
  console.log('currentPage:', page ? page.path : 'none')
  await mp.screenshot({ path: 'shot1.png' })
  console.log('screenshot: shot1.png')
  await mp.close()
  console.log('done')
}
main().catch((e) => { console.error('FATAL:', e.message); process.exit(1) })
