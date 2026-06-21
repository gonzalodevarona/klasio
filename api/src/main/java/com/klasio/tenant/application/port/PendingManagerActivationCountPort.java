package com.klasio.tenant.application.port;

import java.util.UUID;

public interface PendingManagerActivationCountPort {
    long countPendingManagerActivation(UUID tenantId);
}
