// Keep a fixed-size wordmark centered on the entire header, rather than in
// the variable-width gap between the file name and the action buttons.
export function wordmarkFilenameWidth({ logoLeft, logoRight, filenameLeft, actionWidth, contentRight }) {
  const clearance = 12
  const minimumFilename = 112
  const available = Math.floor(logoLeft - clearance - filenameLeft)
  if (available < minimumFilename || contentRight - actionWidth < logoRight + clearance) return null
  return available
}
