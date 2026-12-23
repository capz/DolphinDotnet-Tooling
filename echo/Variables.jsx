import React, { useState } from 'react'
import {
  DotsSixVertical,
  Hash,
  ListBullets,
  Plus,
  SlidersHorizontal,
  ToggleRight,
  Trash,
  WaveSine,
  X,
} from '@phosphor-icons/react'
import { Button, LiveNumber, LiveToggle, Pick } from './Controls.jsx'
import { accepts, changeDefinition, numeric, types, uses } from './adaptive.js'
import { byId, uid, unique } from './model.js'

export function Value({ v, value, onChange, label, live = false, count }) {
  if (v.type === 'bool')
    return live ? (
      <LiveToggle name={label} value={value} onChange={onChange} />
    ) : (
      <Pick
        label={label}
        value={String(value)}
        options={['true', 'false']}
        onChange={(x) => onChange(x === 'true')}
      />
    )
  if (v.type === 'enum') {
    if (live && v.options.length <= 5)
      return (
        <div className="radio-options" role="radiogroup" aria-label={label}>
          {v.options.map((o) => (
            <label key={o.id}>
              <input
                type="radio"
                name={'preview-' + v.id}
                checked={value === o.id}
                onChange={() => onChange(o.id)}
              />
              {o.name}
            </label>
          ))}
        </div>
      )
    return (
      <Pick
        label={label}
        options={v.options.map((o) => [o.id, o.name])}
        value={value}
        onChange={onChange}
        empty={byId(v.options, value) ? undefined : 'Choose option'}
      />
    )
  }
  if (live)
    return (
      <div className="row">
        {v.min != null && v.max != null && v.min < v.max && (
          <input
            type="range"
            className="grow"
            min={v.min}
            max={v.max}
            step={v.type === 'integer' ? 1 : 'any'}
            aria-label={label + ' slider'}
            value={value}
            onChange={(e) => onChange(+e.target.value)}
          />
        )}
        <LiveNumber
          name={label}
          value={value}
          onChange={onChange}
          count={count}
          validate={(x) => accepts(v, x)}
        />
      </div>
    )
  return (
    <input
      type="number"
      step={v.type === 'integer' ? 1 : 'any'}
      aria-label={label}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : +e.target.value)}
    />
  )
}

export function variableIcon(v) {
  const Icon = { bool: ToggleRight, enum: ListBullets, float: WaveSine }[v.type] || Hash
  return <Icon className={v.type === 'bool' ? 'amber' : 'blue'} />
}

