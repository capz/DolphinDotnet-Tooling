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
static BankPlayer *player;
API(open_bank) int open_bank(uint8_t *bytes, unsigned length, int index) {
  free(player);
  player = NULL;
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
  return player != NULL;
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
  default:
    return 0;
  }
}
API(render) unsigned render(uint8_t *out, unsigned frames) {
  return player ? sb_render(player, out, frames) : 0;
}
