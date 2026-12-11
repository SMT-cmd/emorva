# Telegram profile album and website introductions

The existing R2 profile-media moderation and private sharing workflows are unchanged. This album stores Telegram file references separately. It does not create a public profile gallery or fetch, copy, attach to email, or serve media through the website. Uploading does not verify anyone's age.

1. Link Telegram to an active Emorva account, pass age assurance, and start a private chat with the official bot.
2. Send up to five ordinary photos (8 MiB each) and five short videos (20 MiB, 30 seconds each). The bot accepts original photo/video messages, not forwards, documents, animations or video notes. New files remain private even if other files were already shared.
3. Type `/sharealbum` to share the current files when you **send** or **accept** a website interest request. The finder’s current selected files can go to the invited member first. The invited member’s selected files can go back only after that member accepts. The receiver must have linked Telegram and explicitly opted into website Telegram updates, and both sides still pass age, expiry, state and member-block checks.
4. Type `/album` to see how many items are stored and enabled for sharing; `/privatealbum` disables future sharing; `/clearalbum` removes stored bot file references. Clearing does not erase original or previously delivered Telegram messages. The bot requests Telegram’s forwarding/saving protection but cannot prevent copies made outside the app. The website inbox remains the alternative for a member who cannot use Telegram.
5. Any fees, final connection confirmation and phone permission are separate website actions. Telegram does not initiate a purchase or reveal contact details.

## Release checks

Apply `database/staged/telegram-profile-album.sql` after the website workflow and member-blocking schemas. Keep `TELEGRAM_PROFILE_ALBUM_ENABLED` unset/false until this schema and the connected website request and decision handlers are in the same release. The album requires `MEMBER_BLOCKING_GUARDS_REQUIRED=true`, the existing Telegram bot and private webhook configuration, and the website notification consent schema.

Use two authorized verified adult test accounts and test media. Verify that only account B gets the finder’s album; once B accepts on the website, only A gets B’s album. Test the inbox fallback, withdraw sharing on one account, block the pair, and verify that no new private media is sent on retry. Do not send a new photo to an old interest request. Confirm that a paused member is not discoverable and that the website treats consent to a connection, checkout and phone sharing separately.

An interrupted delivery may have reached Telegram even if its response was lost. The same private album is never automatically re-sent after an ambiguous network outcome; inspect the private inbox instead. Never log bot URLs with the embedded token, file IDs, or recipient identifiers.
