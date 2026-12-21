#!/bin/bash
# libogc2 container, current directory contains model.dndmodel.
set -eu
export PATH="$DEVKITPPC/bin:$PATH"
test -s exi-overlay/libogc.a || { echo "Copy the SDK build/exi-overlay directory into the build folder first." >&2; exit 1; }
flags=(-DGEKKO -mogc -mcpu=750 -meabi -mhard-float -O2 -ffunction-sections -fdata-sections
       -fno-asynchronous-unwind-tables -fno-unwind-tables -fno-strict-aliasing -DDND_GAMECUBE_STORAGE -DDND_NO_AUTONETWORK
       -I/sdk/include -I"$DEVKITPRO/libogc2/gamecube/include")
for name in model model_animation model_graphics model_transform graphics_gx graphics_device draw_resources performance; do
    powerpc-eabi-gcc "${flags[@]}" -c "/sdk/source/$name.c" -o "$name.o"
done
powerpc-eabi-gcc "${flags[@]}" -c /ref/reference.c -o reference.o
powerpc-eabi-objcopy -I binary -O elf32-powerpc -B powerpc model.dndmodel model_data.o
powerpc-eabi-gcc "${flags[@]}" -Wl,--gc-sections,--no-eh-frame-hdr -T /ref/frames.ld -T "$DEVKITPPC/powerpc-eabi/lib/ogc.ld" \
    *.o -Lexi-overlay -L"$DEVKITPRO/libogc2/gamecube/lib" -logc -lm -o reference.elf
elf2dol reference.elf reference.dol
