import React from 'react'
import { Button, Field, Pick } from './Controls.jsx'
import { numeric } from './adaptive.js'
import { arithmeticOps, byId } from './model.js'

const operators = {
  '+': ['+', 'Add'],
  '-': ['−', 'Subtract'],
  '*': ['×', 'Multiply'],
  '/': ['÷', 'Divide'],
}

export function Arithmetic({ node, variables, update, inline = false }) {
  const target = byId(variables, node.input)?.name ?? 'Choose variable'
  const operand = node.rhs
    ? (byId(variables, node.rhs)?.name ?? 'Missing variable')
    : node.value < 0
      ? '(−' + -node.value + ')'
      : (node.value ?? '…')
  const [symbol, name] = operators[node.op]
  const expression = target + ' = ' + target + ' ' + symbol + ' ' + operand
  const picker = (
    <div className="seg operators" role="group" aria-label="Operator">
      {arithmeticOps.map((op) => (
        <Button
          key={op}
          tip={operators[op][1]}
          aria-pressed={op === node.op}
          className={op === node.op ? 'chosen' : ''}
          onClick={() => {
            if (op !== node.op) update({ op })
          }}
        >
          {operators[op][0]}
        </Button>
      ))}
    </div>
  )
  const fixed = (
    <Field
      label="Fixed value"
      type="number"
      step="any"
      value={node.value}
      onChange={(value) => update({ value })}
    />
  )
  if (inline)
    return (
      <div className="arithmetic-body" onPointerDown={(e) => e.stopPropagation()}>
        <div className="row">
          <label>A</label>
          <span title={target}>{target}</span>
        </div>
        <div className="row">
          <label>Y</label>
          {node.rhs ? <span title={operand}>{operand}</span> : fixed}
        </div>
        {picker}
        <span className="accent" title={expression}>
          {expression}
        </span>
      </div>
    )
  const choices = variables.filter(numeric).map((v) => [v.id, v.name])
  return (
    <>
      <label>Target variable</label>
      <Pick
        label="Target variable"
        value={node.input}
        options={choices}
        empty="Choose variable"
        onChange={(input) => update({ input })}
      />
      {!choices.length && <small>Create an Integer or Float in Arrangement variables.</small>}
      <div className="row spread">
        <label>Operator</label>
        <span className="accent">{name}</span>
      </div>
      {picker}
      <label>Operand</label>
      <Pick
        label="Operand"
        value={node.rhs}
        options={choices}
        empty="Fixed value"
        onChange={(rhs) => update({ rhs })}
      />
      {node.rhs ? <span className="accent">{expression}</span> : fixed}
    </>
  )
}