export function VariableTray({ m, select, selected, remove }) {
  return (
    <div className="variable-tray">
      <div className="row traytitle">
        <h3>Arrangement variables</h3>
        <button className="textbtn" disabled={!m.flow} aria-label="New variable" onClick={() => select('')}>
          <Plus />
          <span>New variable</span>
        </button>
      </div>
      <div className="variable-list">
        {!m.flow?.variables.length && <small>No variables yet. Use + to add one.</small>}
        {m.flow?.variables.map((v) => (
          <div
            key={v.id}
            className={'row variable-item' + (selected === v.id ? ' selected' : '')}
            draggable
            onDragStart={(e) => e.dataTransfer.setData('variable', v.id)}
          >
            <button
              className="grow"
              title={'Edit ' + v.name + ' · Drag to create a variable block'}
              onClick={() => select(v.id)}
            >
              <DotsSixVertical />
              {variableIcon(v)}
              <strong>{v.name}</strong>
              <small>{types[v.type]}</small>
            </button>
            <Button tip={'Delete ' + v.name} onClick={() => remove(v)}>
              <Trash />
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}

export function VariableEditor({ m, existing, close, remove }) {
  const [v, set] = useState(
    () => existing || { id: uid(), name: unique('Variable', m.flow.variables), type: 'bool', default: false },
  )
  const [error, fail] = useState('')
  const patch = (props) => set({ ...v, ...props })
  const refs = uses(m.flow, v.id)
  function changeType(type) {
    const first = { id: uid(), name: 'Option 1' }
    set({
      id: v.id,
      name: v.name,
      description: v.description,
      type,
      default: type === 'bool' ? false : type === 'enum' ? first.id : 0,
      ...(type === 'enum' ? { options: [first] } : {}),
    })
  }
  function submit(e) {
    e.preventDefault()
    const saved = { ...v, name: v.name.trim(), description: v.description?.trim() || undefined }
    if (v.options) saved.options = v.options.map((o) => ({ ...o, name: o.name.trim() }))
    try {
      m.editFlow((a) => changeDefinition(a, v.id, saved))
      close()
    } catch (e) {
      fail(e.message)
    }
  }
  return (
    <form onSubmit={submit}>
      <div className="sidehead">
        <SlidersHorizontal className="accent" />
        {existing ? 'Edit variable' : 'New variable'}
        {existing && (
          <Button tip="Delete variable" onClick={() => remove(v)}>
            <Trash />
          </Button>
        )}
      </div>
      <section>
        <label>Name</label>
        <input
          aria-label="Variable name"
          value={v.name}
          maxLength={63}
          onChange={(e) => patch({ name: e.target.value })}
        />
        <label>Type</label>
        <Pick
          label="Variable type"
          options={Object.entries(types).filter(([id]) => id !== 'number' || existing?.type === 'number')}
          value={v.type}
          onChange={changeType}
        />
        {v.type === 'enum' && (
          <>
            <div className="row spread">
              Options
              <Button
                tip="Add option"
                onClick={() =>
                  patch({ options: [...v.options, { id: uid(), name: unique('Option', v.options) }] })
                }
              >
                <Plus />
              </Button>
            </div>
            {v.options.map((o, i) => (
              <div className="row" key={o.id}>
                <input
                  className="grow"
                  aria-label={'Option ' + (i + 1)}
                  value={o.name}
                  maxLength={63}
                  onChange={(e) =>
                    patch({ options: v.options.map((x) => (x === o ? { ...o, name: e.target.value } : x)) })
                  }
                />
                <Button
                  tip={'Remove ' + o.name}
                  onClick={() => patch({ options: v.options.filter((x) => x !== o) })}
                >
                  <X />
                </Button>
              </div>
            ))}
          </>
        )}
        {numeric(v) && (
          <div className="pair">
            {['min', 'max'].map((k) => (
              <div key={k}>
                <label>{k === 'min' ? 'Minimum' : 'Maximum'}</label>
                <input
                  type="number"
                  step="any"
                  placeholder="Optional"
                  aria-label={k}
                  value={v[k] ?? ''}
                  onChange={(e) => patch({ [k]: e.target.value === '' ? undefined : +e.target.value })}
                />
              </div>
            ))}
          </div>
        )}
        <label>Default</label>
        <Value
          v={v}
          label={'Default ' + v.name}
          value={v.default}
          onChange={(value) => patch({ default: value })}
        />
        {existing && (
          <>
            <label>Live preview</label>
            <Value
              v={existing}
              live
              count={m.countIds.has(v.id)}
              label={'Preview ' + existing.name}
              value={m.values.get(v.id)}
              onChange={(x) => m.setLive(v.id, x)}
            />
            <small>
              {refs.length
                ? 'Used by ' + refs.map((n) => m.flow.nodes.indexOf(n) + 1 + ' · ' + n.type).join(', ')
                : 'No connected blocks'}
            </small>
          </>
        )}
        <label>Description</label>
        <input
          aria-label="Description"
          placeholder="Optional"
          maxLength={63}
          value={v.description || ''}
          onChange={(e) => patch({ description: e.target.value })}
        />
        {existing && (
          <details>
            <summary>Runtime IDs</summary>
            <small>Variable · {v.id}</small>
            {existing.options?.map((o) => (
              <small key={o.id}>
                {o.name} · {o.id}
              </small>
            ))}
          </details>
        )}
        {error && <div role="alert">{error}</div>}
        <div className="row">
          <button className="primary">{existing ? 'Apply changes' : 'Create variable'}</button>
          <button type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </section>
    </form>
  )
}
