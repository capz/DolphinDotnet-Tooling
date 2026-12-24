/* Same parsers, predictor arithmetic, loop boundaries and arrangement VM as
 * the target. Each preview or import owns its WebAssembly instance. */
#include "dnd_audio_codec.h"
#include <limits.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
static unsigned le32(const uint8_t *p) {
  return p[0] | (unsigned)p[1] << 8 | (unsigned)p[2] << 16 |
         (unsigned)p[3] << 24;
}
#include "audio_formats.inc"

#include "audio_bank.inc"
#define API(name) __attribute__((export_name(#name)))
API(reserve) void *reserve(unsigned length) { return malloc(length); }
static DndAudioSource source;
static unsigned metadata[6];
API(parse)
unsigned *parse(const uint8_t *p, unsigned length, const uint8_t *q,
                unsigned extra, unsigned format, unsigned entry) {
  free(source.span);
  memset(&source, 0, sizeof(source));
  AudioView header = {p, length, 0}, body = {q, extra, 0};
  if (!ac_parse(&source, &header, &body, format, entry, 8 * 1024 * 1024))
    return NULL;
  metadata[0] = source.rate;
  metadata[1] = source.channels;
  metadata[2] = source.samples;
  metadata[3] = source.has_loop;
  metadata[4] = source.loop_start;
  metadata[5] = source.loop_end;
  return metadata;
}
API(decode) unsigned decode(uint8_t *out) {
  DndAudioDecoder d;
  dnd_audio_decoder_init(&d, &source, false);
  return dnd_audio_decode(&d, out, source.samples);
}

static SoundBankData *bank;
static BankPlayer *player, *spare;
API(open_bank) int open_bank(uint8_t *bytes, unsigned length, int index) {
  free(player);
  free(spare);
  player = spare = NULL;
  sb_free(bank);
  bank = sb_parse(bytes, length, 16 * 1024 * 1024);
  if (!bank)
    return 0;
  DndAudioDecoder d;
  dnd_audio_decoder_init(&d, &bank->adx, false);
  int status;
  do {
    status = sb_validate_step(bank, &d);
  } while (!status);
  if (status < 0)
    return 0;
  if (index < 0)
    return 1;
  player = sb_player(bank, (unsigned)index, true);
  if (bank->pcm)
    spare = sb_player(bank, (unsigned)index, true);
  return player && (!bank->pcm || spare);
}
API(set_input) int set_input(unsigned id, unsigned type, float value) {
  return sb_set(player, id, type, value);
}
API(input_value) float input_value(unsigned id) {
  return player && id < sb_word(player->graph, 5) ? player->values[id] : 0;
}
API(info) unsigned info(unsigned kind) {
  if (!player)
    return 0;
  switch (kind) {
  case 0:
    return player->current;
  case 1:
    return player->position;
  case 2:
    return player->serial;
  case 3:
    return player->last_node - player->first;
  case 4:
    return player->top ? player->top - 1 - player->first : UINT_MAX;
  case 5:
    return player->top
               ? player->loops[player->top - 1 - player->first].completed
               : 0;
  case 6:
    return player->top ? sb_limit(player, player->top - 1) : -1;
  case 7:
    if (player->top)
      player->loops[player->top - 1 - player->first].exit = 1;
    return 0;
  case 8:
    return player->pending ? player->pending - player->first : 0;
  case 9:
    return player->pending ? player->due - player->clock : 0;
  case 10:
    return player->error;
  case 11:
    return player->active.start;
  case 12:
    return player->active.end;
  default:
    return 0;
  }
}
API(render) unsigned render(uint8_t *out, unsigned frames) {
  return player ? sb_render(player, out, frames) : 0;
}

// Echo previews decoded PCM. Rebuild a seek on a spare player so even a
// failed jump leaves the audible player's cursor and control state intact.
API(swap_preview) void swap_preview(int reset) {
  BankPlayer *tmp = player;
  player = spare;
  spare = tmp;
  if (reset) {
    sb_rewind(player);
    sb_defaults(player);
  }
}

// Resolve the next audible frame without consuming it (including on pause).
static bool prepare_frame(BankPlayer *s, unsigned *fuel) {
  BankStream *v = &s->active;
  if (v->position == v->end) {
    if (s->music)
      v->position = v->repeat;
    else if (!sb_advance(s, fuel))
      return false;
  }
  if (s->music && s->dirty && !s->fade)
    sb_schedule(s, fuel);
  if (s->pending && s->clock >= s->due && !sb_commit(s))
    return false;
  s->position = v->position;
  return true;
}
API(prepare_preview) int prepare_preview(void) {
  unsigned fuel = 4096;
  return prepare_frame(player, &fuel);
}

// No decoder state is needed between PCM frames. Jump across entire spans
// between VM events, including any number of passes of an adaptive loop.
static void skip_pcm(BankStream *v, unsigned n) {
  unsigned rest = v->end - v->position;
  if (n <= rest)
    v->position += n;
  else
    v->position = v->repeat + (n - rest) % (v->end - v->repeat);
}
static int skip_pcm_frames(BankPlayer *s, unsigned frames) {
  unsigned fuel = 4096;
  if (!s || !s->bank->pcm || frames > INT_MAX)
    return -1;
  unsigned left = frames;
  while (left && prepare_frame(s, &fuel)) {
    unsigned n = left;
    if (!s->music && n > s->active.end - s->active.position)
      n = s->active.end - s->active.position;
    if (s->pending && n > s->due - s->clock)
      n = (unsigned)(s->due - s->clock);
    if (s->fade) {
      if (n > s->fade - s->mixed)
        n = s->fade - s->mixed;
      skip_pcm(&s->tail, n);
      s->mixed += n;
      if (s->mixed == s->fade)
        s->fade = 0;
    }
    skip_pcm(&s->active, n);
    s->position = s->active.position;
    s->clock += n;
    left -= n;
  }
  return !fuel || (s->error && s->error != SB_ARITHMETIC_ERROR)
             ? -1
             : (int)(frames - left);
}

API(skip_frames) int skip_frames(unsigned frames) {
  return skip_pcm_frames(player, frames);
}

// Measure only the remaining path after a gesture. The spare owns storage
// for the same graph, so this needs neither allocation nor a history replay.
API(remaining_frames) int remaining_frames(unsigned limit) {
  if (!player || !spare)
    return -1;
  BankLoop *loops = spare->loops;
  volatile float *values = spare->values;
  *spare = *player;
  spare->output.context = spare;
  spare->loops = loops;
  spare->values = values;
  memcpy(loops, player->loops, sb_word(player->graph, 2) * sizeof(*loops));
  for (unsigned i = 0; i < sb_word(player->graph, 5); i++)
    values[i] = player->values[i];
  return skip_pcm_frames(spare, limit);
}

API(scrub_clip) int scrub_clip(unsigned offset) {
  BankPlayer *s = player;
  if (!s || !s->bank->pcm || !s->current || offset >= s->active.end - s->active.start)
    return 0;
  s->position = s->active.position = s->active.start + offset;
  s->fade = 0;
  if (s->pending)
    s->due = sb_boundary(s);
  return 1;
}
