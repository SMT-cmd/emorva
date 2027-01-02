import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";

const directory = new URL("../database/", import.meta.url);
// Release-managed, separate from the member database and preview/practice fixtures.
const isolatedSchema = ["staged/crown-rules-revisions.sql","staged/crown-build-wave-live.sql","staged/crown-agent-measurement.sql","staged/crown-agent-surplus-review.sql","staged/crown-direct-paystack.sql","staged/crown-onboarding-schedule.sql","staged/crown-channel-announcements.sql","staged/crown-fyl-announcement-consents.sql","staged/crown-portrait-positions-live.sql","staged/crown-declined-portrait-permits.sql","staged/crown-replacement-notices.sql","staged/crown-direct-payment-refresh.sql"];
const previousSchema = ["schema.sql", "0002_member_features.sql"];
const stagedReview = [
  "staged/agent-flyer-queue.sql",
  "staged/channel-flyer-reposts.sql",
  "staged/member-directory-portraits.sql",
  "staged/agent-flyer-checks.sql",
  "0003_connection_workflow.sql",
  "staged/agent-credit-ledger.sql",
  "staged/agent-applications.sql",
  "staged/email-web-session.sql",
  "staged/founder-signin.sql",
  "staged/telegram-web-session.sql",
  "staged/telegram-account-link.sql",
  "staged/telegram-account-link-reservation.sql",
  "staged/telegram-founder-pairing.sql",
  "staged/free-availability.sql",
  "staged/discovery-waiting.sql",
  "staged/browser-alerts.sql",
  "staged/telegram-media-consent.sql",
  "staged/operations-roles.sql",
  "staged/profile-media-moderation.sql",
  "staged/web-credit-spending.sql",
  "staged/website-paid-workflow.sql",
  "staged/website-credit-recovery.sql",
  "staged/member-blocking.sql",
  "staged/member-age-assurance.sql",
  "staged/manual-age.sql",
  "staged/review-clearance.sql",
  "staged/member-crown-replacement-notices.sql",
  "staged/signup-progress.sql",
  "staged/crown-eligibility-declarations.sql",
  "staged/whatsapp-group.sql",
  "staged/community.sql",
  "staged/community-partner.sql",
  "staged/community-crown-partner-slots.sql",
  "staged/age-alerts.sql",
  "staged/age-alert-checks.sql",
  "staged/member-age-declaration.sql",
  "staged/member-media-scan.sql",
  "staged/member-media-withdrawal.sql",
  "staged/website-topups.sql",
  "staged/agent-contact-links.sql",
  "staged/member-support.sql",
  "staged/member-support-outcomes.sql",
  "staged/telegram-profile-album.sql",
  "staged/telegram-album-upload-consent.sql",
  "staged/telegram-community-invitations.sql",
  "staged/telegram-channel-welcome.sql",
  "staged/telegram-channel-engagement.sql",
  "staged/telegram-crown-gallery-replacement.sql",
  "staged/telegram-crown-gallery-preview-edit.sql",
  "staged/telegram-onboarding-update.sql",
  "staged/telegram-onboarding-concise-edit.sql",
  "staged/telegram-agent-assistant.sql",
  "staged/telegram-agent-checkin.sql",
  "staged/website-two-payer-checkout.sql",
  "staged/website-intro-exchange.sql",
  "staged/website-introduction-contacts.sql",
  "staged/website-cash-pricing.sql",
  "staged/website-direct-cash-pricing-selection.sql",
  "staged/website-build-wave-introductions.sql",
  "staged/website-paystack-introductions.sql",
  "staged/website-founder-direct-connections.sql",
  "staged/website-paystack-agent-bindings.sql",
  "staged/website-agent-payout-recruitment.sql",
  "staged/website-paystack-recruiter-split.sql",
  "staged/website-agent-network-scope.sql",
  "staged/website-agent-recruiter-network-eligibility.sql",
  "staged/member-location.sql",
  "staged/agent-onboarding-aliases.sql",
  "staged/agent-signup-provenance.sql",
  "staged/agent-public-slugs.sql",
  "staged/agent-recruitment-clearances.sql",
  "staged/website-agent-roster.sql",
  "staged/website-paystack-manual-introductions.sql",
  "staged/founder-personal-credits.sql",
  "crown-practice.sql",
  "crown-preview.sql",
  "staged/crown-portrait-positions.sql",
  "staged/crown-portrait-positions-practice.sql",
  "staged/member-invitations.sql",
  "staged/telegram-member-guide.sql",
  "staged/telegram-historical-guide-invites.sql",
  "staged/telegram-historical-guide-recovery.sql",
];

function apply(db, files) {
  for (const file of files) {
    assert.doesNotThrow(() => db.exec(readFileSync(new URL(file, directory), "utf8")), file);
  }
}

function assertHealthy(db) {
  assert.equal(db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
}

test("the Pages migration order includes every schema file and builds a fresh disposable database", (t) => {
  const allFiles = [...previousSchema, ...stagedReview];
  const filesOnDisk = readdirSync(directory, {recursive:true})
    .map(file => file.replaceAll("\\", "/")).filter(file => file.endsWith(".sql"));
  assert.deepEqual([...allFiles,...isolatedSchema].toSorted(), filesOnDisk.toSorted());
  const db = new DatabaseSync(":memory:");
  t.after(()=>db.close());
  apply(db, allFiles);
  assertHealthy(db);
});

test("the Pages migration order upgrades the populated previous schema without changing members or credits", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(()=>db.close());
  apply(db, previousSchema);
  db.exec(`INSERT INTO members(id,telegram_user_id) VALUES ('existing', '10001');
    INSERT INTO member_profiles(member_id,public_name,city) VALUES ('existing','Fixture','Lagos');
    INSERT INTO wallets(id,member_id,kind,currency,balance) VALUES ('wallet','existing','search','SEARCH',45);
    INSERT INTO ledger_entries(id,wallet_id,amount,source,idempotency_key) VALUES ('grant','wallet',45,'fixture','fixture-grant');
    INSERT INTO profile_media(id,member_id,media_type,audience) VALUES ('media','existing','photo','hidden');`);
  apply(db, stagedReview);
  assertHealthy(db);
  assert.deepEqual({...db.prepare(`SELECT status,adult_assurance_status,telegram_user_id,
    public_name,city,visibility,balance,amount,moderation_status,audience,storage_key
    FROM members JOIN member_profiles ON member_profiles.member_id=members.id
    JOIN wallets ON wallets.member_id=members.id JOIN ledger_entries ON ledger_entries.wallet_id=wallets.id
    JOIN profile_media ON profile_media.member_id=members.id WHERE members.id='existing'`).get()}, {
    status:"pending", adult_assurance_status:"unverified", telegram_user_id:"10001",
    public_name:"Fixture", city:"Lagos", visibility:"hidden", balance:45, amount:45,
    moderation_status:"pending", audience:"hidden", storage_key:null,
  });
});
