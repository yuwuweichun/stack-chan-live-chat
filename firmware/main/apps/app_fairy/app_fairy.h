#pragma once
#include <mooncake.h>

class AppFairy final : public mooncake::AppAbility {
public:
    AppFairy();
    void onOpen() override;
};
