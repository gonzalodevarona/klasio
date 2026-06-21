package com.klasio.shared.application.port;

import java.util.UUID;

public interface ManagersEnabledPort {
    boolean isManagersEnabled(UUID tenantId);
}
