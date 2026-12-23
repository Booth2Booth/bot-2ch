import { describe, expect, it } from 'vitest';

import { cpuTime, LINEAR_MS } from './cpu-time.fixture.ts';
import { redact } from './redact.ts';

const ghp = 'ghp_' + 'a'.repeat(36);
const dashes = '-'.repeat(5);
const pem = (kind: string, edge: 'BEGIN' | 'END'): string => `${dashes}${edge} ${kind}${dashes}`;
const jwt = ['eyJ' + 'hbGciOiJIUzI1NiJ9', 'eyJ' + 'zdWIiOiIxMjM0In0', 'abc' + '_DEF-123'].join('.');

describe('redact: known token shapes', () => {
  it.each([
    ['GitHub token', `token ${ghp} end`, 'token [redacted] end'],
    ['GitHub fine-grained token', `x github_pat_${'A1_'.repeat(10)} y`, 'x [redacted] y'],
    ['sk- key', `key sk-${'a1'.repeat(10)}.`, 'key [redacted].'],
    ['AWS access key', `id AKIA${'1A'.repeat(8)} ok`, 'id [redacted] ok'],
    ['Slack token', `${'xox' + 'b'}-${'1234567890-'.repeat(2)}abcdef`, '[redacted]'],
    ['JWT', `jwt ${jwt}!`, 'jwt [redacted]!'],
    ['bare Bearer', 'use Bearer abc.def-123 now', 'use [redacted] now'],
  ])('%s', (_name, input, expected) => {
    expect(redact(input)).toBe(expected);
  });

  it('keeps short sk- strings', () => {
    expect(redact('sk-short and task-list')).toBe('sk-short and task-list');
  });

  it('keeps ghp_ strings that are too short', () => {
    expect(redact('ghp_' + 'a'.repeat(35))).toBe('ghp_' + 'a'.repeat(35));
  });
});

describe('redact: assignments', () => {
  it('keeps the key and hides the value', () => {
    expect(redact('password=hunter2')).toBe('password=[redacted]');
    expect(redact('API_KEY: abc')).toBe('API_KEY: [redacted]');
    expect(redact('db_password = "my pass"')).toBe('db_password = [redacted]');
    expect(redact('{"password": "hunter2", "n": 1}')).toBe('{"password": [redacted], "n": 1}');
    expect(redact("secret='x y' z")).toBe('secret=[redacted] z');
  });

  it('turns an exported token into KEY=[redacted]', () => {
    expect(redact(`export GITHUB_TOKEN=${ghp}`)).toBe('export GITHUB_TOKEN=[redacted]');
    expect(redact('export MY_API-KEY=abc123')).toBe('export MY_API-KEY=[redacted]');
  });

  it('is idempotent', () => {
    const once = redact(`export GITHUB_TOKEN=${ghp} password=x`);
    expect(redact(once)).toBe(once);
  });
});

describe('redact: headers, URLs and keys', () => {
  it('hides the Authorization header value', () => {
    expect(redact('curl -H "Authorization: Bearer abc123" https://example.com')).toBe('curl -H "Authorization: [redacted]" https://example.com');
    expect(redact('Authorization: Basic dXNlcjpwYXNz')).toBe('Authorization: [redacted]');
  });

  it('hides credentials in URLs', () => {
    expect(redact('git clone https://user:pass@example.com/o/r.git')).toBe('git clone https://[redacted]@example.com/o/r.git');
    expect(redact('https://example.com/a@b')).toBe('https://example.com/a@b');
  });

  it('hides a whole private key block', () => {
    const body = 'MIIEvQIBADANBgkq\nabc123==';
    const text = `before\n${pem('RSA PRIVATE KEY', 'BEGIN')}\n${body}\n${pem('RSA PRIVATE KEY', 'END')}\nafter`;
    expect(redact(text)).toBe('before\n[redacted]\nafter');
    expect(redact(`${pem('PRIVATE KEY', 'BEGIN')}\n${body}`)).toBe('[redacted]');
  });
});

