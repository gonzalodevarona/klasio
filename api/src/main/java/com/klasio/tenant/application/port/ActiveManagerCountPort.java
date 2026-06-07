package com.klasio.tenant.application.port;

import java.util.UUID;

public interface ActiveManagerCountPort {
    long countActiveManagers(UUID tenantId);
}
