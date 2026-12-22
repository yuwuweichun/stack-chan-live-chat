# The following five lines of boilerplate have to be in your project's
# CMakeLists in this exact order for cmake to work correctly
cmake_minimum_required(VERSION 3.16)

# Keep compiler and linker arguments below Windows command-line limits.
if(CMAKE_GENERATOR MATCHES "^Ninja")
    set(CMAKE_NINJA_FORCE_RESPONSE_FILE TRUE CACHE INTERNAL "Use Ninja response files")
endif()

set(PROJECT_VER "1.6.2")
add_definitions(-DFIRMWARE_VERSION=\"${PROJECT_VER}\")

# Add this line to disable the specific warning
add_compile_options(-Wno-missing-field-initializers)

# Auto-load a local sdkconfig overlay (git-ignored) when present. Lets
# self-hosted / custom deployments pin CONFIG_STACKCHAN_SERVER_URL,
# CONFIG_OTA_URL, etc. without touching committed defaults.
# Manual equivalent: SDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.defaults.local" idf.py build
if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/sdkconfig.defaults.local")
    set(SDKCONFIG_DEFAULTS
        "${CMAKE_CURRENT_SOURCE_DIR}/sdkconfig.defaults;${CMAKE_CURRENT_SOURCE_DIR}/sdkconfig.defaults.local"
        CACHE STRING "ESP-IDF sdkconfig default files (auto-extended with local overlay)" FORCE)
    message(STATUS "StackChan: detected sdkconfig.defaults.local, applying overlay")
endif()

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(stack-chan)

# gpio_isr_handler_add enables VSYNC before the DVP event queue exists.
# Patch only the affected driver revision, keeping managed components pristine.
if(TARGET __idf_espressif__esp_cam_sensor AND CONFIG_IDF_TARGET_ESP32S3)
    set(dvp_source "${CMAKE_CURRENT_SOURCE_DIR}/managed_components/espressif__esp_cam_sensor/src/driver_dvp/esp_cam_ctlr_dvp_cam.c")
    if(EXISTS "${dvp_source}")
        file(SHA256 "${dvp_source}" dvp_hash)
        if(dvp_hash STREQUAL "ce89109eefdef420a3a59197f4b4bc4d951ed69853752cb41d73e173b1b849a4")
            file(READ "${dvp_source}" dvp_code)
            string(REPLACE "event.type = DVP_CAM_EVENT_SYNC_END;"
                "if (dvp->event_queue == NULL) return;\n    event.type = DVP_CAM_EVENT_SYNC_END;"
                dvp_code "${dvp_code}")
            set(dvp_fixed "${CMAKE_CURRENT_BINARY_DIR}/esp_cam_ctlr_dvp_cam.c")
            file(CONFIGURE OUTPUT "${dvp_fixed}" CONTENT "${dvp_code}" @ONLY)
            get_target_property(cam_sources __idf_espressif__esp_cam_sensor SOURCES)
            list(TRANSFORM cam_sources REPLACE "^(.*/)?esp_cam_ctlr_dvp_cam[.]c$" "${dvp_fixed}")
            set_property(TARGET __idf_espressif__esp_cam_sensor PROPERTY SOURCES "${cam_sources}")
        endif()
    endif()
endif()