describe('redact: ordinary text', () => {
  it.each(['fix the token parser', 'password reset flow', 'api_key handling', 'secret santa', 'ssh://git@example.com/r'])('leaves "%s" unchanged', (text) => {
    expect(redact(text)).toBe(text);
  });
});

describe('redact: secret-named flags', () => {
  it('hides the value after a space or =, keeping the flag', () => {
    expect(redact('gh auth login --token abc123')).toBe('gh auth login --token [redacted]');
    expect(redact('cli --api-key=abc --client-secret "a b" --password x')).toBe('cli --api-key=[redacted] --client-secret [redacted] --password [redacted]');
  });

  it('leaves similar flags alone', () => {
    expect(redact('cli --token-file path')).toBe('cli --token-file path');
    expect(redact('cli -p 8080 --tokens')).toBe('cli -p 8080 --tokens');
  });
});

describe('redact: linear time and case', () => {
  it.each([
    ['one long word', 'a'.repeat(100_000)],
    ['dotted words', 'a.'.repeat(50_000)],
    ['repeated keyword', 'token'.repeat(20_000)],
    ['repeated scheme', 'a:'.repeat(50_000)],
    ['repeated JWT head', 'eyJ'.repeat(30_000)],
    ['repeated BEGIN', 'BEGIN PRIVATE KEY '.repeat(5_000)],
  ])('finishes quickly on %s', (_name, text) => {
    expect(cpuTime(() => redact(text))).toBeLessThan(LINEAR_MS);
  });

  it('redacts a lowercase bearer token', () => {
    expect(redact('use bearer abc.def now')).toBe('use [redacted] now');
  });
});

describe('redact: long secret keys', () => {
  it('hides the value of a long env-style key', () => {
    expect(redact(`export MY_SERVICE_TOKEN_${'X'.repeat(60)}=value`)).toBe(`export MY_SERVICE_TOKEN_${'X'.repeat(60)}=[redacted]`);
  });
});

describe('redact: shell-escaped quotes', () => {
  it('hides a value in shell-escaped JSON', () => {
    expect(redact('curl -d "{\\"password\\":\\"hunter2secret\\"}" https://x')).toBe('curl -d "{\\"password\\":[redacted]}" https://x');
  });

  it('hides a double-quoted value that holds an escaped quote', () => {
    expect(redact('password="a\\"b secret" next')).toBe('password=[redacted] next');
  });

  it('hides an unterminated shell-escaped value to the end', () => {
    expect(redact('{\\"token\\":\\"abc def')).toBe('{\\"token\\":[redacted]');
  });

  it('hides a quoted value cut right after a backslash', () => {
    expect(redact('password="abc\\')).toBe('password=[redacted]');
    expect(redact('{\\"token\\":\\"abc\\')).toBe('{\\"token\\":[redacted]');
  });

  it('stays fast on long escaped values and repeated escaped openings', () => {
    const spent = cpuTime(() => {
      redact('password=\\"' + 'a\\\\b '.repeat(25_000));
      redact('password="' + 'a\\"'.repeat(25_000));
      redact('\\"password\\":'.repeat(40_000));
    });
    expect(spent).toBeLessThan(LINEAR_MS);
  });
});

describe('redact: unterminated quotes', () => {
  it('hides everything after an opening quote to the end', () => {
    expect(redact('token="a b c')).toBe('token=[redacted]');
    expect(redact("cli --secret 'x y")).toBe('cli --secret [redacted]');
  });

  it('stays fast on a long unterminated value and on repeated openings', () => {
    const spent = cpuTime(() => {
      redact('password="' + 'a b '.repeat(25_000));
      redact('password="'.repeat(40_000));
    });
    expect(spent).toBeLessThan(LINEAR_MS);
  });
});

describe('redact: every match, any case, full length', () => {
  const twice = (secret: string): string => `${secret} and ${secret}`;

  it.each([
    ['private keys', `${pem('PRIVATE KEY', 'BEGIN')}\nabc\n${pem('PRIVATE KEY', 'END')}`],
    ['URL credentials', 'https://u:p@example.com'],
    ['Authorization headers', 'Authorization: Basic abc'],
    ['Bearer tokens', 'Bearer abc'],
    ['fine-grained GitHub tokens', `github_pat_${'A1_'.repeat(10)}`],
    ['sk- keys', `sk-${'a1'.repeat(10)}`],
    ['AWS access keys', `AKIA${'1A'.repeat(8)}`],
    ['Slack tokens', `${'xox' + 'b'}-${'1234567890-'.repeat(2)}`],
    ['JWTs', jwt],
  ])('redacts both of two %s', (_name, secret) => {
    expect(redact(twice(secret))).not.toContain(secret);
  });

  it('redacts both of two secret flags and assignments, in any case', () => {
    expect(redact('--token a --TOKEN b')).toBe('--token [redacted] --TOKEN [redacted]');
    expect(redact('password=a PASSWORD=b')).toBe('password=[redacted] PASSWORD=[redacted]');
  });

  it('redacts URL credentials and Authorization headers in any case and at the start of the text', () => {
    expect(redact('https://u:p@example.com')).toBe('https://[redacted]@example.com');
    expect(redact('HTTPS://u:p@example.com')).toBe('HTTPS://[redacted]@example.com');
    expect(redact('authorization: basic abc')).toBe('authorization: [redacted]');
  });

  it('allows any spacing around the Authorization colon and scheme, and after Bearer', () => {
    expect(redact('Authorization : Basic abc')).toBe('Authorization : [redacted]');
    expect(redact('Authorization:Basic abc')).toBe('Authorization:[redacted]');
    expect(redact('Authorization: Basic  abc')).toBe('Authorization: [redacted]');
    expect(redact('use Bearer  abc now')).toBe('use [redacted] now');
    expect(redact('cli --token  abc')).toBe('cli --token  [redacted]');
  });

  it('redacts the whole of a token longer than its minimum', () => {
    expect(redact(`${ghp}bcdef end`)).toBe('[redacted] end');
    expect(redact(`sk-${'a1'.repeat(15)} end`)).toBe('[redacted] end');
  });

  it('reads apikey without a separator as a secret name', () => {
    expect(redact('apikey=abc')).toBe('apikey=[redacted]');
  });
});

describe('redact: credentials in URLs of every form', () => {
  it.each([
    ['a token alone', 'https://faketoken@example.com/o/r', 'https://[redacted]@example.com/o/r'],
    ['an empty user', 'redis://:fakepass@example.com:6379/0', 'redis://[redacted]@example.com:6379/0'],
    ['an empty password', 'https://faketoken:@example.com', 'https://[redacted]@example.com'],
    ['a password with @', 'https://user:fa@ke@example.com/o/r', 'https://[redacted]@example.com/o/r'],
    ['a password with other marks', 'https://user:f?a#k:é@example.com/o/r', 'https://[redacted]@example.com/o/r'],
    ['a password on ssh', 'ssh://git:fakepass@example.com/r', 'ssh://[redacted]@example.com/r'],
    ['a password with @ on ssh', 'ssh://git:fa@ke@example.com/r', 'ssh://[redacted]@example.com/r'],
    ['an ssh user with @', 'ssh://fa@ke@example.com/r', 'ssh://[redacted]@example.com/r'],
  ])('hides %s', (_name, input, expected) => {
    expect(redact(input)).toBe(expected);
  });

  it.each([
    'SSH://git@example.com/r',
    'git+ssh://git@example.com/r',
    'git clone git@example.com:o/r.git',
    'https://example.com/@scope/pkg@1.0.0',
    'mail me@example.com',
    'https://x.test?email=me@example.com',
    'https://x.test#me@example.com',
    'https://example.com、担当は@bob',
  ])('leaves "%s" unchanged', (text) => {
    expect(redact(text)).toBe(text);
  });
});

