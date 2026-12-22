#include "sdkconfig.h"
#ifdef CONFIG_STACKCHAN_LIVE_CHAT

#include <application.h>
#include <board.h>
#include <driver/usb_serial_jtag.h>
#include <esp_log.h>
#include <esp_timer.h>
#include <hal/hal.h>
#include <stackchan/stackchan.h>

namespace {
enum Result : uint32_t { Error, Ok, Busy };

// Only one outstanding operation. Protocol access stays on the application task.
template <typename F>
Result on_main(F action)
{
    auto task = xTaskGetCurrentTaskHandle();
    Application::GetInstance().Schedule([task, action] {
        xTaskNotify(task, action(Application::GetInstance()), eSetValueWithOverwrite);
    });
    uint32_t result = Error;
    xTaskNotifyWait(0, UINT32_MAX, &result, portMAX_DELAY);
    return static_cast<Result>(result);
}

// SC2 <8 hex request id> <4 hex payload size> LF, then length-prefixed
// Opus frames. Buffer a bounded utterance before opening the audio channel.
bool read_request(std::string& id, std::vector<uint8_t>& audio)
{
    std::string line;
    uint8_t c;
    while (usb_serial_jtag_read_bytes(&c, 1, portMAX_DELAY) == 1 && c != '\n') {
        if (line.size() <= 17) line += static_cast<char>(c);
    }
    constexpr auto hex = "0123456789abcdef";
    // SCD has no payload. Only the built-in routine can be requested.
    if (line.size() == 12 && line.starts_with("SCD ") && line.find_first_not_of(hex, 4) == std::string::npos) {
        id = line.substr(4);
        audio.clear();
        return true;
    }
    if (line.size() != 17 || !line.starts_with("SC2 ") || line[12] != ' ' ||
        line.find_first_not_of(hex, 4) != 12 || line.find_first_not_of(hex, 13) != std::string::npos) return false;
    id = line.substr(4, 8);
    size_t len = strtoul(line.c_str() + 13, nullptr, 16);
    if (!len || len > 48000) return false;
    audio.resize(len);
    int64_t deadline = esp_timer_get_time() + 5000000;
    for (size_t pos = 0; pos < len;) {
        int n = usb_serial_jtag_read_bytes(audio.data() + pos, len - pos, pdMS_TO_TICKS(1000));
        if (n <= 0 || esp_timer_get_time() > deadline) return false;
        pos += n;
    }
    size_t frames = 0;
    for (size_t pos = 0; pos < len;) {
        size_t size = audio[pos++];
        if (!size || size > len - pos || ++frames > 400) return false;
        pos += size;
    }
    return true;
}

// Run on the USB reader. The normal 20 ms display task keeps interpolating
// between poses. Never sleep with the LVGL lock held.
void perform(Application& app, const char* id)
{
    using stackchan::avatar::Emotion;
    struct Pose {
        int yaw, pitch, speed;  // tenths of a degree, servo speed
        Emotion face;
        int mouth, ticks;       // 50 ms per tick
    };
    static constexpr Pose dance[] = {
        {   0,  60, 240, Emotion::Doubt, 45, 10},
        {-220, 160, 300, Emotion::Happy, 75, 10},
        {-180,  40, 260, Emotion::Happy, 15,  6},
        { 220, 160, 320, Emotion::Happy, 75, 12},
        { 180,  40, 260, Emotion::Happy, 15,  6},
        {   0, 190, 280, Emotion::Happy, 60, 10},
        {   0,  30, 240, Emotion::Sleepy, 0,  8},
        {   0, 100, 240, Emotion::Happy, 85,  8},
        {   0,  30, 220, Emotion::Happy, 20, 10},
    };
    auto& robot = GetStackChan();
    auto& motion = robot.motion();
    Emotion original;
    int mouth, heart;
    {
        LvglLockGuard lock;
        if (!robot.hasAvatar() || robot.avatar().isModifyLocked() || motion.isModifyLocked() ||
            app.GetDeviceState() != kDeviceStateIdle) {
            printf("SC2 %s busy\n", id);
            return;
        }
        auto& face = robot.avatar();
        original = face.getEmotion();
        mouth = face.mouth().getWeight();
        heart = face.addDecorator(std::make_unique<stackchan::avatar::HeartDecorator>(lv_screen_active(), 0, 250));
        face.setModifyLock(true);
        motion.setModifyLock(true);
    }
    printf("SC2 %s dancing\n", id);
    Emotion last_face = original;
    int last_mouth = mouth;
    bool interrupted = false;
    for (const auto& pose : dance) {
        {
            LvglLockGuard lock;
            if (!robot.hasAvatar() || app.GetDeviceState() != kDeviceStateIdle) {
                interrupted = true;
                break;
            }
            last_face = pose.face;
            last_mouth = pose.mouth;
            robot.avatar().setEmotion(pose.face);
            robot.avatar().mouth().setWeight(pose.mouth);
            motion.moveWithSpeed(pose.yaw, pose.pitch, pose.speed);
        }
        for (int i = 0; i < pose.ticks; ++i) {
            vTaskDelay(pdMS_TO_TICKS(50));
            if (app.GetDeviceState() != kDeviceStateIdle) {
                interrupted = true;
                break;
            }
        }
        if (interrupted) break;
    }
    {
        LvglLockGuard lock;
        if (interrupted) motion.goHome(220);
        motion.setModifyLock(false);
        if (robot.hasAvatar()) {
            auto& face = robot.avatar();
            face.setModifyLock(false);
            face.removeDecorator(heart);
            // Preserve any newer expression installed by the assistant.
            if (face.getEmotion() == last_face) face.setEmotion(original);
            if (face.mouth().getWeight() == last_mouth) face.mouth().setWeight(mouth);
        }
    }
    printf("SC2 %s %s\n", id, interrupted ? "interrupted" : "done");
}
}  // namespace

