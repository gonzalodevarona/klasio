package com.klasio.tenant.domain.event;

import com.klasio.shared.domain.DomainEvent;
import java.time.Instant;
import java.util.UUID;

public record TenantManagersDisabled(
        UUID tenantId,
        UUID actorId,
        boolean previousValue,
        boolean newValue,
        Instant occurredAt
) implements DomainEvent {
}