describe('redact: Authorization with any scheme', () => {
  it.each([
    ['another scheme', 'curl -H "Authorization: ApiKey fake123" https://example.com', 'curl -H "Authorization: [redacted]" https://example.com'],
    ['a raw value', "curl -H 'Authorization: fake123' https://example.com", "curl -H 'Authorization: [redacted]' https://example.com"],
    ['a value of several parts', 'Authorization: AWS4-HMAC-SHA256 Credential=a/b, SignedHeaders=host, Signature=fake', 'Authorization: [redacted]'],
    ['quoted Digest parameters', 'Authorization: Digest username="u", response="fake"', 'Authorization: [redacted]'],
    ['a JSON pair', '{"Authorization": "ApiKey fake123", "n": 1}', '{"Authorization": "[redacted]", "n": 1}'],
    ['shell-escaped JSON', '{\\"Authorization\\":\\"ApiKey fake\\"}', '{\\"Authorization\\":\\"[redacted]\\"}'],
    ['an index assignment', "headers['Authorization'] = 'ApiKey fake'", "headers['Authorization'] = '[redacted]'"],
    ['a template literal', '{ Authorization: `ApiKey ${fake} b` }', '{ Authorization: `[redacted]` }'],
    ['a template literal with other text', '{ Authorization: `ApiKey é b` }', '{ Authorization: `[redacted]` }'],
    ['escaped quotes with other text', '{\\"Authorization\\":\\"ApiKey é b\\"}', '{\\"Authorization\\":\\"[redacted]\\"}'],
    ['an argument', 'setHeader("Authorization", "ApiKey fake")', 'setHeader("Authorization", "[redacted]")'],
    ['an argument on the next line', "set('Authorization',\n  'ApiKey fake')", "set('Authorization',\n  '[redacted]')"],
    ['a template literal argument', 'set(`Authorization`,`ApiKey fake`)', 'set(`Authorization`,`[redacted]`)'],
    ['a quoted value with other quotes', `{ "Authorization": "ApiKey a'b\\"c" }`, '{ "Authorization": "[redacted]" }'],
    ['a single-quoted value with other quotes', `{ Authorization: 'ApiKey a"b\\'c' }`, "{ Authorization: '[redacted]' }"],
    ['escaped quotes with an escape inside', '{\\"Authorization\\":\\"ApiKey a\\nb\\"}', '{\\"Authorization\\":\\"[redacted]\\"}'],
    ['quoted parameters inside a quoted header', `-H 'Authorization: Token token="fake", nonce="fake"' -v`, "-H 'Authorization: [redacted]' -v"],
    ['escaped quoted parameters', '-H "Authorization: Token token=\\"fake\\"" -v', '-H "Authorization: [redacted]" -v'],
    ['only the header after a padded Basic value', '-H "Authorization: Basic abc=" -d "x"', '-H "Authorization: [redacted]" -d "x"'],
    ['only the header after a padded Bearer value', '-H "Authorization: Bearer abc=" -d "x"', '-H "Authorization: [redacted]" -d "x"'],
    ['the ASCII part before other text', 'Authorization: ApiKey fake、を直した', 'Authorization: [redacted]、を直した'],
    ['escaped spaces', 'curl -H Authorization:\\ ApiKey\\ fake', 'curl -H Authorization:[redacted]'],
    ['only its own line', 'Authorization: ApiKey fake\r\nAccept: text/html', 'Authorization: [redacted]\r\nAccept: text/html'],
    ['every header', 'Authorization: ApiKey fake\nAuthorization: Other fake', 'Authorization: [redacted]\nAuthorization: [redacted]'],
  ])('hides %s', (_name, input, expected) => {
    expect(redact(input)).toBe(expected);
    expect(redact(expected)).toBe(expected);
  });

  it.each([
    'check the Authorization header',
    'Authorization:\nsee the next line',
    'Authorization:  ',
    'Authorization: 認可の仕組みを直した。次は Portal',
    'the "Authorization", and more',
    'set("Authorization", token)',
  ])('leaves "%s" unchanged', (text) => {
    expect(redact(text)).toBe(text);
  });
});

