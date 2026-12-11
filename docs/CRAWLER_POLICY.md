# Automated access and copying

Emorva's public [terms](/terms#automated-use) prohibit unauthorized automated collection, mirroring, AI use and reverse engineering, subject to applicable law. The production `robots.txt` disallows listed AI crawlers, and Pages rejects those declared clients on HTML and API reads with a plain-language 403. Ordinary search engines can index marketing pages; account pages, private endpoints and short onboarding links are not advertised to crawlers.

Static scripts, styles, icons and media used by public marketing pages stay on Pages' static-asset path; they don't generate extra Function executions. Telegram webhooks and sign-in remain unchanged. Private records are protected by server-side authentication, consent and access rules, independent of crawler instructions.

A visitor or crawler can still copy material intentionally shown in public. A user-agent rule does not prove the visitor's identity. If persistent scraping is observed on a custom hostname, apply targeted edge rate limits or bot rules and test the browser, Telegram and legitimate search traffic first.
