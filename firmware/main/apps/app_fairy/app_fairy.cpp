#include "app_fairy.h"
#include "fairy_view.h"
#include <esp_log.h>
#include <hal/hal.h>
#include <stackchan/stackchan.h>

namespace {
// Mooncake unloads apps before the assistant starts. This callback runs
// under the LVGL lock after activation and must not capture the app object.
void show_fairy()
{
    auto& robot = GetStackChan();
    if (!robot.hasAvatar()) return;
    auto* face = dynamic_cast<stackchan::avatar::DefaultAvatar*>(&robot.avatar());
    if (!face || !create_fairy_view(face->getPanel()->get())) {
        ESP_LOGE("FAIRY", "Cannot attach Fairy view");
        return;
    }
    face->leftEye().setVisible(false);
    face->rightEye().setVisible(false);
    face->mouth().setVisible(false);
    ESP_LOGI("FAIRY", "Fairy view ready");
}
}

AppFairy::AppFairy()
{
    static uint32_t color = 0x123F83;
    setAppInfo().name = "FAIRY";
    setAppInfo().icon = fairy_icon();
    setAppInfo().userData = &color;
}

void AppFairy::onOpen()
{
    ESP_LOGI("FAIRY", "Starting assistant");
    GetHAL().requestXiaozhiStart(show_fairy);
}
