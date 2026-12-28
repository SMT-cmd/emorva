# Founder-attested recruitment-only clearance
The original failed personal age-assurance decision remains unchanged. The
strict verified-agent view, member discovery, roster, payout, payment, matching,
media and age-assurance checks are unchanged.

The additive member D1 migration creates an audit record for an already
approved, active recruiter whose founder physically verified their identity
and adult eligibility. Only the owner-authorized operator may create the
specific record; there is no public or self-service clearance endpoint.
Set AGENT_RECRUITMENT_CLEARANCES=approved in the existing feature bundle only
after the migration. Default is off. A clearance permits named member/Crown
signup attribution only, not adult discovery or verified-agent access. Existing
consent, slug uniqueness, email/Telegram identity, rejection, suspension and
revocation checks still apply. A grant can be revoked by setting revoked_at; the
original record is retained. Do not alter members.adult_assurance_status or add
an artificial provider decision.
