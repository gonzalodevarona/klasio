package com.klasio.auth.application.service;

import com.klasio.auth.application.dto.AssignRoleCommand;
import com.klasio.auth.application.port.UserRepository;
import com.klasio.auth.domain.event.RoleAssignedEvent;
import com.klasio.auth.domain.exception.RoleElevationForbiddenException;
import com.klasio.auth.domain.model.Role;
import com.klasio.auth.domain.model.User;
import com.klasio.professor.domain.model.Professor;
import com.klasio.professor.domain.port.ProfessorRepository;
import com.klasio.shared.application.port.ManagersEnabledPort;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

@Service
public class AssignRoleService {

    private final UserRepository userRepository;
    private final ApplicationEventPublisher eventPublisher;
    private final ProfessorRepository professorRepository;
    private final ManagersEnabledPort managersEnabledPort;

    public AssignRoleService(UserRepository userRepository,
                             ApplicationEventPublisher eventPublisher,
                             ProfessorRepository professorRepository,
                             ManagersEnabledPort managersEnabledPort) {
        this.userRepository = userRepository;
        this.eventPublisher = eventPublisher;
        this.professorRepository = professorRepository;
        this.managersEnabledPort = managersEnabledPort;
    }

    @Transactional
    public void assign(AssignRoleCommand command) {
        User targetUser = userRepository.findById(command.targetUserId())
                .orElseThrow(() -> new IllegalArgumentException("User not found"));

        // Only SUPERADMIN and ADMIN can assign roles
        if (command.assignerRole() != Role.SUPERADMIN && command.assignerRole() != Role.ADMIN) {
            throw new RoleElevationForbiddenException(
                    "Role %s is not authorized to assign roles".formatted(command.assignerRole()));
        }

        // Hierarchy guard: assigner's role must be strictly above the target role
        if (!command.assignerRole().isAbove(command.newRole())) {
            throw new RoleElevationForbiddenException(
                    "Cannot assign role %s — your role %s is not above it"
                            .formatted(command.newRole(), command.assignerRole()));
        }

        // Tenant scope guard: non-SUPERADMIN can only assign within own tenant
        if (command.assignerRole() != Role.SUPERADMIN) {
            if (command.assignerTenantId() == null ||
                    !command.assignerTenantId().equals(targetUser.getTenantId())) {
                throw new RoleElevationForbiddenException(
                        "Cannot assign roles to users in a different tenant");
            }
        }

        // Managers-disabled guard: block MANAGER assignment when feature is disabled for the tenant
        if (command.newRole() == Role.MANAGER
                && !managersEnabledPort.isManagersEnabled(targetUser.getTenantId())) {
            throw new RoleElevationForbiddenException(
                    "Manager role is disabled for this tenant");
        }

        Role previousRole = targetUser.primaryRole();
        targetUser.assignRole(command.newRole());
        userRepository.save(targetUser);

        // When a user is assigned MANAGER (which implies PROFESSOR), ensure a professor
        // record exists so they appear in professor lists and can be assigned to classes.
        if (command.newRole() == Role.MANAGER &&
                professorRepository.findById(targetUser.getTenantId(), targetUser.getId()).isEmpty()) {
            Professor professor = Professor.createForManager(
                    targetUser.getId(), targetUser.getTenantId(),
                    targetUser.getFirstName(), targetUser.getLastName(), targetUser.getEmail(),
                    targetUser.getPhoneNumber(), targetUser.getIdentityDocumentType(),
                    targetUser.getIdentityNumber(), command.assignerId());
            professorRepository.save(professor);
        }

        eventPublisher.publishEvent(new RoleAssignedEvent(
                targetUser.getId(), targetUser.getTenantId(),
                previousRole, command.newRole(),
                command.assignerId(), Instant.now()));
    }
}
