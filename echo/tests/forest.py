"""Generate two editable adaptive scores with original, phase-aligned tones."""

from array import array
import json
from math import exp, sin, tau
from pathlib import Path
import sys
import wave


def forest(folder):
    folder.mkdir(parents=True, exist_ok=True)
    rate = 32000
    size = 4 * rate
    names = ['Exploration', 'Alert', 'Battle']
    pcm = array('h')
    for layer in range(3):
        for frame in range(size):
            seconds = frame / rate
            beat = (frame * 2 // rate) % 8
            f = (220, 330, 440, 494, 392, 330, 294, 247)[beat]
            t = seconds % 0.5
            note = sin(tau * f * t) * exp(-6 * t)
            bass = sin(tau * 110 * seconds)
            pulse = sin(tau * 660 * seconds) * exp(-18 * (seconds % 0.25))
            pcm.append(int(9500 * note + (2800 + layer * 1800) * bass + layer * 2800 * pulse))
    if sys.byteorder == 'big':
        pcm.byteswap()
    with wave.open(str(folder / 'Forest.wav'), 'wb') as audio:
        audio.setparams((1, 2, rate, len(pcm), 'NONE', 'not compressed'))
        audio.writeframes(pcm.tobytes())
    samples = [
        dict(id=name, name=name, start=i * size, end=(i + 1) * size, kind='range')
        for i, name in enumerate(names)
    ]
    combat = dict(id='combat', name='InCombat', type='bool', default=False)
    intensity = dict(
        id='intensity',
        name='Intensity',
        type='enum',
        default='calm',
        options=[dict(id=k.lower(), name=k) for k in ['Calm', 'Alert', 'Battle']],
    )
    count = dict(id='passes', name='Passes', type='integer', min=1, max=8, default=3)
    tension = dict(id='tension', name='Tension', type='float', min=0, max=1, default=0.25)

    def play(name, y, sync):
        spec = dict(
            entry=0,
            loopStart=0,
            fade=1600,
            timing='Next bar' if sync else 'Custom cue',
            cues=[dict(id='gate', name='Phrase', frame=2 * rate)],
            cue='gate',
        )
        if sync:
            spec['group'] = 'Forest'
        return dict(id=name, type='play', sample=name, next='choose', music=spec, x=827, y=y)

    a = dict(
        id='forest',
        name='Forest',
        start='choose',
        variables=[combat, intensity, count, tension],
        grid=dict(bpm=120, beats=4, origin=0),
        nodes=[
            dict(id='ctrl', type='input', input='combat', x=0, y=131),
            dict(
                id='choose',
                type='if',
                input='combat',
                op='==',
                value=True,
                yes='set',
                no='Exploration',
                x=288,
                y=109,
            ),
            dict(id='set', type='set', input='intensity', value='battle', next='Battle', x=551, y=0),
            play('Battle', 38, True),
            play('Exploration', 249, True),
        ],
    )
    b = dict(
        id='cues',
        name='Forest · Segments',
        start='choose',
        variables=[intensity, combat, count, tension],
        nodes=[
            dict(id='ctrl', type='input', input='intensity', x=0, y=150),
            dict(
                id='choose',
                type='switch',
                input='intensity',
                x=362,
                y=74,
                default='Exploration',
                cases=[dict(value=k, next=n) for k, n in zip(['calm', 'alert', 'battle'], names)],
            ),
            *[play(n, i * 165, False) for i, n in enumerate(names)],
        ],
    )
    project = dict(
        version=2,
        source='Forest.wav',
        frames=len(pcm),
        sampleRate=rate,
        samples=samples,
        arrangements=[a, b],
    )
    (folder / 'Forest.echoproj').write_text(json.dumps(project, indent=2))


if __name__ == '__main__':
    forest(Path(sys.argv[1]))
