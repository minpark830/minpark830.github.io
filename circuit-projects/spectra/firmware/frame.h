#pragma once
#include <math.h>
#include <stdint.h>
#include <string.h>

enum { LANES = 8, WIDTH = 16, WORDS = WIDTH * 24 / 4 };
/* Green, red, blue in wire order. Limit each channel to 24/255. */
static const uint8_t grb[LANES][3] = {
    {1,24,0}, {4,24,0}, {13,24,0}, {24,3,5},
    {24,0,17}, {18,0,24}, {7,0,24}, {1,2,24}
};

static int height(unsigned x, unsigned frame) {
    double t = frame * 3.141592653589793 / 32.;
    return (int)floor(5. + 1.9*sin(x*.86-t) + 1.2*sin(x*.49+2*t) + .9*cos(x*1.76-3*t));
}

/* The PIO consumes the least significant byte first. GP15 drives row 0. */
static void encode(uint32_t words[WORDS], unsigned frame) {
    memset(words, 0, WORDS * sizeof(*words));
    for (unsigned x=0; x<WIDTH; ++x) {
        unsigned h = height(x, frame);
        for (unsigned bit=0; bit<24; ++bit) {
            uint32_t mask = 0;
            for (unsigned lane=0; lane<h; ++lane)
                mask |= ((grb[7-lane][bit/8] >> (7-bit%8)) & 1u) << lane;
            words[6*x+bit/4] |= mask << (8*(bit%4));
        }
    }
}
