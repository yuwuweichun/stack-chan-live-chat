#include "fairy_view.h"
#include <cstring>
#include <application.h>

namespace {
extern const uint8_t start[] asm("_binary_fairy_layers_bin_start");
extern const uint8_t finish[] asm("_binary_fairy_layers_bin_end");
lv_image_dsc_t layers[9]{};
lv_image_dsc_t conversation_backdrop{};

// Each record is a little-endian side length followed by square BGRA pixels.
bool load_layers()
{
    // Linker symbols are distinct arrays to the optimizer. Compare byte counts,
    // not a pointer derived from start against the address of finish.
    size_t remaining = reinterpret_cast<uintptr_t>(finish) - reinterpret_cast<uintptr_t>(start);
    const uint8_t* p = start;
    for (auto& image : layers) {
        uint32_t side;
        if (remaining < 4) return false;
        memcpy(&side, p, 4);
        p += 4;
        remaining -= 4;
        if (!side || side > 240 || remaining < side * side * 4) return false;
        image.header.magic = LV_IMAGE_HEADER_MAGIC;
        image.header.cf = LV_COLOR_FORMAT_ARGB8888;
        image.header.w = image.header.h = side;
        image.header.stride = side * 4;
        image.data_size = side * side * 4;
        image.data = p;
        p += image.data_size;
        remaining -= image.data_size;
    }
    constexpr size_t backdrop_bytes = 320 * 240 * 2;
    if (remaining != backdrop_bytes) return false;
    conversation_backdrop.header.magic = LV_IMAGE_HEADER_MAGIC;
    conversation_backdrop.header.cf = LV_COLOR_FORMAT_RGB565;
    conversation_backdrop.header.w = 320;
    conversation_backdrop.header.h = 240;
    conversation_backdrop.header.stride = 320 * 2;
    conversation_backdrop.data_size = backdrop_bytes;
    conversation_backdrop.data = p;
    return true;
}

void animate_idle(lv_obj_t* view, int32_t frame)
{
    const int breath = lv_trigo_sin(frame * 3) * 3 / 32768;
    const int x = lv_trigo_sin(frame * 3) * 4 / 32768;
    auto place = [&](int i, int width, int dx, int dy) {
        auto* img = lv_obj_get_child(view, i);
        lv_image_set_scale(img, width * 256 / layers[i].header.w);
        lv_obj_set_pos(img, dx, dy);
    };
    lv_image_set_rotation(lv_obj_get_child(view, 1), frame * 15);
    place(3, 92, x, breath);
    place(4, 69 + breath, x, breath);
    place(5, 52 + breath, x, breath);
    place(6, 53, x + 14, breath + 14);
}

void animate(lv_obj_t* view, int32_t frame)
{
    const auto state = Application::GetInstance().GetDeviceState();
    const bool idle = state == kDeviceStateIdle;
    auto* backdrop = lv_obj_get_child(view, 7);
    auto* pulse = lv_obj_get_child(view, 8);
    const bool was_idle = lv_obj_has_flag(backdrop, LV_OBJ_FLAG_HIDDEN);
    if (idle != was_idle) {
        for (int i = 0; i < 7; ++i) {
            auto* image = lv_obj_get_child(view, i);
            if (idle) lv_obj_remove_flag(image, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_add_flag(image, LV_OBJ_FLAG_HIDDEN);
        }
        if (idle) {
            lv_obj_add_flag(backdrop, LV_OBJ_FLAG_HIDDEN);
            lv_obj_add_flag(pulse, LV_OBJ_FLAG_HIDDEN);
        } else {
            lv_obj_remove_flag(backdrop, LV_OBJ_FLAG_HIDDEN);
            lv_obj_remove_flag(pulse, LV_OBJ_FLAG_HIDDEN);
        }
    }
    if (idle) {
        animate_idle(view, frame);
    } else if (state == kDeviceStateSpeaking || state == kDeviceStateListening) {
        // Only transform a 53 px image while audio is active.
        const int size = 53 + (lv_trigo_sin(frame * 12) * 5 / 32768);
        lv_image_set_scale(pulse, size * 256 / layers[6].header.w);
    }
}
} // namespace

lv_image_dsc_t* fairy_icon()
{
    static const bool valid = load_layers();
    return valid ? &layers[8] : nullptr;
}

lv_obj_t* create_fairy_view(lv_obj_t* panel)
{
    if (!fairy_icon()) return nullptr;
    auto* view = lv_obj_create(panel);
    lv_obj_remove_style_all(view);
    lv_obj_set_size(view, 320, 240);
    lv_obj_center(view);
    lv_obj_remove_flag(view, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(view, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_bg_color(view, lv_color_hex(0x020613), 0);
    lv_obj_set_style_bg_opa(view, LV_OPA_COVER, 0);
    // Above the eyes (IMU can unhide them), just below the speech bubble.
    lv_obj_move_to_index(view, -2);
    for (int i = 0; i < 7; ++i) {
        auto* img = lv_image_create(view);
        lv_image_set_src(img, &layers[i]);
        lv_image_set_antialias(img, false);
        lv_obj_center(img);
        lv_obj_remove_flag(img, LV_OBJ_FLAG_CLICKABLE);
    }
    auto* backdrop = lv_image_create(view);
    lv_image_set_src(backdrop, &conversation_backdrop);
    lv_obj_center(backdrop);
    lv_obj_add_flag(backdrop, LV_OBJ_FLAG_HIDDEN);
    auto* pulse = lv_image_create(view);
    lv_image_set_src(pulse, &layers[6]);
    lv_image_set_antialias(pulse, false);
    lv_obj_align(pulse, LV_ALIGN_CENTER, 14, 14);
    lv_obj_add_flag(pulse, LV_OBJ_FLAG_HIDDEN);
    animate_idle(view, 0);
    // The conversation backdrop stays unchanged. Redraw only the small pulse.
    auto* timer = lv_timer_create([](lv_timer_t* timer) {
        auto* root = static_cast<lv_obj_t*>(lv_timer_get_user_data(timer));
        animate(root, (lv_tick_get() % 10000) * 240 / 10000);
    }, 200, view);
    if (timer) {
        lv_obj_add_event_cb(view, [](lv_event_t* e) {
            lv_timer_delete(static_cast<lv_timer_t*>(lv_event_get_user_data(e)));
        }, LV_EVENT_DELETE, timer);
    }
    return view;
}
