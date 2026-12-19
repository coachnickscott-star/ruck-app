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

**Confirm sign up** — Subject: `Your RugbyCoach.AI verification code`  *(changed 19 Dec 2026: the code is now the main way to confirm)*
```html
<h2>Your verification code</h2>
<p>Enter this 6-digit code in RugbyCoach.AI to finish creating your account. You can read this e-mail on any device.</p>
<p style="font-size:34px;letter-spacing:6px;margin:16px 0"><b>{{ .Token }}</b></p>
<p style="color:#666;font-size:13px">The code works once and expires after one hour. Asking for a new code cancels this one.</p>
<p style="color:#666;font-size:13px">Prefer a link? On the phone where you installed the app you can also tap <a href="{{ .ConfirmationURL }}">Confirm my e-mail</a>. If it says the app couldn't be opened, just use the code above.</p>
<p style="color:#666;font-size:13px">If you did not create this account you can ignore this e-mail.</p>
```
**The app waits for this code, so the template MUST contain `{{ .Token }}`. Until you save this template, new coaches see a code screen but receive no code (they can still use the link).** Keep `{{ .ConfirmationURL }}` as the alternative. Also check **Authentication → Providers → Email → Email OTP Length = 6** (the app auto-submits at six digits) and **OTP expiration = 3600**.
**Reset password** — Subject: `Reset your RugbyCoach.AI password`
```html
<h2>Reset your password</h2>
<p>In RugbyCoach.AI you are on the "Enter your reset code" screen. Type this 6-digit code there (you can read this e-mail on any device):</p>
<p style="font-size:34px;letter-spacing:6px;margin:16px 0"><b>{{ .Token }}</b></p>
<p>Or, on the phone where the app is installed, tap <a href="{{ .ConfirmationURL }}">Choose a new password</a> (if it says the app couldn't be opened, use the code).</p>
<p style="color:#666;font-size:13px">The link and code expire after one hour. If you did not ask for this, ignore this e-mail; your password has not changed.</p>
```
Note: the *sign-up* code auto-submits at six digits, so keep the OTP length at 6 (the reset code screen accepts any length). If a mail scanner has already opened the confirmation link the account is in fact confirmed: the code screen's "I have already confirmed — sign in" handles that.

## 5. Test plan (about 15 minutes; use a throw-away address)
| # | Do | Expect |
|---|---|---|
| 1 | In the app (simulator or phone) Create account with the test address | "Enter your verification code" screen with the cursor in the code box; an e-mail with a 6-digit code arrives within a minute from your sender (not spam) |
| 2 | Type (or paste) the code — try reading the e-mail on a **different device** | After the sixth digit the app signs in and opens the home screen by itself; Settings shows the address. Also test: a wrong code → clear message; Send a new code → old code stops working; (optional) the link on the same phone |
| 3 | Sign out; Forgot password → address | Goes straight to "Enter your reset code" with the generic "If an account exists…" message; a reset e-mail with a code arrives |
| 4 | Enter the code and a new password | You are signed in (or: tap the link instead → "Choose a new password") |
| 5 | Repeat 3 and use the link instead of the code | Link opens the app on the new-password screen (known to fail from some Gmail views — that is why the code is primary) |
| 6 | Open the same reset link a second time | Friendly "link has expired" message |
| 7 | Request resets repeatedly | After the limit, a clear rate-limit message; no crash |
| 8 | Settings → Delete account, then try to sign in again | Fails (proves `delete-user` works). Then delete the test user in the dashboard if it is still listed |
If an e-mail arrives only for your own address and not for a friend's, the custom SMTP step (§1) is not active.
Known limits: some in-app browsers (for example the Gmail app's own viewer) refuse custom-scheme redirects; "Open in Safari" or the code fallback works. A long-term fix is Universal Links on a domain you own.

## 6. Rollback
Re-enter the screenshots from step 0. Removing the redirect URL or switching SMTP off returns the old behaviour (and the old failures).
