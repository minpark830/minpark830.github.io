#include <assert.h>
#include <stdio.h>
#include "frame.h"
int main(void) {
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
