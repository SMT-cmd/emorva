const primary = new Set(["emorva.afrinethub.com.ng", "emorva.pages.dev"]);
export const crownProductionHost = hostname => primary.has(hostname);
export const crownPracticeHost = hostname => /^(?:work-crown-voting-preview-20|[a-f0-9]{8})\.emorva\.pages\.dev$/.test(hostname);
