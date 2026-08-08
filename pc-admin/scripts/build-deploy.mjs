// 生产构建脚本（Windows）
// 背景：rolldown-vite 8 的 emptyOutDir 配置/CLI 参数不生效（不会清空输出目录），
// 导致 dist 累积历史产物。这里用 robocopy /MIR（空目录镜像）先清空 dist，
// 再执行 vite build，最后镜像同步 dist-release，保证每次构建产出干净且一致。
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

function mirror(src, dst) {
  const r = spawnSync(
    'robocopy',
    [src, dst, '/MIR', '/NFL', '/NDL', '/NJH', '/NP', '/NC', '/NS'],
    { stdio: 'inherit' }
  )
  const code = r.status ?? 1
  if (code >= 8) {
    console.error(`robocopy 失败 (code=${code}): ${src} -> ${dst}`)
    process.exit(code)
  }
  return code
}

// 1) 用临时空目录镜像 dist，清空 dist 中的历史产物
const emptyDir = mkdtempSync(path.join(os.tmpdir(), 'cb-empty-'))
console.log('① 清空 dist ...')
mirror(emptyDir, 'dist')

// 2) 生成可下载的 Windows 同步助手安装包
console.log('② 生成同步助手安装包 ...')
const packageBuild = spawnSync(
  process.execPath,
  [path.join('scripts', 'build-sync-agent-package.mjs')],
  { stdio: 'inherit' }
)
if (packageBuild.status !== 0) process.exit(packageBuild.status ?? 1)

// 3) 执行 Vite 生产构建（输出到默认 dist）
console.log('③ vite build ...')
const build = spawnSync(
  process.execPath,
  [path.join('node_modules', 'vite', 'bin', 'vite.js'), 'build'],
  { stdio: 'inherit' }
)
if (build.status !== 0) process.exit(build.status ?? 1)

// 4) 镜像同步发布目录
console.log('④ 同步 dist -> dist-release ...')
mirror('dist', 'dist-release')

console.log('✅ 构建完成：dist / dist-release 已同步为干净产物')
