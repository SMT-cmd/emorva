export const onboardingAliasPattern=/^(?:[0-9a-f]{8}|[0-9a-f]{10}|[0-9a-f]{12}|[0-9a-f]{16})$/;
export const onboardingLinkHeaders={
 "cache-control":"no-store",
 "referrer-policy":"no-referrer",
 "x-robots-tag":"noindex, nofollow",
 "x-content-type-options":"nosniff"
};

export const onboardingLinkQuery={
 byAlias:`SELECT a.referral_code FROM agent_onboarding_aliases l
  JOIN website_verified_credit_agents a ON a.agent_id=l.agent_id WHERE l.alias=?`,
 byCode:`SELECT l.alias FROM website_verified_credit_agents a
  JOIN agent_onboarding_aliases l ON l.agent_id=a.agent_id WHERE a.referral_code=?`
};
