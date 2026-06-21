package com.klasio.tenant.infrastructure.adapter;

import com.klasio.shared.application.port.ManagersEnabledPort;
import com.klasio.tenant.domain.model.Tenant;
import com.klasio.tenant.domain.port.TenantRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ManagersEnabledAdapterTest {

    @Mock TenantRepository tenantRepository;
    @InjectMocks ManagersEnabledAdapter adapter;

    @Test
    void returnsFlagFromTenant() {
        UUID id = UUID.randomUUID();
        Tenant t = mock(Tenant.class);
        when(t.isManagersEnabled()).thenReturn(false);
        when(tenantRepository.findById(id)).thenReturn(Optional.of(t));

        assertThat(adapter.isManagersEnabled(id)).isFalse();
    }

    @Test
    void defaultsTrueWhenTenantMissing() {
        UUID id = UUID.randomUUID();
        when(tenantRepository.findById(id)).thenReturn(Optional.empty());

        assertThat(adapter.isManagersEnabled(id)).isTrue();
    }
}
