/* Keep LVGL's 32-bit ARGB pixel reads aligned on Xtensa. */
.section .rodata.fairy_layers,"a"
.balign 4
.global _binary_fairy_layers_bin_start
.global _binary_fairy_layers_bin_end
_binary_fairy_layers_bin_start:
.incbin "fairy_layers.bin"
_binary_fairy_layers_bin_end:
