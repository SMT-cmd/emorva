# Private media screening bridge
This worker adapts Emorva's existing scanner service binding to an approved private HTTPS scanner. It sends only raw file bytes, MIME type, and the scanner credential. It does not forward member IDs, cookies, names, URLs supplied by members, or other headers.

The upstream must implement the same outcome contract: return HTTP 204 only after a complete scan, 422 for a rejected file, and any other status on failure. Redirects are not followed. The bridge is not an antivirus engine and does not replace the delegated moderation step.

Use a provider or scanner you control with the approved private retention policy. Set the exact endpoint and a narrowly scoped credential, keep the Worker without a public route, and bind it as `PROFILE_MEDIA_SCANNER` in Preview first. Keep media off until controlled accept/reject/unavailable checks can be run. Do not route real uploads to the test double.

## Local integration check

Run `node --test tests/member-safety-release.test.js tests/private-scanner-bridge.test.js`. The synthetic scanner is called through the actual upload handler and private service interface, with a disposable database and an in-memory R2 double. Rejection, timeout, provider errors, and unexpected success or redirect responses never persist bytes or a scan proof. A confirmed clean result creates hidden media linked to the stored object's ETag; an authorized reviewer must open the exact object before approving it. This does not check a live provider or a deployed service binding.
