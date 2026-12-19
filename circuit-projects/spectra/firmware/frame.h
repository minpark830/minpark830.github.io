#pragma once
#include "animations.h"
#include <string.h>

enum { LANES = 8, WIDTH = 16, WORDS = WIDTH * 24 / 4 };

/* Palette indices are stored in row order. The PIO consumes the least
   significant byte first. GP15 drives row 0, GP8 drives row 7. */
static void encode(uint32_t words[WORDS], unsigned mode, unsigned frame) {
    const uint8_t *pixels = animation[mode][frame];
    memset(words, 0, WORDS * sizeof(*words));
    for (unsigned x=0; x<WIDTH; ++x) {
        for (unsigned bit=0; bit<24; ++bit) {
            uint32_t mask = 0;
            for (unsigned row=0; row<LANES; ++row) {
                uint8_t v = grb[pixels[row*WIDTH+x]][bit/8];
                mask |= ((v >> (7-bit%8)) & 1u) << (7-row);
            }
            words[6*x+bit/4] |= mask << (8*(bit%4));
        }
    }
}