describe('redact: operators and short names', () => {
  it.each([
    ['password := "fake one"', 'password := [redacted]'],
    ["'password' => 'fake'", "'password' => [redacted]"],
    ['password => fake', 'password => [redacted]'],
    ['password === "fake" && ok', 'password === [redacted] && ok'],
    ['API_KEY ?= fake', 'API_KEY ?= [redacted]'],
    ["config['password'] = 'fake'", "config['password'] = [redacted]"],
    ['DB_PASS=fake', 'DB_PASS=[redacted]'],
    ['DBPASS=fake', 'DBPASS=[redacted]'],
    ['dbPass: "fake"', 'dbPass: [redacted]'],
    ['DB_PASS_PROD=fake', 'DB_PASS_PROD=[redacted]'],
    ['pass: 12-fake', 'pass: [redacted]'],
    ['pass=123', 'pass=[redacted]'],
    ['Server=x Pwd=fake', 'Server=x Pwd=[redacted]'],
    ['Server=x;Pwd=/fake', 'Server=x;Pwd=[redacted]'],
    ['Server=x; Pwd=/fake', 'Server=x; Pwd=[redacted]'],
    ['MYSQL_PWD=/fake', 'MYSQL_PWD=[redacted]'],
    ['dbpwd=/fake', 'dbpwd=[redacted]'],
    ['PWD=fake', 'PWD=[redacted]'],
    ['pass: 1234', 'pass: [redacted]'],
    ['pass: okfake', 'pass: [redacted]'],
    ['pass: fake日本', 'pass: [redacted]'],
    ['password = `fake one` b', 'password = [redacted] b'],
    ['password = `fake cut', 'password = [redacted]'],
    ['passphrase=fake', 'passphrase=[redacted]'],
    ["password='fake cut", 'password=[redacted]'],
    ['cli --token "fake cut', 'cli --token [redacted]'],
    ['cli --pass fake --pwd fake --passphrase fake', 'cli --pass [redacted] --pwd [redacted] --passphrase [redacted]'],
  ])('redacts %s', (input, expected) => {
    expect(redact(input)).toBe(expected);
    expect(redact(expected)).toBe(expected);
  });

  it.each([
    'compass=north',
    'encompass: all',
    'bypass: true',
    'BYPASS=1',
    'overpass=a underpass=b surpass=c trespass=d',
    'passed: 3',
    'passes=2',
    'pass_rate: 90%',
    'pass-through: on',
    'passcount=4',
    'pass: 12, fail: 0',
    'pass:12',
    'pass : true',
    'pass: false',
    'pass: ok',
    'pass: 12件',
    'pass: 100%',
    '"pass": true',
    "{'pass' : 3}",
    'first pass: ログインを直した',
    'PWD=/x',
    'OLDPWD=/x',
    'pwd = process.cwd()',
    'pwd: "~/x"',
    'PWD=$(pwd)',
    'cd $(pwd) && ls',
    'all tests pass',
  ])('leaves "%s" unchanged', (text) => {
    expect(redact(text)).toBe(text);
  });
});

// Split so that gitleaks does not take the samples for real credentials.
const cmd = 'cu' + 'rl';

