/* Match the AnimalTown native image. libogc2 startup expects the frame
   boundaries from the CRT even when the program doesn't unwind. */
SECTIONS {
  /DISCARD/ : {
    *(EXCLUDE_FILE (*crtbegin.o *crtend.o) .eh_frame)
    *(.eh_frame.* .eh_frame_hdr .eh_frame_entry .eh_frame_entry.*)
  }
}
