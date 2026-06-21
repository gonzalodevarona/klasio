package com.klasio.tenant.domain.model;

import com.klasio.shared.domain.DomainEvent;
import com.klasio.tenant.domain.event.TenantCreated;
import com.klasio.tenant.domain.event.TenantDeactivated;
import com.klasio.tenant.domain.event.TenantSelfRegistrationToggled;
import com.klasio.tenant.domain.event.TenantManagersDisabled;
import com.klasio.tenant.domain.event.TenantManagersEnabled;

import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

public class Tenant {

    private final TenantId id;
    private final TenantSlug slug;
    private final String name;
    private final String discipline;
    private final String language;
    private final String timezone;
    private final String logoKey;
    private final ContactInfo contactInfo;
    private TenantStatus status;
    private final Instant createdAt;
    private final UUID createdBy;
    private Instant deactivatedAt;
    private UUID deactivatedBy;
    private boolean selfRegistrationEnabled;
    private boolean managersEnabled;

    private final List<DomainEvent> domainEvents = new ArrayList<>();

    private Tenant(TenantId id, TenantSlug slug, String name, String discipline,
                   String language, String timezone, String logoKey, ContactInfo contactInfo,
                   TenantStatus status, Instant createdAt, UUID createdBy,
                   Instant deactivatedAt, UUID deactivatedBy, boolean selfRegistrationEnabled,
                   boolean managersEnabled) {
        this.id = id;
        this.slug = slug;
        this.name = name;
        this.discipline = discipline;
        this.language = language;
        this.timezone = timezone;
        this.logoKey = logoKey;
        this.contactInfo = contactInfo;
        this.status = status;
        this.createdAt = createdAt;
        this.createdBy = createdBy;
        this.deactivatedAt = deactivatedAt;
        this.deactivatedBy = deactivatedBy;
        this.selfRegistrationEnabled = selfRegistrationEnabled;
        this.managersEnabled = managersEnabled;
    }

    public static Tenant create(String name, String discipline, String language,
                                String timezone, TenantSlug slug, ContactInfo contactInfo,
                                UUID createdBy, String logoKey, boolean selfRegistrationEnabled,
                                boolean managersEnabled) {
        Objects.requireNonNull(contactInfo, "Contact info must not be null");
        validateNotBlank(name, "Name");
        validateNotBlank(discipline, "Discipline");
        validateNotBlank(timezone, "Timezone");
        try {
            ZoneId.of(timezone);
        } catch (java.time.DateTimeException e) {
            throw new IllegalArgumentException("Invalid timezone identifier: " + timezone, e);
        }

        Instant now = Instant.now();
        TenantId id = TenantId.generate();

        Tenant tenant = new Tenant(id, slug, name, discipline, language, timezone, logoKey,
                contactInfo, TenantStatus.ACTIVE, now, createdBy, null, null, selfRegistrationEnabled,
                managersEnabled);

        tenant.domainEvents.add(new TenantCreated(id.value(), slug.value(), name, createdBy, now));
        return tenant;
    }

    /**
     * Convenience overload for callers that do not pass managersEnabled (defaults to true).
     */
    public static Tenant create(String name, String discipline, String language,
                                String timezone, TenantSlug slug, ContactInfo contactInfo,
                                UUID createdBy, String logoKey, boolean selfRegistrationEnabled) {
        return create(name, discipline, language, timezone, slug, contactInfo, createdBy, logoKey,
                selfRegistrationEnabled, true);
    }

    /**
     * Convenience overload for callers that pass neither flag (both default to true).
     */
    public static Tenant create(String name, String discipline, String language,
                                String timezone, TenantSlug slug, ContactInfo contactInfo,
                                UUID createdBy, String logoKey) {
        return create(name, discipline, language, timezone, slug, contactInfo, createdBy, logoKey,
                true, true);
    }

    public static Tenant reconstitute(TenantId id, TenantSlug slug, String name,
                                      String discipline, String language, String timezone,
                                      String logoKey, ContactInfo contactInfo,
                                      TenantStatus status, Instant createdAt, UUID createdBy,
                                      Instant deactivatedAt, UUID deactivatedBy,
                                      boolean selfRegistrationEnabled, boolean managersEnabled) {
        return new Tenant(id, slug, name, discipline, language, timezone, logoKey, contactInfo,
                status, createdAt, createdBy, deactivatedAt, deactivatedBy, selfRegistrationEnabled,
                managersEnabled);
    }

    /**
     * Convenience overload for callers that only pass selfRegistrationEnabled (managersEnabled defaults to true).
     */
    public static Tenant reconstitute(TenantId id, TenantSlug slug, String name,
                                      String discipline, String language, String timezone,
                                      String logoKey, ContactInfo contactInfo,
                                      TenantStatus status, Instant createdAt, UUID createdBy,
                                      Instant deactivatedAt, UUID deactivatedBy,
                                      boolean selfRegistrationEnabled) {
        return reconstitute(id, slug, name, discipline, language, timezone, logoKey, contactInfo,
                status, createdAt, createdBy, deactivatedAt, deactivatedBy, selfRegistrationEnabled, true);
    }

    public boolean isSelfRegistrationEnabled() { return selfRegistrationEnabled; }

    public void setSelfRegistration(boolean enabled, UUID actorId) {
        if (this.selfRegistrationEnabled == enabled) return;
        this.selfRegistrationEnabled = enabled;
        domainEvents.add(new TenantSelfRegistrationToggled(
                id.value(), slug.value(), enabled, actorId, Instant.now()));
    }

    public void deactivate(UUID deactivatedBy) {
        if (this.status != TenantStatus.ACTIVE) {
            throw new IllegalStateException("Tenant is already inactive");
        }
        Instant now = Instant.now();
        this.status = TenantStatus.INACTIVE;
        this.deactivatedAt = now;
        this.deactivatedBy = deactivatedBy;
        domainEvents.add(new TenantDeactivated(id.value(), deactivatedBy, now));
    }

    public void enableManagers(UUID actorId) {
        if (this.managersEnabled) return;
        this.managersEnabled = true;
        domainEvents.add(new TenantManagersEnabled(id.value(), actorId, false, true, Instant.now()));
    }

    public void disableManagers(UUID actorId) {
        if (!this.managersEnabled) return;
        this.managersEnabled = false;
        domainEvents.add(new TenantManagersDisabled(id.value(), actorId, true, false, Instant.now()));
    }

    public boolean isManagersEnabled() { return managersEnabled; }

    public List<DomainEvent> getDomainEvents() { return Collections.unmodifiableList(domainEvents); }
    public void clearDomainEvents() { domainEvents.clear(); }
    public TenantId getId() { return id; }
    public TenantSlug getSlug() { return slug; }
    public String getName() { return name; }
    public String getDiscipline() { return discipline; }
    public String getLanguage() { return language; }
    public String getTimezone() { return timezone; }
    public String getLogoKey() { return logoKey; }
    public ContactInfo getContactInfo() { return contactInfo; }
    public TenantStatus getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }
    public UUID getCreatedBy() { return createdBy; }
    public Instant getDeactivatedAt() { return deactivatedAt; }
    public UUID getDeactivatedBy() { return deactivatedBy; }

    private static void validateNotBlank(String value, String fieldName) {
        if (value == null || value.isBlank())
            throw new IllegalArgumentException("%s must not be blank".formatted(fieldName));
    }
}
