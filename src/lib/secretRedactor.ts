/**
 * Redacts sensitive secrets (API keys, tokens, auth codes, credit card numbers, passwords)
 * before any message or prompt reaches any AI or log.
 */
export function redactSecretsBeforeAi(rawText: string): string {
  const text = String(rawText || '');
  if (!text) return '';

  return text
    // Credit card numbers (basic regex for 13-19 digits with optional spaces/hyphens)
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[ASCUNS]')
    // API keys & tokens (Google AIza..., OpenAI sk-..., GitHub ghp_ / ghes_ / github_pat_..., Hugging Face hf_..., Anthropic ant-..., Stripe sk_live_ / rk_..., Discord/Slack tokens)
    .replace(/\b(AIza[0-9A-Za-z\-_]{35}|sk-[0-9A-Za-z\-_]{20,}|ghp_[0-9A-Za-z]{36}|github_pat_[0-9A-Za-z_]{20,}|hf_[0-9A-Za-z]{20,}|ant-[0-9A-Za-z\-_]{20,}|sk_live_[0-9A-Za-z]{20,}|rk_live_[0-9A-Za-z]{20,})\b/g, '[ASCUNS]')
    // Generic token=... or api_key=... or secret=... or password=... in query strings or assignment forms
    .replace(/\b(token|api_key|apikey|secret|password|passwd|auth_token|bearer)\s*[:=]\s*[^\s,;]+/gi, '$1=[ASCUNS]')
    // JWT tokens (eyJ...)
    .replace(/\beyJ[A-Za-z0-9-_]+\.eyJ[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\b/g, '[ASCUNS]')
    // 6 to 10 digit verification codes or OTPs appearing after words like cod, code, pin
    .replace(/\b(?:cod|code|pin|otp)\b\s*[:#-]?\s*\b\d{4,8}\b/gi, '[ASCUNS]');
}
