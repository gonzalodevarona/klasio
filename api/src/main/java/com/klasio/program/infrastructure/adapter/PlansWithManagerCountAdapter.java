package com.klasio.program.infrastructure.adapter;

import com.klasio.program.infrastructure.persistence.SpringDataProgramPlanRepository;
import com.klasio.tenant.application.port.PlansWithManagerCountPort;
import org.springframework.stereotype.Component;

import java.util.UUID;

@Component
public class PlansWithManagerCountAdapter implements PlansWithManagerCountPort {

    private final SpringDataProgramPlanRepository plans;

    public PlansWithManagerCountAdapter(SpringDataProgramPlanRepository plans) {
        this.plans = plans;
    }

    @Override
    public long countPlansWithManager(UUID tenantId) {
        return plans.countByTenantIdAndManagerIdIsNotNull(tenantId);
    }
}
