#pragma once
#include <lvgl.h>

lv_image_dsc_t* fairy_icon();
// Owned by the avatar panel.
lv_obj_t* create_fairy_view(lv_obj_t* panel);
