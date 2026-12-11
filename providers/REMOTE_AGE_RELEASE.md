# Remote 18+ release checklist

Keep ordinary account setup separate from adult-introduction eligibility. Google
sign-in and the member age declaration are not age proof. Sandbox/test approvals
never update a real member. No provider key, document, selfie, birth date, or hosted
session link belongs in the repository or application logs.

## What members should see before leaving Emorva

> To request or accept an adult introduction, verify that you’re 18 or older.
> ProofAge checks your ID and a live selfie in its secure window. Emorva uses the
> verification result and does not receive your ID image or birth date through
> this check. Return to Emorva to see your result. If it’s wrong or you can’t
> complete the check, use the privacy/help contact to ask for review.

Publish only after replacing the privacy notice’s placeholder content with
the operator’s verified legal name, business location and privacy contact,
documenting the lawful basis, processor/transfer arrangement, evidence and result
retention, and appeal/deletion channels. ProofAge Private mode must have both
discard evidence and omit device fingerprint enabled. Review whether a DPIA
is required before production processing. See NDPA sections 27–28 and NDPC
GAID 2025 articles 27–28.

## Evidence for Live

1. Use separately issued credentials and an isolated account-bound test session.
2. Confirm Nigerian document coverage in the real hosted flow and an authenticated
   ID-based 18+ decision. A simulation proves the interface, not document support
   or real-world accuracy. Do not treat a browser return as a pass.
3. Keep ProofAge’s payment method absent and enforce the app cap. Do not silently
   switch to any paid provider when a cap is hit. Didit on the existing Gmail
   login is Sandbox-only unless real free credit is independently confirmed.
4. Verify rate-limiting, re-entry on return, decline and expiry handling, and
   check that no test provider can update live member eligibility. Enable the
   production service binding and age-check flag separately from any matching,
   payment, moderation or consent releases.
