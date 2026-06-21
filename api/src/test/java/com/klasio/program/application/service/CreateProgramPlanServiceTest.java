package com.klasio.program.application.service;

import com.klasio.program.application.dto.CreateProgramPlanCommand;
import com.klasio.program.domain.model.ProgramModality;
import com.klasio.program.domain.model.ProgramPlan;
import com.klasio.program.domain.port.ProgramPlanRepository;
import com.klasio.program.domain.port.ProgramRepository;
import com.klasio.shared.application.port.ManagersEnabledPort;
import com.klasio.shared.infrastructure.exception.ProgramNotFoundException;
import com.klasio.shared.infrastructure.exception.ProgramPlanNameAlreadyExistsException;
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
class CreateProgramPlanServiceTest {

    @Mock private ProgramRepository programRepository;
    @Mock private ProgramPlanRepository planRepository;
    @Mock private ApplicationEventPublisher eventPublisher;
    @Mock private ManagersEnabledPort managersEnabledPort;

    private CreateProgramPlanService service;

    private static final UUID TENANT_ID = UUID.randomUUID();
    private static final UUID PROGRAM_ID = UUID.randomUUID();
    private static final UUID MANAGER_ID = UUID.randomUUID();
    private static final UUID CREATED_BY = UUID.randomUUID();

    @BeforeEach
    void setUp() {
        service = new CreateProgramPlanService(programRepository, planRepository, eventPublisher, managersEnabledPort);
    }

    private com.klasio.program.domain.model.Program stubProgram() {
        return com.klasio.program.domain.model.Program.create(TENANT_ID, "Test Program", null, CREATED_BY);
    }

    private CreateProgramPlanCommand commandWith(UUID managerId) {
        return new CreateProgramPlanCommand(
                TENANT_ID, PROGRAM_ID, "4 Hours", "HOURS_BASED",
                new BigDecimal("90000"), 4, Collections.emptyList(), managerId, CREATED_BY);
    }

    @Nested
    @DisplayName("when managers are enabled")
    class ManagersEnabled {

        @BeforeEach
        void enableManagers() {
            when(managersEnabledPort.isManagersEnabled(TENANT_ID)).thenReturn(true);
        }

        @Test
        @DisplayName("should create plan when managerId is provided")
        void execute_withManagerId_createsPlan() {
            when(programRepository.findById(TENANT_ID, PROGRAM_ID)).thenReturn(Optional.of(stubProgram()));
            when(planRepository.existsByNameInProgram(PROGRAM_ID, "4 Hours")).thenReturn(false);

            ProgramPlan result = service.execute(commandWith(MANAGER_ID));

            assertThat(result.getManagerId()).isEqualTo(MANAGER_ID);
        }

        @Test
        @DisplayName("should reject null managerId when managers are enabled")
        void execute_withNullManagerId_throwsIllegalArgument() {
            when(programRepository.findById(TENANT_ID, PROGRAM_ID)).thenReturn(Optional.of(stubProgram()));
            when(planRepository.existsByNameInProgram(PROGRAM_ID, "4 Hours")).thenReturn(false);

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
        @DisplayName("should create plan without managerId when managers are disabled")
        void execute_withNullManagerId_createsPlan() {
            when(programRepository.findById(TENANT_ID, PROGRAM_ID)).thenReturn(Optional.of(stubProgram()));
            when(planRepository.existsByNameInProgram(PROGRAM_ID, "4 Hours")).thenReturn(false);

            ProgramPlan result = service.execute(commandWith(null));

            assertThat(result.getManagerId()).isNull();
        }
    }

    @Nested
    @DisplayName("guard checks (program existence and name uniqueness)")
    class GuardChecks {

        @Test
        @DisplayName("should throw ProgramNotFoundException when program does not exist")
        void execute_whenProgramNotFound_throws() {
            when(programRepository.findById(TENANT_ID, PROGRAM_ID)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> service.execute(commandWith(MANAGER_ID)))
                    .isInstanceOf(ProgramNotFoundException.class);
        }

        @Test
        @DisplayName("should throw ProgramPlanNameAlreadyExistsException when name is duplicate")
        void execute_whenNameDuplicate_throws() {
            when(programRepository.findById(TENANT_ID, PROGRAM_ID)).thenReturn(Optional.of(stubProgram()));
            when(planRepository.existsByNameInProgram(PROGRAM_ID, "4 Hours")).thenReturn(true);

            assertThatThrownBy(() -> service.execute(commandWith(MANAGER_ID)))
                    .isInstanceOf(ProgramPlanNameAlreadyExistsException.class);
        }
    }
}
