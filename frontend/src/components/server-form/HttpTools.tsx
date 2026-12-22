import { importCurl } from '../../utils/httpCurl.js';
import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FORM_CONTROL_CLASS } from './FormPrimitives.js';

const json = 'application/json';
const form = 'application/x-www-form-urlencoded';
const button = 'rounded-lg border border-[var(--hub-line)] px-3 py-2 text-sm hover:bg-blue-500/10';
const empty = () => ({
  name: '',
  type: 'string',
  where: 'body',
  required: false,
  description: '',
  fixed: '',
});
type Field = ReturnType<typeof empty>;
type Draft = {
  origin: string;
  path: string;
  method: string;
  name: string;
  summary: string;
  media: string;
  fields: Field[];
  previous: string;
};

type Property = { type: string; description?: string };
type Operation = {
  operationId?: string;
  summary?: string;
  'x-flat-input'?: boolean;
  parameters?: { name: string; schema: Property; description?: string; required?: boolean }[];
  requestBody?: {
    required: boolean;
    content: Record<
      string,
      { schema: { properties: Record<string, Property>; required?: string[] } }
    >;
  };
  responses?: Record<string, { description: string }>;
};
type Document = { servers?: { url: string }[]; paths: Record<string, Record<string, Operation>> };
export function hasHttpTools(schema?: string) {
  if (!schema) return false;
  try {
    const spec: Document = JSON.parse(schema);
    const items = Object.values(spec.paths);
    return (
      items.length > 0 &&
      items.every(
        (item) =>
          Object.keys(item).length === 1 && Object.values(item)[0]?.['x-flat-input'] === true,
      )
    );
  } catch {
    return false;
  }
}

function read(path: string, method: string, op: Operation, origin: string): Draft {
  const [route, query] = path.split('?');
  const media = Object.keys(op.requestBody?.content || {})[0] || json;
  const schema = op.requestBody?.content[media].schema;
  const fields: Field[] = [
    ...Array.from(new URLSearchParams(query), ([name, fixed]) => ({
      ...empty(),
      name,
      where: 'fixed',
      fixed,
    })),
    ...(op.parameters || []).map((p) => ({
      ...empty(),
      name: p.name,
      where: 'query',
      type: p.schema.type,
      required: !!p.required,
      description: p.description || '',
    })),
    ...Object.entries(schema?.properties || {}).map(([name, p]) => ({
      ...empty(),
      name,
      type: p.type,
      description: p.description || '',
      required: schema?.required?.includes(name) || false,
    })),
  ];
  return {
    origin,
    path: route,
    method,
    name: op.operationId || '',
    summary: op.summary || '',
    media,
    fields,
    previous: path,
  };
}

