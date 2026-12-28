import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDxFromCq } from './ft8AutoSeq.ts'

test('plain CQ keeps the callsign and grid', () => {
  assert.deepEqual(parseDxFromCq('CQ K1ABC FN42'), { call: 'K1ABC', grid: 'FN42' })
  assert.deepEqual(parseDxFromCq('cq k1abc fn42'), { call: 'K1ABC', grid: 'FN42' })
})

test('CQ DX is a modifier, not the callsign', () => {
  assert.deepEqual(parseDxFromCq('CQ DX K1ABC FN42'), { call: 'K1ABC', grid: 'FN42' })
})

test('letter and numeric CQ modifiers are not stored as the callsign', () => {
  assert.deepEqual(parseDxFromCq('CQ JA JH1ABC PM95'), { call: 'JH1ABC', grid: 'PM95' })
  assert.deepEqual(parseDxFromCq('CQ 075 K1ABC FN42'), { call: 'K1ABC', grid: 'FN42' })
  assert.deepEqual(parseDxFromCq('CQ POTA K1ABC FN42'), { call: 'K1ABC', grid: 'FN42' })
})

test('a modifier with no following call stays the only token', () => {
  assert.deepEqual(parseDxFromCq('CQ DX'), { call: 'DX', grid: '' })
  assert.equal(parseDxFromCq('CQ'), null)
})
