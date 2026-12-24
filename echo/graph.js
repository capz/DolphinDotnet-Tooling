// Use the same dimensions for block layout, wire ends, zoom and bank import.
export function size(node) {
  switch (node.type) {
    case 'loop': {
      const inputs = Number(node.iterations?.variable != null) + Number(!!node.exitIf)
      return [202, 130 + 47 * inputs]
    }
    case 'input':
      return [204, 94]
    case 'arithmetic':
      return [224, 248]
    case 'set':
      return [192, 166]
    case 'if':
      return node.rhs ? [202, 223] : [182, 176]
    case 'switch':
      return [188, 136 + 41 * node.cases.length]
    case 'play':
      return [152, 87]
    case 'endPass':
      if (node.breakMode === 'If') return [216, 179]
      if (node.breakMode === 'Always') return [216, 88]
      return [116, 76]
    case 'end':
      return [97, 42]
  }
}

export function outputY(node, index) {
  switch (node.type) {
    case 'loop':
      return size(node)[1] - (index ? 25 : 64)
    case 'if':
      return size(node)[1] - (index ? 22 : 58)
    case 'switch':
      return 111 + 41 * index
    case 'endPass':
      return size(node)[1] - 24
    case 'arithmetic':
      return 224
    case 'set':
      return 141
    case 'play':
      return 44
  }
}

// Only banks omit authored coordinates. Leave existing project layouts intact.
export function positionBankNodes(nodes) {
  let y = 45
  for (let i = 0; i < nodes.length; i += 5) {
    const row = nodes.slice(i, i + 5)
    const spacing = Math.max(230, ...row.map((node) => size(node)[0] + 26))
    row.forEach((node, column) => Object.assign(node, { x: 36 + column * spacing, y }))
    y += Math.max(185, ...row.map((node) => size(node)[1])) + 33
  }
}
