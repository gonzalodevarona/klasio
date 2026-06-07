package com.klasio.tenant.application.dto;

import java.util.UUID;

public record SetManagersEnabledCommand(String slug, boolean enabled, UUID actorId) {}
