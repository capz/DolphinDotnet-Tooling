"""Measure two matched, unmodified 640 x 480 PNGs. Lower MAE is better."""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion, binary_fill_holes


def pixels(path):
    frame = np.array(Image.open(path), dtype=np.int16)[:, :, :3]
    if frame.shape != (480, 640, 3):
        raise ValueError(f'Expected a 640 x 480 RGB image in {path}')
    return frame


def body(frame):
    if not (frame[-1, -1] == frame[0, 0]).all():
        raise ValueError('Check that the entire render window is visible')
    mask = (frame != frame[0, 0]).any(axis=2)
    mask[-128:, :128] = False  # The editor's orientation widget.
    return binary_fill_holes(mask)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dolphin', type=Path)
    parser.add_argument('editor', type=Path)
    parser.add_argument('--studio', type=Path, help='Same framing, original Studio lighting')
    args = parser.parse_args()
    reference, preview = pixels(args.dolphin), pixels(args.editor)
    r, p = body(reference), body(preview)
    interior = binary_erosion(r, iterations=2)
    if not interior.any() or not p.any():
        raise ValueError('Missing model pixels')
    print(f'{args.dolphin.name}   IoU {(r & p).sum() / (r | p).sum():.2%}   interior {interior.sum()} px')
    for label, frame in [('Preview', preview), ('Studio', pixels(args.studio) if args.studio else None)]:
        if frame is None:
            continue
        diff = np.abs(reference - frame)[interior]
        print(f'{label}   MAE {diff.mean():.3f}   p95 {np.percentile(diff, 95):.0f}   max {diff.max()}')
