#include "pico/stdlib.h"
#include "hardware/clocks.h"
#include "hardware/dma.h"
#include "hardware/pio.h"
#include "spectra.pio.h"
#include "frame.h"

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
    sleep_ms(100);
    for (unsigned frame=0;;frame=(frame+1)%64) {
        encode(data, frame);
        dma_channel_configure(channel, &config, &pio->txf[sm], data, WORDS, true);
        dma_channel_wait_for_finish_blocking(channel);
        // Data still in the FIFO drains in <50 us. Plenty of idle low time for reset.
        sleep_ms(90);
    }
}
