# Supabase dashboard: e-mail confirmation and password recovery (do this yourself — I have not changed anything)

Project: **authentication project** `nzjdyqugpapamxrfjara` only. Menu names move around between dashboard versions; the wording below is what to look for.
References: [Auth SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Email templates](https://supabase.com/docs/guides/auth/auth-email-templates) · [Rate limits](https://supabase.com/docs/guides/auth/rate-limits) · [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).

## 0. Before you change anything
Screenshot (or copy the text of) the current Site URL, Redirect URLs, both e-mail templates, SMTP settings and rate limits, so every change can be undone.
Use a spare address you control (for example `yourname+rctest1@gmail.com`) for tests, and delete the throw-away user afterwards (Authentication → Users).

## 1. The most likely cause of the original registration failures: the built-in e-mail sender
Supabase's default sender is for testing only: it **delivers only to addresses on your Supabase team** and is limited to **2 e-mails per hour**. A real coach registering would never receive the confirmation e-mail (and e-mail confirmation is on). The app cannot fix that.
**You need a custom SMTP provider** — free tiers exist (for example Brevo's free plan, about 300 e-mails/day, or Resend's free plan; check their current limits and terms). Needs an account with the provider and, for good deliverability, a sending address on a domain you control with SPF/DKIM set up. Using a Gmail address as the sender will land in spam.
Dashboard → **Authentication → Emails → SMTP Settings** → turn on **Enable custom SMTP** and enter: sender e-mail, sender name ("RugbyCoach.AI"), host, port (587 or 465), username, password/API key. **Disable link/click tracking in the provider** (it rewrites the link and breaks the one-time token).
Then Authentication → **Rate Limits**: after SMTP is on, the e-mail limit is configurable; the documented default is about 30 new users per hour. Set it to something safe (30 is fine for now).
**Decision needed from you:** which provider and which sender domain. I recommend finishing this step first: nothing else works for real users without it.

## 2. URL configuration
Authentication → **URL Configuration**.
* **Site URL:** must be a real https address, not `localhost`. Use `https://coachnickscott-star.github.io/ruck-app/` (the page that hosts the privacy policy) unless you have a better one. It is only a fallback; the app passes its own redirect.
* **Redirect URLs → Add URL:** `ai.rugbycoach.app://auth-callback` (exactly; no trailing slash, no wildcard). Save.
Without this entry the link in the e-mail falls back to the Site URL and never returns to the app.

## 3. Turn confirmation on and set sensible rules
Authentication → **Sign In / Providers → Email** (provider settings):
* **Enable Email provider:** on.  **Confirm email:** on (the app is built for this: "Check your e-mail", resend with a cooldown).
* **Minimum password length:** 8 (the app already enforces 8; the Supabase default is 6, so without this a direct API call could create weaker passwords).
* **Email OTP expiration:** 3600 seconds (1 hour) is fine; do not exceed it.  **Email OTP length:** 6.
* **Secure password change / "Secure email change":** leave at defaults.
* Leaked-password protection is a paid-plan feature; skip it.
* Optional later: CAPTCHA (Cloudflare Turnstile is free) to curb sign-up abuse.

## 4. E-mail templates
Authentication → **Emails → Templates**. Edit these two and press Save for each.
The app uses PKCE. **Keep `{{ .ConfirmationURL }}`** (Supabase verifies, then sends the phone to `ai.rugbycoach.app://auth-callback?code=…`, which the app exchanges using the secret it stored when you registered). Add the code as a fallback for e-mail apps that block custom-scheme links and for scanners that pre-open links.

**Confirm sign up** — Subject: `Confirm your RugbyCoach.AI account`
```html
<h2>Confirm your account</h2>
<p>Thanks for registering with RugbyCoach.AI. Open this e-mail on the phone where you installed the app, then tap:</p>
<p><a href="{{ .ConfirmationURL }}">Confirm my e-mail</a></p>
<p>If the button does not open the app, copy the link into Safari. After confirming, return to the app and sign in.</p>
<p style="color:#666;font-size:13px">If you did not create this account you can ignore this e-mail.</p>
```
**Reset password** — Subject: `Reset your RugbyCoach.AI password`
```html
<h2>Reset your password</h2>
<p>Open this e-mail on the phone where you use RugbyCoach.AI, then tap:</p>
<p><a href="{{ .ConfirmationURL }}">Choose a new password</a></p>
<p>If the link does not open the app, go to <b>Forgot password → "I have a code from the email"</b> in the app and enter this code:</p>
<p style="font-size:28px;letter-spacing:4px"><b>{{ .Token }}</b></p>
<p style="color:#666;font-size:13px">The link and code expire after one hour. If you did not ask for this, ignore this e-mail; your password has not changed.</p>
```
Note: the code entry in the app accepts any length, so changing the OTP length later will not break it. The *confirmation* e-mail has no in-app code entry: if a scanner has already opened that link the account is in fact confirmed, so the user just signs in.

## 5. Test plan (about 15 minutes; use a throw-away address)
| # | Do | Expect |
|---|---|---|
| 1 | In the app (simulator or phone) Create account with the test address | "Check your e-mail" screen; a Confirm e-mail arrives within a minute from your sender (not spam) |
| 2 | Tap the link on the **same phone** | App opens (iOS asks "Open in RugbyCoach.AI?" the first time) and signs in; Settings shows the address |
| 3 | Sign out; Forgot password → address | Generic "If an account exists…" message; Reset e-mail arrives |
| 4 | Tap its link on the phone | App opens on "Choose a new password"; set one; you are signed in |
| 5 | Repeat 3 but enter the 6-digit code instead of tapping | Code is accepted, then the new-password screen |
| 6 | Open the same reset link a second time | Friendly "link has expired" message |
| 7 | Request resets repeatedly | After the limit, a clear rate-limit message; no crash |
| 8 | Settings → Delete account, then try to sign in again | Fails (proves `delete-user` works). Then delete the test user in the dashboard if it is still listed |
If an e-mail arrives only for your own address and not for a friend's, the custom SMTP step (§1) is not active.
Known limits: some in-app browsers (for example the Gmail app's own viewer) refuse custom-scheme redirects; "Open in Safari" or the code fallback works. A long-term fix is Universal Links on a domain you own.

## 6. Rollback
Re-enter the screenshots from step 0. Removing the redirect URL or switching SMTP off returns the old behaviour (and the old failures).
