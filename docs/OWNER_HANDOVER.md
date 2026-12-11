# Emorva owner handover

Use this page to take over the existing Emorva app. The source of record is `main` in SMT-cmd/emorva. Cloudflare Pages project `emorva` deploys it to [emorva.afrinethub.com.ng](https://emorva.afrinethub.com.ng). Keep production and Preview D1 and R2 separate.

## Run the software before inviting people

From `main`, with Node 24:

```sh
npm ci
npm ci --prefix providers/supabase-email
node scripts/release/local-acceptance.mjs
npm run lab:paid-flow
```

Open <http://127.0.0.1:18273>. In the lab both people are fictional, pre-verified adults. Test discovery, request, mutual acceptance, credit funding and receipt recovery, contact sharing and withdrawal. The age switch also has a separate signup demonstration. A declaration does not become verification. Add `--browser` to the acceptance command, following [browser setup](RELEASE_ACCEPTANCE.md), for the complete phone/desktop checks.

## Bring in real testers

Use the existing Cloudflare Preview pilot and only the tester accounts you choose. Do not reuse production member records or move real money in the pilot.

1. **Sign-in:** Use the [email setup](EMAIL_SIGNIN.md) to restrict new accounts at both the app and Supabase, connect the verified Emorva sender and confirm delivery of one signup code and one reset code before inviting anyone. Confirm Telegram account linking from a real phone if the cohort will use Telegram. Production Resend delivery logs contain successful branded signup and reset emails. Preview enrollment is separate; verify the exact tester route before sending invitations.
2. **Adult introductions:** Follow the [age handoff](AGE_HANDOFF.md). Keep adult matching off until the live service returns an authenticated 18+ pass for the intended users. For a legitimate provider, use a separate live workspace and do not store identity images or reuse test approvals as real proof.
3. **Media and support:** Apply the pending D1 migrations in [the tracked migration order](../tests/pages-migrations.test.js). Use the [Telegram album runbook](CONNECTION_FLOW_V2.md) for ordinary photos and videos and the [support runbook](MEMBER_SUPPORT.md) for reports. The [scanner connector](../providers/media-scan/README.md) is only for separately enabled website file uploads. Verify that withdrawing a photo or video stops access in Emorva. It does not erase retained records or copies already shared outside Emorva.
4. **Test the full journey:** With two approved testers, run discovery → interest → accept → each person reviews their own test fee → both confirm → recover each receipt → both consent → share → withdraw. Check blocking and reporting from a separate staff account. Keep real payments closed.

The code and synthetic acceptance flow are ready to hand over. **The public commercial launch is not signed off.** Production age results, a real Telegram album check, active Trust & Safety staffing, the final privacy notice/deletion process, and the real-user pilot are separate checks. The additive support and media-withdrawal schema is applied to production. The local scanner option is described in the media setup; it does not mark a scan approved unless the real engine returns a clean result. Keep credentials out of GitHub and chat.
