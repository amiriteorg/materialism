import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MISSING, isMissing } from '../src/core/missing.ts'

test('a file of the program that did not come is told from everything else that can go wrong', () => {
  for (const said of [
    'Failed to fetch dynamically imported module: https://materialism.app/assets/STLLoader-CQ2b.js',
    'OpenPBR energy table loading failed: Failed to fetch dynamically imported module: https://materialism.app/assets/openPbrEnergyLut-COAo.js',
    'error loading dynamically imported module: https://materialism.app/assets/STLLoader-CQ2b.js',
    'Importing a module script failed.',
    MISSING,
  ])
    assert.ok(isMissing(said), said)
  for (const said of ['WebGL 2.0 is required', 'This is not a Materialism project, or it is damaged.', 'GPU device was lost', 'Failed to fetch'])
    assert.ok(!isMissing(said), said)
})