export default function HttpTools({
  value,
  onChange,
}: {
  value: string;
  onChange: (s: string) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const curl = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  let spec: Document;
  try {
    spec = value.trim()
      ? JSON.parse(value)
      : { openapi: '3.1.0', info: { title: 'HTTP API', version: '1.0.0' }, paths: {} };
  } catch {
    return <p>请切换到 OpenAPI 修正 JSON 格式。</p>;
  }
  if (!spec?.paths || typeof spec.paths !== 'object') return null;
  const origin = spec.servers?.[0]?.url || '';
  const tools = Object.entries(spec.paths).flatMap(([path, item]) =>
    Object.entries(item || {})
      .filter(([, op]) => op?.['x-flat-input'] === true && Object.keys(item).length === 1)
      .map(([method, op]) => ({ path, method, op })),
  );
  const open = (d: Draft) => {
    setDraft(d);
    setError('');
    dialog.current?.showModal();
  };
  const update = (change: Partial<Draft>) => draft && setDraft({ ...draft, ...change });
  const field = (i: number, change: Partial<Field>) =>
    draft && update({ fields: draft.fields.map((p, j) => (i === j ? { ...p, ...change } : p)) });
  function apply(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const { origin, path, name, method, summary, media, fields, previous } = draft;
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      return setError('请输入有效的服务地址');
    }
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return setError('服务地址仅支持 HTTP 或 HTTPS，不含凭据、查询参数和锚点。');
    if (!/^\/(?!\/)[^?#\s]*$/.test(path))
      return setError('路径须以单个 / 开头，固定查询参数请在下方填写。');
    const names = new Set<string>(),
      fixed = new URLSearchParams(),
      parameters = [];
    const schema = {
      type: 'object',
      properties: Object.create(null),
      required: [] as string[],
      additionalProperties: false,
    };
    for (const p of fields) {
      if (names.has(p.name) || ['body', '__proto__', 'constructor', 'prototype'].includes(p.name))
        return setError('参数重复或使用保留名称 ' + p.name);
      names.add(p.name);
      if (p.where === 'fixed') fixed.append(p.name, p.fixed);
      if (p.where === 'query')
        parameters.push({
          name: p.name,
          in: 'query',
          description: p.description,
          required: p.required,
          schema: { type: p.type },
        });
      if (p.where === 'body') {
        if (method === 'get') return setError('GET 请使用查询参数。');
        schema.properties[p.name] = { type: p.type, description: p.description };
        if (p.required) schema.required.push(p.name);
      }
    }
    const key = path + (fixed.size ? '?' + fixed : '');
    const paths = { ...spec.paths };
    if (previous && previous !== key) delete paths[previous];
    if (
      (key !== previous && Object.prototype.hasOwnProperty.call(paths, key)) ||
      Object.entries(paths).some(
        ([k, item]) => k !== previous && Object.values(item).some((op) => op?.operationId === name),
      )
    )
      return setError('路径或工具名称已经存在，请检查固定查询参数。');
    paths[key] = {
      [method]: {
        operationId: name,
        summary,
        parameters,
        'x-flat-input': true,
        requestBody:
          method === 'get'
            ? undefined
            : { required: !!schema.required.length, content: { [media]: { schema } } },
        responses: { 200: { description: 'OK' } },
      },
    };
    onChange(
      JSON.stringify(
        {
          ...spec,
          servers: [{ ...spec.servers?.[0], url: origin }, ...(spec.servers || []).slice(1)],
          paths,
        },
        null,
        2,
      ),
    );
    dialog.current?.close();
  }
  return (
    <section className="mb-4 rounded-xl border border-[var(--hub-line)] p-3">
      <div className="flex items-center justify-between gap-2">
        <strong>HTTP 工具</strong>
        <button
          type="button"
          className={button}
          onClick={() => open({ ...read('', 'post', {}, origin), path: '/', name: '' })}
        >
          ＋ 新增 HTTP 接口
        </button>
      </div>
      <p className="text-xs my-2 text-[var(--hub-ink-3)]">
        应用修改后，请保存服务。高级配置可切换到 OpenAPI。
      </p>
      {tools.map(({ path, method, op }) => (
        <div key={path} className="flex gap-3 items-center border-t border-[var(--hub-line)] py-2">
          <div className="flex-1 min-w-0">
            <strong>{op.operationId}</strong>
            <div className="truncate text-xs opacity-70">
              {method.toUpperCase()} {path}
            </div>
          </div>
          <button
            type="button"
            className={button}
            onClick={() => {
              try {
                open(read(path, method, op, origin));
              } catch {
                window.alert('请检查OpenAPI 定义');
              }
            }}
          >
            编辑参数
          </button>
          <button
            type="button"
            className={button}
            onClick={() => {
              if (window.confirm('从服务中移除 ' + op.operationId + '？保存服务后生效。')) {
                delete spec.paths[path];
                onChange(JSON.stringify(spec, null, 2));
              }
            }}
          >
            移除
          </button>
        </div>
      ))}
      {createPortal(
        <dialog
          ref={dialog}
          onCancel={(e) => e.stopPropagation()}
          onClose={() => setDraft(null)}
          className="m-auto w-[min(960px,96vw)] max-h-[92vh] rounded-2xl bg-white text-slate-900 dark:bg-slate-900 dark:text-white backdrop:bg-black/50"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {draft && (
            <form
              onSubmit={(e) => {
                e.stopPropagation();
                apply(e);
              }}
              className="text-sm"
            >
              <header className="sticky top-0 z-10 bg-white dark:bg-slate-900 px-5 py-4 border-b border-[var(--hub-line)] flex items-center justify-between">
                <strong>{draft.previous ? '编辑 HTTP 工具' : '新增 HTTP 接口'}</strong>
                <button type="button" className={button} onClick={() => dialog.current?.close()}>
                  取消
                </button>
              </header>
              <div className="p-5 space-y-4">
                {!draft.previous && (
                  <details className="rounded-lg border border-[var(--hub-line)] p-3">
                    <summary className="cursor-pointer font-medium">从 cURL 导入</summary>
                    <p className="text-xs my-2">
                      仅识别接口、方法与字段，替换当前参数。不会导入请求头、凭据或示例值。
                    </p>
                    <textarea
                      ref={curl}
                      aria-label="cURL"
                      autoComplete="off"
                      spellCheck={false}
                      rows={3}
                      className={FORM_CONTROL_CLASS}
                      placeholder="curl https://example.org/search?q=demo"
                    />
                    <button
                      type="button"
                      className={button}
                      onClick={() => {
                        if (!curl.current) return;
                        try {
                          update(importCurl(curl.current.value, draft.origin));
                          curl.current.value = '';
                          setError('');
                        } catch (err) {
                          setError(err instanceof Error ? err.message : '无法导入');
                        }
                      }}
                    >
                      识别接口参数
                    </button>
                  </details>
                )}
                <label className="block">
                  服务地址（同一服务下所有接口共用）
                  <input
                    className={FORM_CONTROL_CLASS}
                    required
                    type="url"
                    placeholder="https://api.example.com"
                    value={draft.origin}
                    onChange={(e) => update({ origin: e.target.value })}
                  />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label>
                    工具名称
                    <input
                      required
                      pattern="[A-Za-z0-9_\-]+"
                      maxLength={64}
                      className={FORM_CONTROL_CLASS}
                      value={draft.name}
                      onChange={(e) => update({ name: e.target.value })}
                    />
                  </label>
                  <label>
                    接口路径
                    <input
                      required
                      className={FORM_CONTROL_CLASS}
                      value={draft.path}
                      onChange={(e) => update({ path: e.target.value })}
                    />
                  </label>
                  <label>
                    请求方法
                    <select
                      className={FORM_CONTROL_CLASS}
                      value={draft.method}
                      onChange={(e) => update({ method: e.target.value })}
                    >
                      {['get', 'post', 'put', 'patch', 'delete'].map((m) => (
                        <option key={m} value={m}>
                          {m.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    请求体格式
                    <select
                      disabled={draft.method === 'get'}
                      className={FORM_CONTROL_CLASS}
                      value={draft.media}
                      onChange={(e) => update({ media: e.target.value })}
                    >
                      <option value={json}>JSON</option>
                      <option value={form}>表单 (urlencoded)</option>
                      <option value="multipart/form-data">Multipart 文本表单</option>
                    </select>
                  </label>
                </div>
                <label className="block">
                  工具描述
                  <textarea
                    className={FORM_CONTROL_CLASS}
                    value={draft.summary}
                    onChange={(e) => update({ summary: e.target.value })}
                  />
                </label>
                <p className="text-xs opacity-80">
                  固定查询参数会写入 URL。密钥请在服务的鉴权设置中填写。
                </p>
                {draft.fields.map((p, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-2 md:grid-cols-[1fr_1fr_1fr_1.5fr_auto_auto] gap-2 items-end border-t border-[var(--hub-line)] pt-2"
                  >
                    <label>
                      参数名
                      <input
                        required
                        pattern="[A-Za-z0-9_.\-]+"
                        className={FORM_CONTROL_CLASS}
                        value={p.name}
                        onChange={(e) => field(i, { name: e.target.value })}
                      />
                    </label>
                    <label>
                      位置
                      <select
                        className={FORM_CONTROL_CLASS}
                        value={p.where}
                        onChange={(e) => field(i, { where: e.target.value })}
                      >
                        <option value="body">请求体</option>
                        <option value="query">查询参数</option>
                        <option value="fixed">固定查询</option>
                      </select>
                    </label>
                    <label>
                      类型
                      <select
                        className={FORM_CONTROL_CLASS}
                        disabled={p.where === 'fixed'}
                        value={p.where === 'fixed' ? 'string' : p.type}
                        onChange={(e) => field(i, { type: e.target.value })}
                      >
                        {['string', 'integer', 'number', 'boolean'].map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </label>
                    {p.where === 'fixed' ? (
                      <label>
                        固定值
                        <input
                          className={FORM_CONTROL_CLASS}
                          value={p.fixed}
                          onChange={(e) => field(i, { fixed: e.target.value })}
                        />
                      </label>
                    ) : (
                      <label>
                        参数描述
                        <input
                          className={FORM_CONTROL_CLASS}
                          value={p.description}
                          onChange={(e) => field(i, { description: e.target.value })}
                        />
                      </label>
                    )}
                    <label className="py-2">
                      <input
                        type="checkbox"
                        disabled={p.where === 'fixed'}
                        checked={p.required}
                        onChange={(e) => field(i, { required: e.target.checked })}
                      />{' '}
                      必填
                    </label>
                    <button
                      type="button"
                      className={button}
                      onClick={() => update({ fields: draft.fields.filter((_, j) => i !== j) })}
                    >
                      删除
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className={button}
                  onClick={() =>
                    update({
                      fields: [
                        ...draft.fields,
                        { ...empty(), where: draft.method === 'get' ? 'query' : 'body' },
                      ],
                    })
                  }
                >
                  ＋ 添加参数
                </button>
              </div>
              <footer className="sticky bottom-0 px-5 py-3 bg-white dark:bg-slate-900 border-t border-[var(--hub-line)] flex items-center justify-between">
                <span role="alert" className="text-red-500">
                  {error}
                </span>
                <button type="submit" className="bg-blue-600 rounded-lg text-white px-4 py-2">
                  应用到服务
                </button>
              </footer>
            </form>
          )}
        </dialog>,
        document.body,
      )}
    </section>
  );
}
