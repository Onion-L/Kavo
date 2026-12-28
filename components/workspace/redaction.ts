const PRIVATE_KEY_BLOCK = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const TOKEN_PATTERN = /\b(?:sk-(?:ant-)?[A-Za-z0-9_-]{16,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g;
const BEARER_PATTERN = /(\bBearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi;
const ASSIGNMENT_PATTERN = /((?:password|passwd|token|api[_-]?key|secret|authorization|access[_-]?key|密码|口令|密钥|令牌)\s*["']?\s*[:：=]\s*["']?)[^\s"',;}]{4,}/gi;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const IPV4_PATTERN = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const MOBILE_PATTERN = /(?<!\d)1[3-9]\d{9}(?!\d)/g;
const INTL_PHONE_PATTERN = /(?<![\w.])\+\d[\d\s()-]{7,}\d(?!\d)/g;

export function maskSensitiveText(text: string): string {
  if (!text) return text;
  return text
    .replace(PRIVATE_KEY_BLOCK, "[私钥已隐藏]")
    .replace(TOKEN_PATTERN, "[密钥已隐藏]")
    .replace(BEARER_PATTERN, "$1[密钥已隐藏]")
    .replace(ASSIGNMENT_PATTERN, "$1[密钥已隐藏]")
    .replace(EMAIL_PATTERN, "[邮箱已隐藏]")
    .replace(IPV4_PATTERN, (m) => {
      const ok = m.split(".").every((part) => Number(part) <= 255);
      return ok ? "[IP 已隐藏]" : m;
    })
    .replace(MOBILE_PATTERN, "[号码已隐藏]")
    .replace(INTL_PHONE_PATTERN, (m) => {
      const digits = m.replace(/\D/g, "").length;
      return digits >= 8 && digits <= 15 ? "[号码已隐藏]" : m;
    });
}
