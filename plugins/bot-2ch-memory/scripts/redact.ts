const MARK = '[redacted]';

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
// The userinfo runs to the last @ before the path. Up to its colon it is ASCII without ? or #: after those an @ is an address in a query or prose.
const URL_USERINFO = /(\b[a-z][a-z0-9+.-]{0,31}:\/\/)((?:(?![/?#:])[!-~])*(?::[^\s/]*)?)@/gi;
const SSH_SCHEME = /s(?:sh|ftp):/i;
// `Authorization: x`, `"Authorization": "x"` or `("Authorization", "x")`, up to and with the opening quote.
const AUTH_NAME = /\bAuthorization(?:\\?["'`]?\]?[ \t]*(?:[:=]=?|=>)[ \t]*(?:\\?["'`])?|["'`]\s*,\s*["'`])/;
// Any scheme or a raw value: a quoted one to its closing quote, a bare one to a quote, the line end or the first non-ASCII (prose).
const AUTH_QUOTED = /(?<=\\["'])(?:[^"'\\]|\\[^"'])+|(?<=[^\\]")(?:[^"\\]|\\[\s\S])+|(?<=[^\\]')(?:[^'\\]|\\[\s\S])+|(?<=`)[^`]+/;
const AUTH_CHAR = /(?:(?!\\?["'`])[\t -~])/;
// Digest, OAuth and Token schemes quote their parameters; a padded Basic or Bearer value before a quote is none.
const AUTH_BARE = new RegExp(`(?=[!-~])(?:(?:Basic|Bearer)[ \\t]${AUTH_CHAR.source}+|(?:=\\\\?"[^"\\r\\n]*"|${AUTH_CHAR.source})+)`);
const AUTH_HEADER = new RegExp(`(${AUTH_NAME.source})(?:${AUTH_QUOTED.source}|${AUTH_BARE.source})`, 'gi');
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const KNOWN_TOKENS = [
  /\bgh[pousr]_[A-Za-z0-9]{36,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{1,4096}\.[A-Za-z0-9_-]{1,4096}\.[A-Za-z0-9_-]{1,4096}/g,
];
const SECRET_FLAG = /(--(?:token|password|passwd|passphrase|pass|pwd|secret|api-key|apikey|access-key|client-secret)(?:=|\s+))(?:"[^"]*"?|'[^']*'?|(?!-)[^\s"']+)/gi;
// One command line of an HTTP client: quotes and line continuations belong to it; ; | && & and a line end finish it.
const HTTP_COMMAND = /(?<![\w.-])(?:curl|wget|https?|xhs?)(?:\.exe)?["'`]?(?=[\s\\])(?:[\\`]\r?\n|[^"'\\\n;|&]|&(?![&\s])|\\[^\r\n]?|"(?:[^"\\]|\\[\s\S])*"?|'[^']*'?)*/gi;
// Its credentials: -u, -U (proxy) and -a (HTTPie), also behind other letters (-sSu) or attached (-uuser:pass).
const USER_OPTION = /(?<=[\s"'])(?:-[A-Za-z]{0,8}[uUa](?:\s|\\\r?\n)+|-[sSfkLv]{0,8}[uU]|--(?:user|proxy-user|auth)(?:=|\s+))/;
// One shell word: quoted parts, escapes and shell-escaped quotes in a row.
const SHELL_WORD = /(?!-)(?:[^\s"'\\]|\\"(?:[^"\\]|\\[^"])*\\?"?|\\[^"]|"(?:[^"\\]|\\[\s\S])*["\\]?|'[^']*'?)+/;
const USER_FLAG = new RegExp(`(${USER_OPTION.source})${SHELL_WORD.source}`, 'g');
// `pass` ends many ordinary words (bypass, compass) and reports (`pass: 12`, `pass: ok`, `pass_rate: 90%`, Japanese prose); those stay.
const PASS_NAME = /(?<!com|by|over|under|sur|tres)pass(?![a-z]|[_-](?:rate|count|through)|["']?\s*:\s*(?:[^\s!-~]|(?:\d{1,3}%?|true|false|ok)(?:[^!-~]|[,;)}\]]|$)))/;
// The shell's own PWD holds a path; `;Pwd=` of a connection string and MYSQL_PWD hold a password.
const PWD_NAME = /pwd(?![a-z])(?!(?<=(?<![\w.;-]|;\s)(?:old)?pwd)\s*[:=]\s*["']?(?:[/~$]|[\w.]+\(\)))/;
const SECRET_NAME = `(?:secret|token|password|passwd|passphrase|api[_-]?key|${PWD_NAME.source}|${PASS_NAME.source})`;
const OPERATOR = /\s*(?:[:?+!]?={1,3}>?|:)\s*/;
// A value may be shell-escaped JSON (\"…\") or a double-quoted string with \" inside; each branch starts on a distinct character, so the match stays linear.
const ASSIGNED = /(?:\\"(?:[^"\\]|\\[^"])*\\?"?|"(?:[^"\\]|\\[\s\S])*["\\]?|'[^']*'?|`[^`]*`?|(?!\\")[^\s"'`][^\s"']*)/;
const ASSIGNMENT = new RegExp(`(${SECRET_NAME}[A-Za-z0-9_.-]{0,256}\\\\?["']?\\]?${OPERATOR.source})${ASSIGNED.source}`, 'gi');

/** `ssh://git@host` names a login, not a secret; a lone user anywhere else is a token. */
const isLogin = (scheme: string, userinfo: string): boolean => SSH_SCHEME.test(scheme) && !/[:@]/.test(userinfo);

const hideUserinfo = (match: string, scheme: string, userinfo: string): string => (isLogin(scheme, userinfo) ? match : `${scheme}${MARK}@`);

export const redact = (text: string): string =>
  KNOWN_TOKENS.reduce((acc, pattern) => acc.replace(pattern, MARK), text.replace(PRIVATE_KEY, MARK).replace(URL_USERINFO, hideUserinfo).replace(AUTH_HEADER, `$1${MARK}`).replace(BEARER, MARK))
    .replace(SECRET_FLAG, `$1${MARK}`)
    .replace(HTTP_COMMAND, (command) => command.replace(USER_FLAG, `$1${MARK}`))
    .replace(ASSIGNMENT, `$1${MARK}`);
