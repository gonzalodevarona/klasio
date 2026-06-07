package com.klasio.membership.application.service;

import com.klasio.membership.application.dto.ActivateMembershipCommand;
import com.klasio.membership.application.port.input.ActivateMembershipUseCase;
import com.klasio.membership.domain.model.Membership;
import com.klasio.membership.domain.port.MembershipRepository;
import com.klasio.shared.application.port.ManagersEnabledPort;
import com.klasio.shared.domain.DomainEvent;
import com.klasio.shared.infrastructure.exception.ManagerProgramMismatchException;
import com.klasio.shared.infrastructure.exception.MembershipNotFoundException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@Transactional
public class ActivateMembershipService implements ActivateMembershipUseCase {

    private final MembershipRepository membershipRepository;
    private final ApplicationEventPublisher eventPublisher;
    private final ManagersEnabledPort managersEnabledPort;

    public ActivateMembershipService(MembershipRepository membershipRepository,
                                     ApplicationEventPublisher eventPublisher,
                                     ManagersEnabledPort managersEnabledPort) {
        this.membershipRepository = membershipRepository;
        this.eventPublisher = eventPublisher;
        this.managersEnabledPort = managersEnabledPort;
    }

    @Override
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPERADMIN', 'MANAGER')")
    public Membership execute(ActivateMembershipCommand command) {
        Membership membership = membershipRepository
                .findById(command.tenantId(), command.membershipId())
                .orElseThrow(() -> new MembershipNotFoundException(
                        "Membership not found: " + command.membershipId()));

        // Manager-role guard: check that managers are enabled for this tenant and scope
        if ("MANAGER".equals(command.actorRole())) {
            if (!managersEnabledPort.isManagersEnabled(command.tenantId())) {
                throw new IllegalStateException(
                        "Manager activation is unavailable: the manager role is disabled for this tenant");
            }
            // Scope check: managers can only activate memberships in their own program
            if (command.managerProgramId() != null
                    && !command.managerProgramId().equals(membership.getProgramId())) {
                throw new ManagerProgramMismatchException(
                        "Manager is not authorized to activate memberships in program "
                                + membership.getProgramId());
            }
        }

        membership.activate(command.actorId());

        List<DomainEvent> events = List.copyOf(membership.getDomainEvents());
        membershipRepository.save(membership);
        membership.clearDomainEvents();
        events.forEach(eventPublisher::publishEvent);

        return membership;
    }
}
