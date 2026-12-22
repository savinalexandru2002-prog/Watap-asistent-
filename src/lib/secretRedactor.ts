/**
 * Redacts sensitive secrets (API keys, Bearer/Basic headers, tokens, passwords in Romanian/English,
 * URL credentials, JWTs, OTP/PIN codes, credit card numbers) before any text reaches an AI or log.
 */
export function redactSecretsBeforeAi(rawText: string): string {
  const text = String(rawText || '');
  if (!text) return '';

  return text
    // 1. Authorization headers / standalone Bearer & Basic tokens (any non-whitespace token)
    .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{4,}/gi, '$1 [ASCUNS]')
    .replace(/\b(Basic)\s+[A-Za-z0-9+/=]{4,}/gi, '$1 [ASCUNS]')
    // 2. URL credentials user:pass@host
    .replace(/:\/\/[^:\s/]+:[^@\s/]+@/g, '://[ASCUNS]:[ASCUNS]@')
    // 3. Query params like ?token=... or &api_key=...
    .replace(/([?&](?:token|api_?key|key|secret|password|passwd|auth|access_token)=)[^&\s"'<>]+/gi, '$1[ASCUNS]')
    // 4. Credit card numbers (13-19 digits with optional spaces/hyphens)
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[ASCUNS]')
    // 5. Known API keys & tokens (Google AIza/AQ., OpenAI sk-, GitHub ghp_/gho_/github_pat_, HF hf_, Groq gsk_, Cerebras csk_, Anthropic sk-ant-/ant-, Stripe sk_live_/rk_live_, Telegram bot tokens)
    .replace(
      /\b(AIza[0-9A-Za-z\-_]{20,}|AQ\.[0-9A-Za-z\-_.]{12,}|sk-[0-9A-Za-z\-_]{16,}|ghp_[0-9A-Za-z_]{16,}|gho_[0-9A-Za-z_]{16,}|github_pat_[0-9A-Za-z_]{16,}|hf_[0-9A-Za-z_]{16,}|gsk_[0-9A-Za-z_]{16,}|csk-[0-9A-Za-z_]{16,}|ant-[0-9A-Za-z\-_]{16,}|sk_live_[0-9A-Za-z]{16,}|rk_live_[0-9A-Za-z]{16,}|\d{8,12}:[A-Za-z0-9_-]{25,})\b/g,
      '[ASCUNS]'
    )
    // 6. JWT tokens
    .replace(/\beyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[ASCUNS]')
    // 7. Natural language Romanian/English password phrases: "parola mea e abc123", "parola mea este abc", "parola este abc", "my password is abc"
    .replace(
      /\b((?:parola(?:\s+mea|\s+de\s+la\s+\S+)?|password(?:\s+is)?|my\s+password(?:\s+is)?))\s+(?:e|este|este:|e:|is)\s+(?:"[^"]+"|'[^']+'|[^\s,;]+)/gi,
      '$1 [ASCUNS]'
    )
    // 8. Space-separated or colon/equals key-value secrets: token=..., parola: ..., parola xyz123
    .replace(
      /\b(token|api_?key|secret|password|passwd|parola|auth_?token)\s*[:=]\s*(?:"[^"]+"|'[^']+'|[^\s,;]+)/gi,
      '$1=[ASCUNS]'
    )
    .replace(
      /\b(parola|password|passwd)\s+(?!e\b|este\b|is\b|mea\b|ta\b|de\b|la\b|pentru\b|noua\b|nouă\b|veche\b|greșită\b|gresita\b|corectă\b|corecta\b|uitat\b|sigură\b|sigura\b)([^\s,;]{3,})/gi,
      '$1 [ASCUNS]'
    )
    // 9. OTP / PIN codes
    .replace(/\b(?:cod(?:ul)?(?:\s+de\s+\S+)?|code|pin|otp)\b\s*(?:[:#-]|\s+(?:e|este|is))?\s*\b\d{4,8}\b/gi, '[ASCUNS]');
}
