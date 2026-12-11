/**
 * TCb: whether a failed turn failed because the agent's sign-in no longer works, so the banner
 * can say so and offer to sign in again. Codex reports its 401 as the `unauthorized` code; Claude
 * and the others only say it in the message, so the wording is matched too.
 */
const LOGIN_FAILURE_CODES = new Set([
  "unauthorized",
  "authentication_failed",
  "authentication_error",
  "api_error_401",
  "invalid_grant",
]);

const LOGIN_FAILURE_TEXT = [
  /\b401\b[^\n]{0,40}unauthori[sz]ed/i,
  /unauthori[sz]ed[^\n]{0,40}\b401\b/i,
  /could not authenticate/i,
  /authentication_error/i,
  /refresh token/i,
  /\b(?:log|sign)\s?in again\b/i,
  /\bre-?authenticate\b/i,
  /run \/login\b/i,
  /invalid (?:api key|x-api-key)/i,
  /oauth token (?:has )?expired/i,
  /access token (?:has )?expired/i,
  /\bnot (?:logged|signed) in\b/i,
  /\bUNAUTHENTICATED\b/,
];

// A 403 means the account is signed in but may not do this; signing in again does not help.
const PERMISSION_CODES = new Set(["api_error_403", "forbidden", "permission_error"]);

export function isProviderLoginFailure(input: {
  readonly error: string | null;
  readonly code: string | null | undefined;
}): boolean {
  if (input.error === null) return false;
  const code = input.code?.trim() ?? "";
  if (PERMISSION_CODES.has(code)) return false;
  if (LOGIN_FAILURE_CODES.has(code)) return true;
  return LOGIN_FAILURE_TEXT.some((pattern) => pattern.test(input.error ?? ""));
}
