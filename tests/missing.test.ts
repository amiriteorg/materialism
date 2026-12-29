import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MISSING, isMissing } from '../src/core/missing.ts'

test('a file of the program that did not come is told from everything else that can go wrong', () => {
  for (const said of [
    'Failed to fetch dynamically imported module: https://materialism.app/assets/STLLoader-CQ2b.js',
    'OpenPBR energy table loading failed: Failed to fetch dynamically imported module: https://materialism.app/assets/openPbrEnergyLut-COAo.js',
    'error loading dynamically imported module: https://materialism.app/assets/STLLoader-CQ2b.js',
    'Importing a module script failed.',
    'Failed to load Material Graph compiler/runtime.',
    MISSING,
  ])
    assert.ok(isMissing(new Error(said)) && isMissing(said), said)
  // MuTracer has words of its own, and the browser's behind them
  assert.ok(isMissing(new Error('Failed to load the WebGPU caustics renderer.', { cause: new Error('Importing a module script failed.') })))
  for (const said of ['WebGL 2.0 is required', 'This is not a Materialism project, or it is damaged.', 'GPU device was lost', 'Failed to fetch'])
    assert.ok(!isMissing(new Error(said, { cause: new Error('Something else') })), said)
  for (const nothing of [undefined, null, '']) assert.ok(!isMissing(nothing))
})
