# Smart Home Inventory (Firebase)

A shared household inventory where every item burns down in real time. It warns 3 days before anything runs out or expires, reads receipts with Gemini (free) or your own Claude key, and installs on phones as an app (PWA).

- Hosting: Firebase Hosting (`https://smarthomeinventoryapp.web.app`)
- Sign-in: Google (Firebase Authentication)
- Data: Cloud Firestore, protected by `firestore.rules` (only household members can read or write their inventory)
- Receipts: Firebase AI Logic → Gemini Developer API (Spark plan, no billing). Photos are sent once to be read and never stored.

Everything here runs on the free **Spark** plan.

## Project layout

```
firebase.json            Hosting + Firestore config
.firebaserc              Points to project "smarthomeinventoryapp"
firestore.rules          Security rules (households, members, invites, items)
public/                  What gets deployed (index.html, styles.css, app.js, sw.js, manifest, icons)
src/app.js               App source (bundled into public/app.js)
src/config.js            Firebase config, Gemini model, optional App Check key
```

`public/app.js` is already built. You only need to rebuild (`npm run build`) if you edit `src/`.

## One-time console setup

In https://console.firebase.google.com/project/smarthomeinventoryapp :

1. **Authentication** → Get started → Sign-in method → enable **Google** → set a support email → Save.
2. **Firestore Database** → Create database → **Production mode** → location **asia-southeast1 (Singapore)**.
3. **AI Services → AI Logic** → Get started → choose **Gemini Developer API** → follow the prompts (it enables the needed APIs). Skip the App Check prompt for now if it offers to enforce it (see step 8).
4. **Hosting** → Get started → just click through (the files come from this project).

## Deploy (on your computer)

Requires Node.js LTS (https://nodejs.org).

```bash
# in the unzipped project folder
npm install -g firebase-tools     # once
firebase login                    # once, opens your browser
firebase deploy                   # uploads rules + hosting
```

When it finishes it prints **Hosting URL: https://smarthomeinventoryapp.web.app**. Open it, sign in with Google, and create your household.

If you edited anything in `src/`, run `npm install && npm run deploy` instead (builds then deploys).

## Invite your household

Open **Household** in the app → **Copy invite** or **Share**. They open the link, sign in with Google, choose **Join with an invite code**, and enter the code. **New code** cancels the old one.

## Install it like an app

- **Android (Chrome):** open the site → menu ⋮ → **Install app** (or "Add to Home screen").
- **iPhone (Safari):** open the site → Share → **Add to Home Screen**.

It works offline: changes are saved on the phone and sync when you're back online.

## Optional

5. **Use Claude for receipts:** in the app, Household → Receipt reading → Claude (my key), paste your Anthropic API key. It stays in that browser only.
6. **Custom domain:** Hosting → Add custom domain. Then add the domain under Authentication → Settings → Authorized domains.
7. **Quick rules check:** Firestore → Rules → **Rules Playground**: simulate a `get` on `/households/ANY_ID/items/x` as an authenticated user who is not a member → it should be **denied**.
8. **App Check (recommended hardening):** Security → App Check → register the web app with **reCAPTCHA Enterprise**, copy the site key into `RECAPTCHA_ENTERPRISE_SITE_KEY` in `src/config.js`, run `npm run deploy`, then enforce App Check for **Firebase AI Logic**. Without it, someone could use your free Gemini quota from outside the app (no money at risk on Spark, only the daily free limit).

## Troubleshooting

- **"unauthorized domain" on sign-in:** Authentication → Settings → Authorized domains → make sure `smarthomeinventoryapp.web.app` and `smarthomeinventoryapp.firebaseapp.com` are listed.
- **Receipt reader says it hit its limit:** the free Gemini tier has daily limits; try later or add items by hand.
- **Model not found:** change `GEMINI_MODEL` in `src/config.js` to another no-billing model listed at https://firebase.google.com/docs/ai-logic/models, then `npm run deploy`.
- **Missing or insufficient permissions:** run `firebase deploy --only firestore:rules` again; rules must be deployed before the app works.
