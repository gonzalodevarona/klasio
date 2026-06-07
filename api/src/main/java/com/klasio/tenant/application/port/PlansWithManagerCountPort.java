package com.klasio.tenant.application.port;

import java.util.UUID;

public interface PlansWithManagerCountPort {
    long countPlansWithManager(UUID tenantId);
}
