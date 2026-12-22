# HTTP 工具版 MCPHub

本分支在服务器管理中提供「HTTP 工具」入口。存储和鉴权沿用 MCPHub OpenAPI 后端，镜像内包含前端与适配代码。运行无需 ClaudeUI、源码挂载或额外的 HTTP 桥接进程。

## 使用

- 添加服务器时选择「HTTP 工具」，点击「新增 HTTP 接口」。可从 cURL 识别方法、路径和简单字段，解析在浏览器内完成，不执行命令。示例值和请求头不导入。查询参数默认动态，常量请改为「固定查询」。请在鉴权设置中配置隐藏的 Authorization 请求头。
- 编辑已有服务器时选择「更多操作 → 编辑 → 基本与连接」，点击工具旁的「编辑参数」。先应用到服务，再点击外层保存。客户端需刷新工具列表。服务地址和请求头在该服务器的接口间共享。
- 支持 JSON、URL 编码表单、Multipart 文本字段。GET 使用查询参数。嵌套对象、数组及文件上传请用原生 OpenAPI 模式。只在简单接口中使用 x-flat-input，表单会重新生成该操作的定义。每条路径（含固定查询字符串）只对应一个可视化工具。固定查询字符串的写法依赖 MCPHub，不能保证其他 OpenAPI 软件兼容。
- 「HTTP 工具」是编辑方式，服务列表中协议仍显示 OpenAPI。未标记 x-flat-input 的标准操作仍使用原生 body 格式。运行和结果查看沿用 MCPHub 的工具调用面板。

## Linux 自托管

需要 Docker、Compose v2、Bash、OpenSSL。在仓库根目录执行：

```sh
bash deploy/http/start.sh
cd ~/.local/share/yq-mcphub
docker compose ps
```

脚本用锁定版本的官方运行镜像提供生产依赖，并从当前分支编译前后端。更新依赖时同步检查 Dockerfile 的锁文件比对和基础镜像。默认运行目录可用 MCPHUB_HOME 指定。构建网络受限的 Linux 主机可在确认网络环境后设置 BUILD_NETWORK=host。重复部署会先备份现有配置及数据，再更新 Compose 和 yq.conf。自定义代理规则应在源码中维护。

首次安装默认创建空 yq 分组，不包含任何真实工具或密钥。管理后台 http://127.0.0.1:3388/servers 仅本机访问。管理员 admin 的初始密码在运行目录 .env 中。将工具加入 yq 分组，并给调用方分别创建限该组的 Bearer Key。nginx 仅代理 /mcp/yq，本机查询地址 http://127.0.0.2:3389/mcp/yq。

局域网模式在运行目录 .env 中设置 YQ_LAN_IP 为宿主机实际地址、COMPOSE_FILE=compose.yaml:compose.lan.yaml，执行 docker compose up -d。仅在可信网络使用 HTTP，跨网应配置 HTTPS 和访问控制。新服务器须确认端口未占用。

## 迁移和回滚

迁移现有实例时先停止写入。通过受保护通道复制原运行目录的 data/ 和 .env 到目标运行目录，保留 MCPHUB_CREDENTIAL_ENCRYPTION_KEY。调整 HUB_UID、HUB_GID、数据属主和 YQ_LAN_IP 后再运行脚本。勿将任何运行文件提交到 Git。若只需要配置新客户端，请单独发放新凭据。

回滚前在运行目录停止服务。还原 backup-http.* 中的 Compose 文件、yq.conf 和 .env。原镜像若使用本地标签，按备份 image-id 恢复标签。旧挂载版需保留原 editor/ 目录。通常无需还原 data，避免覆盖上线后的修改。检查配置后运行 docker compose up -d。

## 开发验证

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm exec tsc -p frontend/tsconfig.json
pnpm exec jest --runInBand tests/frontend/httpCurl.test.ts src/clients/__tests__/httpToolInput.test.ts src/clients/__tests__/openapi-request-body-content-types.test.ts
```
