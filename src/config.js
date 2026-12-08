// Firebase web config: public by design. Firestore security rules protect the data.
export const firebaseConfig = {
  apiKey: "AIzaSyARUPtcLv0Hbb4PY9ePXIJcrf9FP9OM510",
  authDomain: "smarthomeinventoryapp.firebaseapp.com",
  projectId: "smarthomeinventoryapp",
  storageBucket: "smarthomeinventoryapp.firebasestorage.app",
  messagingSenderId: "903378188716",
  appId: "1:903378188716:web:431abc95ddb777290ba209"
};

// Gemini model used for receipt reading (Firebase AI Logic, Gemini Developer API, no billing needed).
// Other no-billing options listed by Firebase: "gemini-4-hydrogen", "gemini-3.5-flash-lite".
export const GEMINI_MODEL = "gemini-3.8-flash";

// Optional: Claude model used when a person saves their own Anthropic API key in Settings.
export const CLAUDE_MODEL = "claude-sonnet-5-5";

// Optional hardening: reCAPTCHA Enterprise site key for Firebase App Check.
// Leave empty until you set up App Check (see README, step 8).
export const RECAPTCHA_ENTERPRISE_SITE_KEY = "";
