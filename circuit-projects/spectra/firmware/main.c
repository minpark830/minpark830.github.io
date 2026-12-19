#include "pico/stdlib.h"
#include "hardware/clocks.h"
#include "hardware/dma.h"
#include "hardware/pio.h"
#include "spectra.pio.h"
#include "frame.h"
#include "dial.h"

int main(void) {
    PIO pio = pio0;
    uint sm = pio_claim_unused_sm(pio, true);
    uint offset = pio_add_program(pio, &spectra_program);
    pio_sm_config c = spectra_program_get_default_config(offset);
    sm_config_set_clkdiv(&c, (float)clock_get_hz(clk_sys) / 16000000.f);
    sm_config_set_out_pins(&c, 8, LANES);
    sm_config_set_out_shift(&c, true, true, 32);
    sm_config_set_fifo_join(&c, PIO_FIFO_JOIN_TX);
    for (uint pin=8; pin<=15; ++pin) pio_gpio_init(pio, pin);
    pio_sm_set_consecutive_pindirs(pio, sm, 8, LANES, true);
    pio_sm_init(pio, sm, offset, &c);
    pio_sm_set_enabled(pio, sm, true);

    int channel = dma_claim_unused_channel(true);
    dma_channel_config config = dma_channel_get_default_config(channel);
    channel_config_set_transfer_data_size(&config, DMA_SIZE_32);
    channel_config_set_read_increment(&config, true);
    channel_config_set_write_increment(&config, false);
    channel_config_set_dreq(&config, pio_get_dreq(pio, sm, true));

    static uint32_t data[WORDS];
    for (uint pin=0; pin<=2; ++pin) {
        gpio_init(pin);
        gpio_set_dir(pin, GPIO_IN);
        gpio_pull_up(pin);
    }
    sleep_ms(100);
    Dial dial = dial_init(gpio_get_all(), time_us_32());
    unsigned displayed = MODE_COUNT * FRAME_COUNT;
    uint32_t last_tx = time_us_32() - 1500u;
    for (;;) {
        uint32_t now = time_us_32();
        dial_sample(&dial, gpio_get_all(), now);
        // One lane takes 480 us. Leave over 1 ms low for reset, and never
        // reuse the frame buffer while DMA is reading it.
        unsigned current = dial.mode * FRAME_COUNT + dial.frame;
        if (displayed != current && now - last_tx >= 1500u && !dma_channel_is_busy(channel)) {
            encode(data, dial.mode, dial.frame);
            last_tx = time_us_32();
            dma_channel_configure(channel, &config, &pio->txf[sm], data, WORDS, true);
            displayed = current;
        }
        sleep_us(200);
    }
}
