#include <assert.h>
#include <stdio.h>
#include "frame.h"
#include "dial.h"

static void check_dial(void) {
    Dial d = dial_init(4);
    assert(!d.playing && d.frame == 26);
    const unsigned cw[] = {6,4,6,7,5,7,5,4}; // includes bounce
    const unsigned ccw[] = {5,7,6,4};
    for (unsigned i=0;i<64;i++) {
        for (unsigned j=0;j<8;j++) dial_sample(&d,cw[j],1000*i+j);
        assert(d.frame == (27+i)%64);
    }
    for (unsigned i=0;i<64;i++) {
        for (unsigned j=0;j<4;j++) dial_sample(&d,ccw[j],64000+1000*i+j);
        assert(d.frame == (89-i)%64);
    }
    unsigned noise[] = {6,4,7,4,5,4};
    for (unsigned i=0;i<6;i++) dial_sample(&d,noise[i],130000+i);
    assert(d.frame == 26 && !d.playing);
    uint32_t t = UINT32_MAX - 10000;
    dial_sample(&d,0,t-2000);
    dial_sample(&d,4,t-1000);
    dial_sample(&d,0,t);
    dial_sample(&d,0,t+DEBOUNCE_US-1);
    assert(!d.playing);
    t += DEBOUNCE_US;
    dial_sample(&d,0,t);
    dial_sample(&d,0,t+FRAME_US-1);
    assert(d.playing && d.frame == 26);
    t += FRAME_US;
    dial_sample(&d,0,t);
    assert(d.playing && d.frame == 27);
    for (unsigned i=0;i<2;i++) {
        dial_sample(&d,4,++t);
        t += DEBOUNCE_US;
        dial_sample(&d,4,t);
        dial_sample(&d,0,++t);
        t += DEBOUNCE_US;
        dial_sample(&d,0,t);
        assert(d.playing == (i==1));
    }
    for (unsigned j=0;j<4;j++) dial_sample(&d,ccw[j],++t);
    assert(!d.playing && d.frame == 26);
    puts("SW1: direction, wrap, bounce, push, playback and manual takeover passed.");
}
int main(void) {
    check_dial();
    uint32_t words[WORDS];
    for(unsigned frame=0;frame<64;frame++) {
        encode(words, frame);
        for(unsigned x=0;x<WIDTH;x++) {
            assert(height(x,frame)>=0 && height(x,frame)<=8);
            for(unsigned row=0;row<LANES;row++) {
                for(unsigned channel=0;channel<3;channel++) {
                    unsigned value=0;
                    for(unsigned bit=0;bit<8;bit++) {
                        uint32_t word=words[6*x+channel*2+bit/4];
                        value=(value<<1) | ((word >> (8*(bit%4)+7-row)) & 1u);
                    }
                    assert(value==(row+height(x,frame)>=8 ? grb[row][channel] : 0));
                }
            }
        }
    }
    puts("All 64 frames decoded correctly across all eight lanes.");
}
