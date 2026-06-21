package com.klasio.tenant.application.service;

import com.klasio.shared.domain.DomainEvent;
import com.klasio.shared.infrastructure.exception.ManagersInUseException;
import com.klasio.shared.infrastructure.exception.TenantNotFoundException;
import com.klasio.tenant.application.dto.SetManagersEnabledCommand;
import com.klasio.tenant.application.port.ActiveManagerCountPort;
import com.klasio.tenant.application.port.PendingManagerActivationCountPort;
import com.klasio.tenant.application.port.PlansWithManagerCountPort;
import com.klasio.tenant.application.port.input.SetManagersEnabledUseCase;
import com.klasio.tenant.domain.model.Tenant;
import com.klasio.tenant.domain.port.TenantCacheEviction;
import com.klasio.tenant.domain.port.TenantRepository;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
@Transactional
public class SetManagersEnabledService implements SetManagersEnabledUseCase {

    private final TenantRepository tenantRepository;
    private final ApplicationEventPublisher eventPublisher;
    private final TenantCacheEviction tenantCacheEviction;
    private final ActiveManagerCountPort activeManagerCountPort;
    private final PlansWithManagerCountPort plansWithManagerCountPort;
    private final PendingManagerActivationCountPort pendingManagerActivationCountPort;

    public SetManagersEnabledService(TenantRepository tenantRepository,
                                     ApplicationEventPublisher eventPublisher,
                                     TenantCacheEviction tenantCacheEviction,
                                     ActiveManagerCountPort activeManagerCountPort,
                                     PlansWithManagerCountPort plansWithManagerCountPort,
                                     PendingManagerActivationCountPort pendingManagerActivationCountPort) {
        this.tenantRepository = tenantRepository;
        this.eventPublisher = eventPublisher;
        this.tenantCacheEviction = tenantCacheEviction;
        this.activeManagerCountPort = activeManagerCountPort;
        this.plansWithManagerCountPort = plansWithManagerCountPort;
        this.pendingManagerActivationCountPort = pendingManagerActivationCountPort;
    }

    @Override
    public Tenant execute(SetManagersEnabledCommand command) {
        Tenant tenant = tenantRepository.findBySlug(command.slug())
                .orElseThrow(() -> new TenantNotFoundException(
                        "Tenant with slug '%s' not found".formatted(command.slug())));

        if (tenant.isManagersEnabled() == command.enabled()) {
            return tenant; // idempotent no-op
        }

        UUID tenantId = tenant.getId().value();

        if (command.enabled()) {
            tenant.enableManagers(command.actorId());
        } else {
            long managers = activeManagerCountPort.countActiveManagers(tenantId);
            long plans = plansWithManagerCountPort.countPlansWithManager(tenantId);
            long pending = pendingManagerActivationCountPort.countPendingManagerActivation(tenantId);
            if (managers > 0 || plans > 0 || pending > 0) {
                throw new ManagersInUseException(managers, plans, pending);
            }
            tenant.disableManagers(command.actorId());
        }

        List<DomainEvent> events = List.copyOf(tenant.getDomainEvents());

        tenantRepository.save(tenant);
        tenantCacheEviction.evictTenant(tenantId);

        tenant.clearDomainEvents();
        events.forEach(eventPublisher::publishEvent);

        return tenant;
    }
}
