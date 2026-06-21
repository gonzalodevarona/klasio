package com.klasio.tenant.application.service;

import com.klasio.shared.infrastructure.exception.ManagersInUseException;
import com.klasio.shared.infrastructure.exception.TenantNotFoundException;
import com.klasio.tenant.application.dto.SetManagersEnabledCommand;
import com.klasio.tenant.application.port.ActiveManagerCountPort;
import com.klasio.tenant.application.port.PendingManagerActivationCountPort;
import com.klasio.tenant.application.port.PlansWithManagerCountPort;
import com.klasio.tenant.domain.event.TenantManagersDisabled;
import com.klasio.tenant.domain.event.TenantManagersEnabled;
import com.klasio.tenant.domain.model.ContactInfo;
import com.klasio.tenant.domain.model.Tenant;
import com.klasio.tenant.domain.model.TenantSlug;
import com.klasio.tenant.domain.port.TenantCacheEviction;
import com.klasio.tenant.domain.port.TenantRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;

import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SetManagersEnabledServiceTest {

    @Mock
    private TenantRepository tenantRepository;

    @Mock
    private ApplicationEventPublisher eventPublisher;

    @Mock
    private TenantCacheEviction tenantCacheEviction;

    @Mock
    private ActiveManagerCountPort activeManagerCountPort;

    @Mock
    private PlansWithManagerCountPort plansWithManagerCountPort;

    @Mock
    private PendingManagerActivationCountPort pendingManagerActivationCountPort;

    private SetManagersEnabledService service;

    private static final String SLUG = "liga-futbol-bogota";
    private static final UUID ACTOR_ID = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        service = new SetManagersEnabledService(
                tenantRepository,
                eventPublisher,
                tenantCacheEviction,
                activeManagerCountPort,
                plansWithManagerCountPort,
                pendingManagerActivationCountPort
        );
    }

    private Tenant enabledTenant() {
        Tenant tenant = Tenant.create(
                "Liga de Futbol Bogota",
                "Football",
                "es",
                "America/Bogota",
                new TenantSlug(SLUG),
                new ContactInfo("admin@liga.com", "3001234567", "57", "Calle 1", "Bogotá", "Cundinamarca", "Colombia"),
                UUID.randomUUID(),
                null
        );
        tenant.clearDomainEvents();
        return tenant; // managersEnabled defaults to true
    }

    private Tenant disabledTenant() {
        Tenant tenant = enabledTenant();
        tenant.disableManagers(UUID.randomUUID());
        tenant.clearDomainEvents();
        return tenant;
    }

    @Test
    @DisplayName("disable succeeds when no blockers are present")
    void disableSucceedsWhenNoBlockers() {
        Tenant tenant = enabledTenant();
        UUID tenantId = tenant.getId().value();

        when(tenantRepository.findBySlug(SLUG)).thenReturn(Optional.of(tenant));
        when(activeManagerCountPort.countActiveManagers(tenantId)).thenReturn(0L);
        when(plansWithManagerCountPort.countPlansWithManager(tenantId)).thenReturn(0L);
        when(pendingManagerActivationCountPort.countPendingManagerActivation(tenantId)).thenReturn(0L);

        SetManagersEnabledCommand command = new SetManagersEnabledCommand(SLUG, false, ACTOR_ID);
        Tenant result = service.execute(command);

        assertThat(result.isManagersEnabled()).isFalse();
        verify(tenantRepository).save(tenant);

        ArgumentCaptor<Object> eventCaptor = ArgumentCaptor.forClass(Object.class);
        verify(eventPublisher).publishEvent(eventCaptor.capture());
        assertThat(eventCaptor.getValue()).isInstanceOf(TenantManagersDisabled.class);
    }

    @Test
    @DisplayName("disable is blocked when blocker counts are non-zero")
    void disableBlockedReportsCounts() {
        Tenant tenant = enabledTenant();
        UUID tenantId = tenant.getId().value();

        when(tenantRepository.findBySlug(SLUG)).thenReturn(Optional.of(tenant));
        when(activeManagerCountPort.countActiveManagers(tenantId)).thenReturn(2L);
        when(plansWithManagerCountPort.countPlansWithManager(tenantId)).thenReturn(1L);
        when(pendingManagerActivationCountPort.countPendingManagerActivation(tenantId)).thenReturn(3L);

        SetManagersEnabledCommand command = new SetManagersEnabledCommand(SLUG, false, ACTOR_ID);

        assertThatThrownBy(() -> service.execute(command))
                .isInstanceOf(ManagersInUseException.class)
                .satisfies(ex -> {
                    ManagersInUseException mue = (ManagersInUseException) ex;
                    assertThat(mue.getActiveManagers()).isEqualTo(2L);
                    assertThat(mue.getPlansWithManager()).isEqualTo(1L);
                    assertThat(mue.getPendingActivationMemberships()).isEqualTo(3L);
                });

        verify(tenantRepository, never()).save(any());
        verify(eventPublisher, never()).publishEvent(any());
    }

    @Test
    @DisplayName("enable is unconstrained and skips all blocker queries")
    void enableIsUnconstrainedAndSkipsBlockerQueries() {
        Tenant tenant = disabledTenant();

        when(tenantRepository.findBySlug(SLUG)).thenReturn(Optional.of(tenant));

        SetManagersEnabledCommand command = new SetManagersEnabledCommand(SLUG, true, ACTOR_ID);
        Tenant result = service.execute(command);

        assertThat(result.isManagersEnabled()).isTrue();
        verify(tenantRepository).save(tenant);

        ArgumentCaptor<Object> eventCaptor = ArgumentCaptor.forClass(Object.class);
        verify(eventPublisher).publishEvent(eventCaptor.capture());
        assertThat(eventCaptor.getValue()).isInstanceOf(TenantManagersEnabled.class);

        verifyNoInteractions(activeManagerCountPort, plansWithManagerCountPort, pendingManagerActivationCountPort);
    }

    @Test
    @DisplayName("no-op when already in target state — save and event publisher never called")
    void noOpWhenAlreadyInTargetState() {
        Tenant tenant = enabledTenant(); // already enabled

        when(tenantRepository.findBySlug(SLUG)).thenReturn(Optional.of(tenant));

        SetManagersEnabledCommand command = new SetManagersEnabledCommand(SLUG, true, ACTOR_ID);
        Tenant result = service.execute(command);

        assertThat(result.isManagersEnabled()).isTrue();
        verify(tenantRepository, never()).save(any());
        verify(eventPublisher, never()).publishEvent(any());
    }

    @Test
    @DisplayName("throws TenantNotFoundException when tenant does not exist")
    void throwsWhenTenantNotFound() {
        when(tenantRepository.findBySlug(SLUG)).thenReturn(Optional.empty());

        SetManagersEnabledCommand command = new SetManagersEnabledCommand(SLUG, false, ACTOR_ID);

        assertThatThrownBy(() -> service.execute(command))
                .isInstanceOf(TenantNotFoundException.class);

        verify(tenantRepository, never()).save(any());
        verify(eventPublisher, never()).publishEvent(any());
    }
}
