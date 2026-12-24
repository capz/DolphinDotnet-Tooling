import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { wordmarkFilenameWidth } from '../src/wordmarkLayout.js'

test('reserves the centered wordmark and leaves the filename room to truncate', () => {
  assert.equal(wordmarkFilenameWidth({
    logoLeft: 724, logoRight: 876, filenameLeft: 390, actionWidth: 350, contentRight: 1580,
  }), 322)
})

test('hides the mark when the menus and filename leave insufficient room', () => {
  assert.equal(wordmarkFilenameWidth({
    logoLeft: 404, logoRight: 556, filenameLeft: 340, actionWidth: 300, contentRight: 940,
  }), null)
})

test('hides the mark when right-side actions would overlap it', () => {
  assert.equal(wordmarkFilenameWidth({
    logoLeft: 524, logoRight: 676, filenameLeft: 300, actionWidth: 520, contentRight: 1180,
  }), null)
})

test('requires a 12 px clearance on both sides, including exact boundary', () => {
  const geometry = { logoLeft: 500, logoRight: 652, filenameLeft: 376, actionWidth: 300, contentRight: 964 }
  assert.equal(wordmarkFilenameWidth(geometry), 112)
  assert.equal(wordmarkFilenameWidth({ ...geometry, filenameLeft: 377 }), null)
  assert.equal(wordmarkFilenameWidth({ ...geometry, contentRight: 963 }), null)
})

// The approved source artwork is deliberately kept byte-for-byte unchanged.
test('ships the approved wordmark artwork rather than a redrawn approximation', () => {
  const asset = readFileSync(new URL('../src/dolphindotnet-wordmark.webp', import.meta.url))
  assert.equal(createHash('sha256').update(asset).digest('hex'), 'ce2b65e4b5b0b66f1512dd5196e93ae34de9b36e7acb1fc4ae64beda490873a4')
})
