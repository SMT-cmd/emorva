# Private media screening bridge
This worker adapts Emorva's existing scanner service binding to an approved private HTTPS scanner. It sends only raw file bytes, MIME type, and the scanner credential. It does not forward member IDs, cookies, names, URLs supplied by members, or other headers.

The upstream must implement the same outcome contract: return HTTP 204 only after a complete scan, 422 for a rejected file, and any other status on failure. Redirects are not followed. The bridge is not an antivirus engine and does not replace the delegated moderation step.

Use a provider or scanner you control with the approved private retention policy. Set the exact endpoint and a narrowly scoped credential, keep the Worker without a public route, and bind it as `PROFILE_MEDIA_SCANNER` in Preview first. Keep media off until controlled accept/reject/unavailable checks can be run. Do not route real uploads to the test double.
