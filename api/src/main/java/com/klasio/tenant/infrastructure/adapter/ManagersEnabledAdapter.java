package com.klasio.tenant.infrastructure.adapter;

import com.klasio.shared.application.port.ManagersEnabledPort;
import com.klasio.tenant.domain.model.Tenant;
import com.klasio.tenant.domain.port.TenantRepository;
import org.springframework.stereotype.Component;

import java.util.UUID;

@Component
public class ManagersEnabledAdapter implements ManagersEnabledPort {

    private final TenantRepository tenantRepository;

    public ManagersEnabledAdapter(TenantRepository tenantRepository) {
        this.tenantRepository = tenantRepository;
    }

    @Override
    public boolean isManagersEnabled(UUID tenantId) {
        return tenantRepository.findById(tenantId)
                .map(Tenant::isManagersEnabled)
                .orElse(true); // fail open — never blocks on missing tenant context
    }
}
