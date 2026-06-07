package com.klasio.membership.infrastructure.adapter;

import com.klasio.membership.infrastructure.persistence.SpringDataMembershipRepository;
import com.klasio.tenant.application.port.PendingManagerActivationCountPort;
import org.springframework.stereotype.Component;

import java.util.UUID;

@Component
public class PendingManagerActivationCountAdapter implements PendingManagerActivationCountPort {

    private final SpringDataMembershipRepository memberships;

    public PendingManagerActivationCountAdapter(SpringDataMembershipRepository memberships) {
        this.memberships = memberships;
    }

    @Override
    public long countPendingManagerActivation(UUID tenantId) {
        return memberships.countByTenantIdAndStatus(tenantId, "PENDING_MANAGER_ACTIVATION");
    }
}
