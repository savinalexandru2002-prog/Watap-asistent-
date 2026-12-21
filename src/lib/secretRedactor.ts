/**
 * Redacts sensitive secrets (API keys, tokens, auth codes, credit card numbers, passwords)
 * before any message or prompt reaches any AI or log.
 */
export function redactSecretsBeforeAi(rawText: string): string {
  const text = String(rawText || '');
  if (!text) return '';

  return text
    // Credit card numbers
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[ASCUNS]')
    // API keys & tokens (Google AIza..., OpenAI sk-..., GitHub ghp_ / ghes_ / github_pat_..., Hugging Face hf_..., Anthropic ant-..., Stripe sk_live_ / rk_..., Bearer, Basic)
    .replace(/\b(AIzaSy[0-9A-Za-z\-_]{20,}|AIza[0-9A-Za-z\-_]{25,}|sk-[0-9A-Za-z\-_]{20,}|ghp_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|hf_[0-9A-Za-z]{20,}|ant-[0-9A-Za-z\-_]{20,}|sk_live_[0-9A-Za-z]{20,}|rk_live_[0-9A-Za-z]{20,})\b/g, '[ASCUNS]')
    // Generic token=..., api_key=..., secret=..., password=..., parola=...
    .replace(/\b(token|api_key|apikey|secret|password|passwd|parola|auth_token|bearer)\s*[:=]\s*[^\s,;]+/gi, '$1=[ASCUNS]')
    // Basic auth user:pass@ or URL credentials
    .replace(/:\/\/[^:\s]+:[^@\s]+@/g, '://[ASCUNS]:[ASCUNS]@')
    // JWT tokens
    .replace(/\beyJ[A-Za-z0-9-_]+\.eyJ[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\b/g, '[ASCUNS]')
    // OTP / PIN codes
    .replace(/\b(?:cod|code|pin|otp)\b\s*[:#-]?\s*\b\d{4,8}\b/gi, '[ASCUNS]');
}
