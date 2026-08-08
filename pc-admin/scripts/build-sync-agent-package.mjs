import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const sourceDir = path.join(projectRoot, 'scripts', 'cainiao-sync')
const stagingRoot = mkdtempSync(path.join(os.tmpdir(), 'cainiao-sync-agent-'))
const stagingDir = path.join(stagingRoot, 'cainiao-sync-agent')
const outputDir = path.join(projectRoot, 'public', 'downloads')
const outputPath = path.join(outputDir, 'cainiao-sync-agent.zip')

const packageFiles = [
  'sync.mjs',
  'parcel-query.mjs',
  'parcel-enrichment.mjs',
  'agent-config.mjs',
  'request-signing.mjs',
  'configure-schedule.ps1',
  'pickupImport.js',
  'package.json',
  'package-lock.json',
  'config.json',
  'install-agent.cmd',
  'install-agent.ps1',
  'start-agent.bat',
  'uninstall-agent.cmd',
  'uninstall-agent.ps1',
  'README.md',
]

mkdirSync(stagingDir, { recursive: true })
mkdirSync(outputDir, { recursive: true })
for (const file of packageFiles) {
  copyFileSync(path.join(sourceDir, file), path.join(stagingDir, file))
}
rmSync(outputPath, { force: true })

const escapePowerShell = (value) => value.replace(/'/g, "''")
const command = [
  `Compress-Archive -Path '${escapePowerShell(path.join(stagingDir, '*'))}'`,
  `-DestinationPath '${escapePowerShell(outputPath)}'`,
  '-CompressionLevel Optimal -Force',
].join(' ')
const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', command], { stdio: 'inherit' })
rmSync(stagingRoot, { recursive: true, force: true })

if (result.status !== 0) process.exit(result.status ?? 1)
console.log(`Sync agent package: ${outputPath}`)
