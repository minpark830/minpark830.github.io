#pragma once
#include <stdbool.h>
#include "animations.h"

// SW1 closes to ground. GPIO readback, low bits first: GP0 B, GP1 A, GP2 push.
enum { BUTTON = 4, DEBOUNCE_US = 15000 };
typedef struct {
    unsigned mode, speed, frame, previous;
    int quarters;
    bool raw_down, down;
    uint32_t edge_us, frame_us;
} Dial;

static Dial dial_init(unsigned pins, uint32_t now) {
    return (Dial){ .frame=26, .speed=4, .previous=pins & 3u, .frame_us=now };
}

// Call frequently even when the animation is paused. Subtraction of unsigned
// timestamps keeps both intervals valid across the RP2040 microsecond wrap.
static void dial_sample(Dial *d, unsigned pins, uint32_t now) {
    bool pressed = !(pins & BUTTON);
    if (pressed != d->raw_down) {
        d->raw_down = pressed;
        d->edge_us = now;
    }
    if (pressed != d->down && now - d->edge_us >= DEBOUNCE_US) {
        d->down = pressed;
        if (pressed) {
            d->mode = (d->mode + 1) % MODE_COUNT;
            d->frame = 0;
            d->frame_us = now;
        }
    }

    // A leads B clockwise: 00 -> 10 -> 11 -> 01 -> 00. Reverse transitions
    // cancel contact bounce. A two-bit jump invalidates the partial turn.
    static const int8_t delta[16] = {
         0,-1, 1, 0,   1, 0, 0,-1,
        -1, 0, 0, 1,   0, 1,-1, 0
    };
    unsigned ab = pins & 3u;
    if ((ab ^ d->previous) == 3) d->quarters = 0;
    else d->quarters += delta[4*d->previous + ab];
    d->previous = ab;
    if (d->quarters == 4 || d->quarters == -4) {
        // One detent changes the playback rate by 0.25x. Clamp at
        // both ends so a fast turn cannot wrap from full speed to stop.
        unsigned old = d->speed;
        if (d->quarters > 0 && old < MAX_SPEED) d->speed++;
        if (d->quarters < 0 && old > 0) d->speed--;
        if (!old) d->frame_us = now;
        d->quarters = 0;
    }
    uint32_t period = interval_us[d->speed];
    if (period && now - d->frame_us >= period) {
        d->frame = (d->frame+1) % FRAME_COUNT;
        d->frame_us = now;
    }
}
