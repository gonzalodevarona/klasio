package com.klasio.auth.infrastructure.adapter;

import com.klasio.auth.domain.model.Role;
import com.klasio.auth.domain.model.UserStatus;
import com.klasio.auth.infrastructure.persistence.SpringDataUserRepository;
import com.klasio.tenant.application.port.ActiveManagerCountPort;
import org.springframework.stereotype.Component;

import java.util.UUID;

@Component
public class ActiveManagerCountAdapter implements ActiveManagerCountPort {

    private final SpringDataUserRepository users;

    public ActiveManagerCountAdapter(SpringDataUserRepository users) {
        this.users = users;
    }

    @Override
    public long countActiveManagers(UUID tenantId) {
        return users.countByTenantIdAndRoleAndStatus(tenantId, Role.MANAGER, UserStatus.ACTIVE);
    }
}
