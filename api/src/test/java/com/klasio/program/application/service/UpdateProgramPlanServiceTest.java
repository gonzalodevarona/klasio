package com.klasio.program.application.service;

import com.klasio.program.application.dto.UpdateProgramPlanCommand;
import com.klasio.program.domain.model.ProgramModality;
import com.klasio.program.domain.model.ProgramPlan;
import com.klasio.program.domain.port.ProgramPlanRepository;
import com.klasio.shared.application.port.ManagersEnabledPort;
import com.klasio.shared.infrastructure.exception.ProgramPlanNameAlreadyExistsException;
import com.klasio.shared.infrastructure.exception.ProgramPlanNotFoundException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.util.Collections;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class UpdateProgramPlanServiceTest {

    @Mock private ProgramPlanRepository planRepository;
    @Mock private ApplicationEventPublisher eventPublisher;
    @Mock private ManagersEnabledPort managersEnabledPort;

    private UpdateProgramPlanService service;

    private static final UUID TENANT_ID = UUID.randomUUID();
    private static final UUID PROGRAM_ID = UUID.randomUUID();
    private static final UUID MANAGER_ID = UUID.randomUUID();
    private static final UUID UPDATED_BY = UUID.randomUUID();

    private ProgramPlan existingPlan;
    private UUID planId;

    @BeforeEach
    void setUp() {
        service = new UpdateProgramPlanService(planRepository, eventPublisher, managersEnabledPort);

        existingPlan = ProgramPlan.create(
                PROGRAM_ID, TENANT_ID, "Original Plan", ProgramModality.HOURS_BASED,
                new BigDecimal("90000"), 4, Collections.emptyList(), MANAGER_ID, UPDATED_BY);
        planId = existingPlan.getId().value();
    }

    private UpdateProgramPlanCommand commandWith(UUID managerId) {
        return new UpdateProgramPlanCommand(
                TENANT_ID, PROGRAM_ID, planId, "Updated Plan",
                new BigDecimal("100000"), 8, Collections.emptyList(), managerId, UPDATED_BY);
    }

    @Nested
    @DisplayName("when managers are enabled")
    class ManagersEnabled {

        @BeforeEach
        void enableManagers() {
            when(managersEnabledPort.isManagersEnabled(TENANT_ID)).thenReturn(true);
        }

        @Test
        @DisplayName("should update plan when managerId is provided")
        void execute_withManagerId_updatesPlan() {
            UUID newManagerId = UUID.randomUUID();
            when(planRepository.findById(TENANT_ID, planId)).thenReturn(Optional.of(existingPlan));
            when(planRepository.existsByNameInProgramExcluding(PROGRAM_ID, "Updated Plan", planId)).thenReturn(false);

            ProgramPlan result = service.execute(commandWith(newManagerId));

            assertThat(result.getManagerId()).isEqualTo(newManagerId);
        }

        @Test
        @DisplayName("should reject null managerId when managers are enabled")
        void execute_withNullManagerId_throwsIllegalArgument() {
            when(planRepository.findById(TENANT_ID, planId)).thenReturn(Optional.of(existingPlan));
            when(planRepository.existsByNameInProgramExcluding(PROGRAM_ID, "Updated Plan", planId)).thenReturn(false);

            assertThatThrownBy(() -> service.execute(commandWith(null)))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessage("Manager id is required when the manager role is enabled");
        }
    }

    @Nested
    @DisplayName("when managers are disabled")
    class ManagersDisabled {

        @BeforeEach
        void disableManagers() {
            when(managersEnabledPort.isManagersEnabled(TENANT_ID)).thenReturn(false);
        }

        @Test
        @DisplayName("should update plan without managerId when managers are disabled")
        void execute_withNullManagerId_updatesPlan() {
            when(planRepository.findById(TENANT_ID, planId)).thenReturn(Optional.of(existingPlan));
            when(planRepository.existsByNameInProgramExcluding(PROGRAM_ID, "Updated Plan", planId)).thenReturn(false);

            ProgramPlan result = service.execute(commandWith(null));

            assertThat(result.getManagerId()).isNull();
        }
    }

    @Nested
    @DisplayName("guard checks")
    class GuardChecks {

        @Test
        @DisplayName("should throw ProgramPlanNotFoundException when plan does not exist")
        void execute_whenPlanNotFound_throws() {
            when(planRepository.findById(TENANT_ID, planId)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> service.execute(commandWith(MANAGER_ID)))
                    .isInstanceOf(ProgramPlanNotFoundException.class);
        }

        @Test
        @DisplayName("should throw ProgramPlanNameAlreadyExistsException when name is duplicate")
        void execute_whenNameDuplicate_throws() {
            when(planRepository.findById(TENANT_ID, planId)).thenReturn(Optional.of(existingPlan));
            when(planRepository.existsByNameInProgramExcluding(PROGRAM_ID, "Updated Plan", planId)).thenReturn(true);

            assertThatThrownBy(() -> service.execute(commandWith(MANAGER_ID)))
                    .isInstanceOf(ProgramPlanNameAlreadyExistsException.class);
        }
    }
}
