package com.klasio.shared.infrastructure.exception;

public class ManagersInUseException extends RuntimeException {
    private final long activeManagers;
    private final long plansWithManager;
    private final long pendingActivationMemberships;

    public ManagersInUseException(long activeManagers, long plansWithManager,
                                  long pendingActivationMemberships) {
        super("Cannot disable managers while the tenant has active managers, plans with an "
                + "assigned manager, or memberships awaiting manager activation.");
        this.activeManagers = activeManagers;
        this.plansWithManager = plansWithManager;
        this.pendingActivationMemberships = pendingActivationMemberships;
    }

    public long getActiveManagers() { return activeManagers; }
    public long getPlansWithManager() { return plansWithManager; }
    public long getPendingActivationMemberships() { return pendingActivationMemberships; }
}
