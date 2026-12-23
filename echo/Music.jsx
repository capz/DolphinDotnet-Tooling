import React from 'react'
import { Plus, X } from '@phosphor-icons/react'
import { Field, Pick, Toggle, Button } from './Controls.jsx'
import { uid, unique } from './model.js'
import { timings } from './adaptive.js'

export function Grid({ m }) {
  const grid = m.flow.grid
  if (!grid)
    return (
      <button
        className="textbtn"
        onClick={() => m.editFlow((a) => (a.grid = { bpm: 120, beats: 4, origin: 0 }))}
      >
        <Plus />
        Add tempo grid
      </button>
    )
  return (
    <>
      <h3>Arrangement tempo grid</h3>
      {Object.entries({ bpm: 'BPM', beats: 'Beats per bar', origin: 'Origin (frames)' }).map(([k, label]) => (
        <div className="row spread" key={k}>
          <label>{label}</label>
          <Field
            label={label}
            type="number"
            step="any"
            value={grid[k]}
            onChange={(x) => m.editFlow((a) => (a.grid[k] = x))}
          />
        </div>
      ))}
    </>
  )
}

export function Music({ m, sample, update }) {
  const spec = m.n.music
  const mode = !spec ? 'Once' : spec.group != null ? 'Synchronized variant' : 'Looping segment'
  const patch = (props) => update({ music: { ...spec, ...props } })
  function change(next) {
    if (next === 'Once') return update({ music: undefined })
    const loop = m.p.samples.find((s) => s.id === sample.loopId)
    update({
      music: {
        entry: 0,
        loopStart: loop ? loop.start - sample.start : 0,
        loopEnd: loop ? loop.end - sample.start : undefined,
        timing: 'Immediate',
        fade: 0,
        cues: [],
        ...spec,
        group:
          next === 'Synchronized variant'
            ? m.flow.nodes.find((n) => n.music?.group)?.music.group || 'Group 1'
            : undefined,
      },
    })
  }
  return (
    <>
      <label>Playback</label>
      <Pick
        label="Playback mode"
        value={mode}
        options={['Once', 'Looping segment', 'Synchronized variant']}
        onChange={change}
      />
      {spec && (
        <>
          {spec.group != null && (
            <>
              <label>Group</label>
              <Field label="Group" value={spec.group} onChange={(group) => patch({ group })} />
            </>
          )}
          <label>Entry offset (frames)</label>
          <Field
            label="Entry offset"
            type="number"
            value={spec.entry}
            onChange={(entry) => patch({ entry })}
          />
          <label>Loop from entry (frames)</label>
          <div className="pair">
            <Field
              label="Loop start"
              type="number"
              value={spec.loopStart}
              onChange={(loopStart) => patch({ loopStart })}
            />
            <Field
              label="Loop end"
              type="number"
              value={spec.loopEnd ?? sample.end - sample.start - spec.entry}
              onChange={(loopEnd) => patch({ loopEnd })}
            />
          </div>
          {sample.loopId && (
            <div className="row spread">
              Override linked loop
              <Toggle
                label="Override linked loop"
                value={spec.override}
                onChange={(override) => patch({ override })}
              />
            </div>
          )}
          <label>Timing</label>
          <Pick
            label="Timing"
            value={spec.timing}
            options={timings}
            onChange={(timing) => patch({ timing })}
          />
          <label>Blend</label>
          <Pick
            label="Blend"
            value={spec.fade ? 'Crossfade' : 'Hard switch'}
            options={['Hard switch', 'Crossfade']}
            onChange={(mode) =>
              patch({
                fade:
                  mode === 'Crossfade'
                    ? Math.min(Math.round(m.audio.rate * 0.05), sample.end - sample.start)
                    : 0,
              })
            }
          />
          {!!spec.fade && (
            <>
              <label>Fade (frames)</label>
              <Field
                label="Fade frames"
                type="number"
                value={spec.fade}
                onChange={(fade) => patch({ fade })}
              />
            </>
          )}
          {spec.timing === 'Custom cue' && (
            <>
              <label>Transition cue</label>
              <Pick
                label="Transition cue"
                value={spec.cue}
                options={spec.cues.map((c) => [c.id, c.name])}
                empty="Select cue"
                onChange={(cue) => patch({ cue })}
              />
            </>
          )}
          <details className="music-details" open={spec.timing !== 'Immediate'}>
            <summary>Edit tempo grid and cues</summary>
            <Grid m={m} />
            <div className="row spread">
              Cues from entry (frames)
              <Button
                tip="Add cue"
                onClick={() => {
                  const c = { id: uid(), name: unique('Exit', spec.cues), frame: spec.loopStart }
                  patch({ cues: [...spec.cues, c], cue: spec.cue || c.id })
                }}
              >
                <Plus />
              </Button>
            </div>
            {spec.cues.map((c, i) => {
              const change = (props) =>
                patch({ cues: spec.cues.map((x) => (x === c ? { ...x, ...props } : x)) })
              return (
                <div className="row" key={c.id}>
                  <Field label={'Cue name ' + i} value={c.name} onChange={(name) => change({ name })} />
                  <Field
                    label={'Cue frame ' + i}
                    type="number"
                    value={c.frame}
                    onChange={(frame) => change({ frame })}
                  />
                  <Button
                    tip="Remove cue"
                    onClick={() =>
                      patch({
                        cues: spec.cues.filter((x) => x !== c),
                        cue: c.id === spec.cue ? undefined : spec.cue,
                      })
                    }
                  >
                    <X />
                  </Button>
                </div>
              )
            })}
          </details>
          <small>When a value changes, follow the decision path at the next eligible frame.</small>
        </>
      )}
    </>
  )
}
