#pragma once
#include <stdbool.h>
#include <stdint.h>

// SW1 closes to ground. GPIO readback, low bits first: GP0 B, GP1 A, GP2 push.
enum { BUTTON = 4, FRAME_US = 90000, DEBOUNCE_US = 15000 };
typedef struct {
    unsigned frame, previous;
    int quarters;
    bool raw_down, down, playing;
    uint32_t edge_us, frame_us;
} Dial;

static Dial dial_init(unsigned pins) {
    return (Dial){ .frame=26, .previous=pins & 3u };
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
            d->playing = !d->playing;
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
        d->playing = false;
        d->frame = (d->frame + (d->quarters > 0 ? 1 : 63)) % 64;
        d->quarters = 0;
    }
    if (d->playing && now - d->frame_us >= FRAME_US) {
        d->frame = (d->frame+1) % 64;
        d->frame_us = now;
    }
}