void Application::StartLiveChat()
{
    auto reader = [](void*) {
        usb_serial_jtag_driver_config_t config = USB_SERIAL_JTAG_DRIVER_CONFIG_DEFAULT();
        config.rx_buffer_size = 2048;
        if (!usb_serial_jtag_is_driver_installed() && usb_serial_jtag_driver_install(&config) != ESP_OK) {
            ESP_LOGE("LiveChat", "USB console unavailable");
            vTaskDelete(nullptr);
            return;
        }
        auto& app = Application::GetInstance();
        std::string id;
        std::vector<uint8_t> audio;
        while (true) {
            if (!read_request(id, audio)) continue;
            if (audio.empty()) {
                auto ready = on_main([](Application& a) {
                    return a.GetDeviceState() == kDeviceStateIdle && a.audio_service_.IsPlaybackIdle() ? Ok : Busy;
                });
                if (ready == Ok) perform(app, id.c_str());
                else printf("SC2 %s busy\n", id.c_str());
                continue;
            }
            printf("SC2 %s received\n", id.c_str());
            auto result = on_main([](Application& a) {
                if (a.GetDeviceState() != kDeviceStateIdle || !a.audio_service_.IsPlaybackIdle()) return Busy;
                if (!a.protocol_) return Error;
                if (!a.protocol_->IsAudioChannelOpened()) {
                    auto& board = Board::GetInstance();
                    board.SetPowerSaveLevel(PowerSaveLevel::PERFORMANCE);
                    a.SetDeviceState(kDeviceStateConnecting);
                    bool opened = a.protocol_->OpenAudioChannel();
                    a.SetDeviceState(kDeviceStateIdle);
                    if (!opened) {
                        board.SetPowerSaveLevel(PowerSaveLevel::LOW_POWER);
                        return Error;
                    }
                }
                // Manual start/stop without turning on the local microphone.
                a.listening_mode_ = kListeningModeManualStop;
                a.protocol_->SendStartListening(kListeningModeManualStop);
                return Ok;
            });
            if (result != Ok) {
                printf("SC2 %s %s\n", id.c_str(), result == Busy ? "busy" : "error");
                continue;
            }
            TickType_t next = xTaskGetTickCount();
            for (size_t pos = 0; pos < audio.size();) {
                size_t size = audio[pos++];
                result = on_main([data = audio.data() + pos, size](Application& a) {
                    if (a.GetDeviceState() != kDeviceStateIdle || !a.protocol_ ||
                        !a.protocol_->IsAudioChannelOpened()) return Error;
                    auto packet = std::make_unique<AudioStreamPacket>();
                    packet->sample_rate = 16000;
                    packet->frame_duration = OPUS_FRAME_DURATION_MS;
                    packet->payload.assign(data, data + size);
                    return a.protocol_->SendAudio(std::move(packet)) ? Ok : Error;
                });
                if (result != Ok) break;
                pos += size;
                xTaskDelayUntil(&next, pdMS_TO_TICKS(OPUS_FRAME_DURATION_MS));
            }
            auto stopped = on_main([](Application& a) {
                if (a.GetDeviceState() != kDeviceStateIdle || !a.protocol_ ||
                    !a.protocol_->IsAudioChannelOpened()) return Error;
                a.protocol_->SendStopListening();
                return Ok;
            });
            if (result != Ok || stopped != Ok) {
                printf("SC2 %s error\n", id.c_str());
                continue;
            }
            printf("SC2 %s sent\n", id.c_str());
            for (int tick = 0; tick < 200 && app.GetDeviceState() == kDeviceStateIdle; ++tick) {
                vTaskDelay(pdMS_TO_TICKS(100));
            }
            printf("SC2 %s %s\n", id.c_str(), app.GetDeviceState() == kDeviceStateSpeaking ? "speaking" : "timeout");
        }
    };
    if (xTaskCreate(reader, "live_chat", 4096, nullptr, 2, nullptr) != pdPASS) {
        ESP_LOGE("LiveChat", "Cannot start USB reader");
    }
}
#endif