describe('redact: user:password flags of HTTP clients', () => {
  it.each([
    [`${cmd} -u user:fake https://example.com`, `${cmd} -u [redacted] https://example.com`],
    [`${cmd} -uuser:fake https://example.com`, `${cmd} -u[redacted] https://example.com`],
    [`${cmd} -sSuuser:fake https://example.com`, `${cmd} -sSu[redacted] https://example.com`],
    [`${cmd} -sSu user:fake https://example.com`, `${cmd} -sSu [redacted] https://example.com`],
    [`${cmd} -U user:fake -v`, `${cmd} -U [redacted] -v`],
    [`${cmd} -Uuser:fake -v`, `${cmd} -U[redacted] -v`],
    [`${cmd} -u  user:fake --user  user:fake`, `${cmd} -u  [redacted] --user  [redacted]`],
    [`${cmd} --user user:fake --proxy-user=user:fake`, `${cmd} --user [redacted] --proxy-user=[redacted]`],
    [`${cmd} -u "user:fake one" -v`, `${cmd} -u [redacted] -v`],
    [`${cmd} -u 'user:fake one' -v`, `${cmd} -u [redacted] -v`],
    [`${cmd} -u a:fake; ${cmd} -u b:fake`, `${cmd} -u [redacted]; ${cmd} -u [redacted]`],
    [`sh -c "${cmd} -u \\"u:fake cut`, `sh -c "${cmd} -u [redacted]`],
    [`${cmd} -u "u:fa\\\\" -v`, `${cmd} -u [redacted] -v`],
    [`${cmd} -u user:'fake one' -v`, `${cmd} -u [redacted] -v`],
    [`${cmd} -u user:"fake one" -v`, `${cmd} -u [redacted] -v`],
    [`${cmd} -u "$USER":fake -v`, `${cmd} -u [redacted] -v`],
    [`${cmd} -u "admin":"fake" -v`, `${cmd} -u [redacted] -v`],
    [`${cmd} -u 'admin':fake -v`, `${cmd} -u [redacted] -v`],
    [`${cmd} -u user:fa\\ ke -v`, `${cmd} -u [redacted] -v`],
    [`${cmd} --user "u:fa\\"k e" -v`, `${cmd} --user [redacted] -v`],
    [`sh -c "${cmd} -u \\"u:fa ke\\" -v"`, `sh -c "${cmd} -u [redacted] -v"`],
    [`sh -c "${cmd} -u \\"u:fa\\ ke\\" -v"`, `sh -c "${cmd} -u [redacted] -v"`],
    [`${cmd} -u "user:fake cut`, `${cmd} -u [redacted]`],
    [`${cmd} -u 'user:fake cut`, `${cmd} -u [redacted]`],
    [`${cmd} -u "user:fake cut\\`, `${cmd} -u [redacted]`],
    [`sh -c "${cmd} -u \\"user:fake cut\\`, `sh -c "${cmd} -u [redacted]`],
    [`${cmd} \\\n  -u user:fake`, `${cmd} \\\n  -u [redacted]`],
    [`${cmd} \\\r\n  -u user:fake`, `${cmd} \\\r\n  -u [redacted]`],
    [`${cmd} \`\n  -u user:fake`, `${cmd} \`\n  -u [redacted]`],
    [`${cmd} -u \\\n  user:fake`, `${cmd} -u \\\n  [redacted]`],
    [`${cmd} -u \\\r\n  user:fake`, `${cmd} -u \\\r\n  [redacted]`],
    [`${cmd} -d "a;b\\"; c" -u user:fake`, `${cmd} -d "a;b\\"; c" -u [redacted]`],
    [`${cmd} -d '{\n"a": 1; }' -u user:fake`, `${cmd} -d '{\n"a": 1; }' -u [redacted]`],
    [`${cmd} a\\;b -u user:fake`, `${cmd} a\\;b -u [redacted]`],
    [`${cmd} https://example.com?a=1&b=2 -u user:fake`, `${cmd} https://example.com?a=1&b=2 -u [redacted]`],
    [`/usr/bin/${cmd} -u user:fake`, `/usr/bin/${cmd} -u [redacted]`],
    [`${cmd}.exe -u user:fake`, `${cmd}.exe -u [redacted]`],
    [`"$${cmd.toUpperCase()}" -u user:fake`, `"$${cmd.toUpperCase()}" -u [redacted]`],
    ['http -a user:fake https://example.com', 'http -a [redacted] https://example.com'],
    ['https --auth user:fake example.com', 'https --auth [redacted] example.com'],
    ['xh -a user:fake example.com', 'xh -a [redacted] example.com'],
    ['xhs -a user:fake example.com', 'xhs -a [redacted] example.com'],
    ['wget --user=user:fake example.com', 'wget --user=[redacted] example.com'],
  ])('redacts %s', (input, expected) => {
    expect(redact(input)).toBe(expected);
    expect(redact(expected)).toBe(expected);
  });

  it.each([
    'date -u +%H:%M',
    'docker run -u node:node image',
    'docker run -u 1000:1000 image',
    'rsync -au host:/src dst',
    'git diff -u HEAD:a.ts',
    'git push -u origin HEAD:main',
    'sort -u file:x',
    'docker run -u $(id -u):$(id -g) image:tag',
    `${cmd} https://example.com | sort -u file:x`,
    `${cmd} https://example.com; date -u +%H:%M`,
    `${cmd} https://example.com && date -u +%H:%M`,
    `${cmd} https://example.com & date -u +%H:%M`,
    `${cmd} https://example.com\ndate -u +%H:%M`,
    `${cmd} -a -o out.txt https://example.com`,
    `${cmd} --user-agent me https://example.com/x-u y`,
    `my-${cmd} -u a:b`,
    `lib${cmd} -u a:b`,
    `${cmd}ie-like -u a:b`,
    'open https://example.com -u a:b',
  ])('leaves "%s" unchanged', (text) => {
    expect(redact(text)).toBe(text);
  });
});

