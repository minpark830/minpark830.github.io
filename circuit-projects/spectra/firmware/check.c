#include <assert.h>
#include <stdio.h>
#include "frame.h"
#include "dial.h"

static void check_dial(void) {
    uint32_t t=0;
    Dial d = dial_init(4,t);
    assert(!d.mode && d.frame==26 && d.speed==4);
    const unsigned cw[] = {6,4,6,7,5,7,5,4}; // includes bounce
    const unsigned ccw[] = {5,7,6,4};
    const unsigned noise[] = {6,4,7,4,5,4};
    for (unsigned i=0;i<6;i++) dial_sample(&d,noise[i],++t);
    assert(d.speed==4);
    for (unsigned i=0;i<MAX_SPEED;i++) {
        for (unsigned j=0;j<8;j++) dial_sample(&d,cw[j],++t);
        assert(d.speed==(5+i>MAX_SPEED ? MAX_SPEED : 5+i));
    }
    for (unsigned i=0;i<=MAX_SPEED;i++) {
        assert(d.mode==0 && d.speed==MAX_SPEED-i);
        unsigned f=d.frame;
        if (d.speed) {
            t=d.frame_us+interval_us[d.speed];
            dial_sample(&d,4,t-1);
            assert(d.frame==f);
            dial_sample(&d,4,t);
            assert(d.frame==(f+1)%FRAME_COUNT);
        } else {
            t+=500000;
            dial_sample(&d,4,t);
            assert(d.frame==f);
        }
        for (unsigned j=0;j<4;j++) dial_sample(&d,ccw[j],++t);
    }
    assert(!d.speed);
    for (unsigned j=0;j<8;j++) dial_sample(&d,cw[j],++t);
    assert(d.speed==1);
    t=UINT32_MAX-10000;
    d.frame_us=t;
    for (unsigned i=0;i<MODE_COUNT;i++) {
        dial_sample(&d,0,++t);
        dial_sample(&d,4,++t);
        dial_sample(&d,0,++t);
        t+=DEBOUNCE_US;
        dial_sample(&d,0,t-1);
        assert(d.mode==i);
        dial_sample(&d,0,t); // first press crosses the counter wrap
        assert(d.mode==(i+1)%MODE_COUNT && d.frame==0 && d.speed==1);
        t+=interval_us[d.speed];
        dial_sample(&d,0,t); // held contact does not repeat
        assert(d.mode==(i+1)%MODE_COUNT && d.frame==1);
        dial_sample(&d,4,++t);
        t+=DEBOUNCE_US;
        dial_sample(&d,4,t);
    }
    assert(d.mode==0);
    d.frame=63;
    t+=interval_us[d.speed];
    dial_sample(&d,4,t);
    assert(!d.frame);
    puts("Mode cycle, switch bounce, speed limits, hold and timing passed.");
}

int main(void) {
    check_dial();
    uint32_t words[WORDS];
    for(unsigned mode=0;mode<MODE_COUNT;mode++) for(unsigned frame=0;frame<FRAME_COUNT;frame++) {
        encode(words, mode, frame);
        for(unsigned x=0;x<WIDTH;x++) {
            for(unsigned row=0;row<LANES;row++) {
                for(unsigned channel=0;channel<3;channel++) {
                    unsigned value=0;
                    for(unsigned bit=0;bit<8;bit++) {
                        uint32_t word=words[6*x+channel*2+bit/4];
                        value=(value<<1) | ((word >> (8*(bit%4)+7-row)) & 1u);
                    }
                    assert(value<=24 && value==grb[animation[mode][frame][row*WIDTH+x]][channel]);
                }
            }
        }
    }
    puts("Every animation decoded correctly across all eight lanes.");
}
