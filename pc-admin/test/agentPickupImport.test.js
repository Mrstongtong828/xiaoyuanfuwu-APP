import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import XLSX from 'xlsx'
import { parsePickupImportMatrix as parseWebImport } from '../src/utils/pickupImport.js'
import { parsePickupImportMatrix as parseAgentImport } from '../scripts/cainiao-sync/pickupImport.js'

test('portable agent parser matches the web parser for a station export', () => {
  const currentDir = path.dirname(fileURLToPath(import.meta.url))
  const workbook = XLSX.readFile(path.join(currentDir, '..', 'test-data', '20260728-20260803(1).xls'), {
    cellDates: true,
  })
  const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], {
    header: 1,
    defval: '',
    raw: false,
  })

  assert.deepEqual(parseAgentImport(matrix), parseWebImport(matrix))
})