describe('redact: linear time on the newer forms', () => {
  it.each([
    ['URL userinfo without an @', 'https://' + 'a:'.repeat(50_000)],
    ['many @ in one userinfo', 'https://' + '@'.repeat(100_000)],
    ['repeated URL openings', 'a://'.repeat(25_000)],
    ['repeated Authorization', 'Authorization:'.repeat(7_000)],
    ['repeated Authorization arguments', '"Authorization","'.repeat(6_000)],
    ['repeated open parameters', 'Authorization: ' + 'a="'.repeat(33_000)],
    ['repeated commands', `${cmd} `.repeat(20_000)],
    ['repeated commands and quotes', `${cmd} "`.repeat(16_000)],
    ['repeated PWD', 'PWD='.repeat(25_000)],
    ['Authorization and spaces', ('Authorization' + ' '.repeat(100)).repeat(900)],
    ['Authorization and one long gap', 'Authorization:' + ' '.repeat(100_000)],
    ['Authorization and backslashes', 'Authorization: ' + '\\'.repeat(100_000)],
    ['repeated pass', 'pass'.repeat(25_000)],
    ['repeated pass_', 'pass_'.repeat(20_000)],
    ['pass and one long gap', 'pass' + ' '.repeat(100_000)],
    ['pass= and one long gap', 'pass=' + ' '.repeat(100_000)],
    ['repeated operators', 'password' + '='.repeat(100_000)],
    ['repeated -u', `${cmd} ` + '-u '.repeat(33_000)],
    ['repeated attached -u', `${cmd} ` + ',-u'.repeat(33_000)],
    ['repeated -u and quote', `${cmd} ` + '-u "'.repeat(25_000)],
    ['one long -u value', `${cmd} -u ` + 'a'.repeat(100_000)],
    ['one long run of flag letters', `${cmd} -` + 'u'.repeat(100_000)],
    ['-u and one long gap', `${cmd} -u` + ' '.repeat(100_000)],
  ])('finishes quickly on %s', (_name, text) => {
    expect(cpuTime(() => redact(text))).toBeLessThan(LINEAR_MS);
  });
});
