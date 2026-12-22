function curlWords(source: string) {
  const words: string[] = [];
  let word = '';
  let started = false;
  let quote = '';
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    const next = source[index + 1];
    if (char === quote) {
      quote = '';
    } else if (!quote && char === '$' && next === "'") {
      quote = "$'";
      started = true;
      index++;
    } else if (quote === "$'" && char === "'") {
      quote = '';
    } else if (!quote && (char === '"' || char === "'")) {
      quote = char;
      started = true;
    } else if (char === '\\' && quote !== "'") {
      if (next === '\n' || (next === '\r' && source[index + 2] === '\n')) {
        index += next === '\r' ? 2 : 1;
        continue;
      }
      if (next === undefined) throw new Error('cURL 命令末尾缺少内容');
      if (quote === '"' && !['"', '\\', '$', '`'].includes(next)) {
        word += char;
        continue;
      }
      if (quote === "$'" && !['n', 'r', 't', '\\', "'"].includes(next))
        throw new Error('cURL 含有暂不支持的转义字符');
      const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t' };
      word += quote === "$'" ? (escapes[next] ?? next) : next;
      index++;
      started = true;
    } else if (!quote && /\s/.test(char)) {
      if (started) words.push(word);
      word = '';
      started = false;
    } else {
      if (!quote && /[;&|<>()`]/.test(char))
        throw new Error('请输入一条 cURL 命令，含特殊字符的值请加引号');
      word += char;
      started = true;
    }
  }
  if (quote) throw new Error('cURL 命令中有未闭合的引号');
  if (started) words.push(word);
  return words;
}

export function parseMcpCurl(source: string) {
  const [command, ...words] = curlWords(source);
  if (!/^curl(?:\.exe)?$/i.test(command || '')) throw new Error('请粘贴以 curl 开头的命令');
  const headers = new Headers();
  const data: string[] = [];
  let address = '';
  let method = '';
  let query = false;
  let head = false;
  let json = false;
  let basic: { username: string; password: string } | undefined;
  const multipart: { key: string; value?: string; filename?: string; contentType?: string }[] = [];
  const valueOptions = [
    '-X',
    '--request',
    '--url',
    '-H',
    '--header',
    '-d',
    '--data',
    '--data-ascii',
    '--data-raw',
    '--data-binary',
    '--data-urlencode',
    '--json',
    '-A',
    '--user-agent',
    '-b',
    '--cookie',
    '-F',
    '--form',
    '--form-string',
    '-u',
    '--user',
  ];
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    const longValue = word.startsWith('--') ? word.indexOf('=') : -1;
    const shortValue = /^-[XHdAbFu].+/.test(word);
    const flag = longValue > 0 ? word.slice(0, longValue) : shortValue ? word.slice(0, 2) : word;
    if (valueOptions.includes(flag)) {
      const value =
        longValue > 0 ? word.slice(longValue + 1) : shortValue ? word.slice(2) : words[++index];
      if (value === undefined) throw new Error(`cURL 选项 ${flag} 缺少值`);
      if (flag === '-X' || flag === '--request') method = value.toUpperCase();
      else if (flag === '--url') {
        if (address) throw new Error('一次只能导入一个接口');
        address = value;
      } else if (flag === '-A' || flag === '--user-agent') headers.set('User-Agent', value);
      else if (flag === '-u' || flag === '--user') {
        const separator = value.indexOf(':');
        basic =
          separator < 0
            ? { username: value, password: '' }
            : { username: value.slice(0, separator), password: value.slice(separator + 1) };
      } else if (['-F', '--form', '--form-string'].includes(flag)) {
        const separator = value.indexOf('=');
        if (separator < 1) throw new Error('表单字段应为 名称=值');
        const key = value.slice(0, separator);
        const content = value.slice(separator + 1);
        const [filepath, ...options] =
          flag !== '--form-string' && content.startsWith('@') ? content.slice(1).split(';') : [];
        if (flag !== '--form-string' && content.startsWith('<'))
          throw new Error('请直接填写表单字段的文本内容');
        multipart.push(
          filepath
            ? {
                key,
                filename:
                  options.find((option) => option.startsWith('filename='))?.slice(9) ||
                  filepath.split(/[\\/]/).pop() ||
                  'upload.bin',
                contentType: options.find((option) => option.startsWith('type='))?.slice(5),
              }
            : { key, value: content },
        );
      } else if (flag === '-b' || flag === '--cookie') {
        if (!value.includes('=')) throw new Error('请直接填写 Cookie 字符串');
        headers.set('Cookie', value);
      } else if (flag === '-H' || flag === '--header') {
        const separator = value.indexOf(':');
        if (separator < 1) throw new Error('cURL 请求头格式不正确');
        headers.append(value.slice(0, separator).trim(), value.slice(separator + 1).trim());
      } else {
        if (
          flag !== '--data-raw' &&
          (value.startsWith('@') || (flag === '--data-urlencode' && /^[^=]*@/.test(value)))
        )
          throw new Error('请在 cURL 中直接提供请求体内容');
        if (flag === '--data-urlencode') {
          const separator = value.indexOf('=');
          const encoded = encodeURIComponent(value.slice(separator + 1));
          data.push(separator > 0 ? value.slice(0, separator + 1) + encoded : encoded);
        } else data.push(value);
        if (flag === '--json') json = true;
      }
    } else if (flag === '-G' || flag === '--get') query = true;
    else if (flag === '-I' || flag === '--head') head = true;
    else if (
      [
        '--compressed',
        '-s',
        '--silent',
        '-S',
        '--show-error',
        '-sS',
        '-i',
        '--include',
        '--globoff',
        '-g',
      ].includes(flag)
    )
      continue;
    else if (flag.startsWith('-')) throw new Error(`暂不支持 cURL 选项 ${flag}`);
    else {
      if (address) throw new Error('一次只能导入一个接口');
      address = word;
    }
  }
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Error('cURL 命令缺少有效的接口地址');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new Error('请输入 HTTP 或 HTTPS 地址，并将凭据放在请求头中');
  const body = data.join(json ? '' : '&');
  if (query && body) url.search += (url.search ? '&' : '?') + body;
  if (json && !headers.has('accept')) headers.set('Accept', 'application/json');
  if (data.length && !query && !headers.has('content-type'))
    headers.set('Content-Type', json ? 'application/json' : 'application/x-www-form-urlencoded');
  if (multipart.length && (query || data.length))
    throw new Error('multipart 表单不能和其他请求体选项混用');
  method ||= head ? 'HEAD' : query || (!data.length && !multipart.length) ? 'GET' : 'POST';
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(method))
    throw new Error(`暂不支持 HTTP 方法 ${method}`);
  if ((multipart.length || (body && !query)) && (method === 'GET' || method === 'HEAD'))
    throw new Error(`${method} 请求不能包含请求体，请将参数放入 URL`);
  return {
    url: url.toString(),
    method,
    headers: [...headers.entries()],
    body: query ? '' : body,
    basic,
    multipart,
  };
}

// Parse locally. Do not send raw commands, example values or credentials to the server.
export function importCurl(source: string, base: string) {
  if (source.length > 65536) throw Error('cURL 长度不能超过 64 KiB');
  const request = parseMcpCurl(source);
  const target = new URL(request.url);
  const root = new URL(base || target.origin);
  const prefix = root.pathname.replace(/\/+$/, '');
  if (target.origin !== root.origin || !target.pathname.startsWith(prefix + '/'))
    throw Error('请使用当前服务地址下的接口，其他域名请另建服务');
  if (['OPTIONS', 'HEAD'].includes(request.method)) throw Error('此方法请用 OpenAPI 模式配置');
  const fields: {
    name: string;
    type: string;
    where: string;
    required: boolean;
    fixed: string;
    description: string;
  }[] = [];
  function add(name: string, where: string, type = 'string') {
    if (fields.some((p) => p.name === name)) throw Error('重复参数请用 OpenAPI 模式配置');
    fields.push({ name, where, type, required: false, fixed: '', description: '' });
  }
  target.searchParams.forEach((_, key) => add(key, 'query'));
  let media = 'application/json';
  if (request.multipart.length) {
    media = 'multipart/form-data';
    for (const part of request.multipart) {
      if (part.filename) throw Error('文件上传请用 OpenAPI 模式配置');
      add(part.key, 'body');
    }
  } else if (request.body) {
    media =
      new Headers(request.headers).get('content-type')?.split(';')[0].trim().toLowerCase() || media;
    if (media === 'application/json') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(request.body);
      } catch {
        throw Error('请求体不是有效 JSON');
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        throw Error('请使用 JSON 对象');
      for (const [key, value] of Object.entries(parsed)) {
        if (value === null || typeof value === 'object')
          throw Error('嵌套参数请用 OpenAPI 模式配置');
        add(key, 'body', Number.isInteger(value) ? 'integer' : typeof value);
      }
    } else if (media === 'application/x-www-form-urlencoded') {
      new URLSearchParams(request.body).forEach((_, key) => add(key, 'body'));
    } else throw Error('请使用 JSON 或表单请求');
  }
  return {
    origin: base || target.origin,
    path: target.pathname.slice(prefix.length),
    method: request.method.toLowerCase(),
    media,
    fields,
  };
}
