# HTTP 工具版 MCPHub

本分支在服务器管理中提供「HTTP 工具」入口。存储和鉴权沿用 MCPHub OpenAPI 后端，镜像内包含前端与适配代码。运行无需 ClaudeUI、源码挂载或额外的 HTTP 桥接进程。

## 使用

- 添加服务器时选择「HTTP 工具」，点击「新增 HTTP 接口」。可从 cURL 识别方法、路径和简单字段，解析在浏览器内完成，不执行命令。示例值和请求头不导入。查询参数默认动态，常量请改为「固定查询」。请在鉴权设置中配置隐藏的 Authorization 请求头。
- 编辑已有服务器时选择「更多操作 → 编辑 → 基本与连接」，点击工具旁的「编辑参数」。先应用到服务，再点击外层保存。客户端需刷新工具列表。服务地址和请求头在该服务器的接口间共享。
- 支持 JSON、URL 编码表单、Multipart 文本字段。GET 使用查询参数。嵌套对象、数组及文件上传请用原生 OpenAPI 模式。只在简单接口中使用 x-flat-input，表单会重新生成该操作的定义。每条路径（含固定查询字符串）只对应一个可视化工具。固定查询字符串的写法依赖 MCPHub，不能保证其他 OpenAPI 软件兼容。
- 「HTTP 工具」是编辑方式，服务列表中协议仍显示 OpenAPI。未标记 x-flat-input 的标准操作仍使用原生 body 格式。运行和结果查看沿用 MCPHub 的工具调用面板。

## Linux 服务器部署

使用 Docker、Compose v2、Bash 和 OpenSSL。以下命令都在仓库根目录执行，无需 export 环境变量。首次启动会构建镜像、从 .env.example 初始化 .env、生成密码与密钥，并创建空的 yq 分组。

```sh
bash start.sh
docker compose ps
grep '^ADMIN_PASSWORD=' .env
```

管理员账号为 admin。后台仅绑定 http://127.0.0.1:3388/servers 。在另一台电脑上可用 `ssh -L 13388:127.0.0.1:3388 user@server` 建立隧道后访问 http://127.0.0.1:13388/servers 。通过 OpenAPI 导入服务，加入 yq 分组，再为各个客户端生成限该组的 Bearer Key。

本机查询地址为 http://127.0.0.2:3389/mcp/yq 。如果要开放给局域网，可在首次启动前复制 .env.example 为 .env，或者启动后直接编辑 .env。取消下面两行的注释并替换为服务器真实内网 IP。

```dotenv
YQ_LAN_IP=192.168.1.100
COMPOSE_FILE=compose.yaml:compose.lan.yaml
```

已启动时执行 `docker compose up -d` 使配置生效。Nginx 仅代理 /mcp/yq。明文 HTTP 限可信网络使用，跨网应配置 HTTPS 和访问控制。默认构建网络不可用时可在 Linux 上确认网络环境后将 .env 中的 BUILD_NETWORK 设为 host，再运行启动脚本。

## 日常操作

```sh
docker compose logs -f
docker compose restart
docker compose down
docker compose up -d
```

升级代码后再次运行 `bash start.sh`。脚本在重建容器前备份 .env 和 runtime/data/ 到 runtime/backups/，不会覆盖已有工具和凭据。旧命令 `bash deploy/http/start.sh` 仍可使用。镜像使用锁定版本的官方生产依赖，更新锁文件时要同步检查 deploy/http/Dockerfile 基础镜像。

根目录 .env 和整个 runtime/ 已从 Git 与 Docker 构建上下文排除。请勿用 git clean -fdx 清理部署目录。另行安全备份 .env 和 runtime/data/，丢失原加密密钥会导致已存凭据无法使用。不要用 .env.example 覆盖现有 .env。

## 从旧目录升级（仅限已有实例）

只有旧目录、容器已经停止时，直接运行 `bash start.sh` 即可。脚本不会从旧目录导入数据。

若同一 Compose 项目的旧服务仍在运行，可选择：

- 全新部署时执行 `bash start.sh --fresh`。构建完成后 Compose 会替换旧容器，旧目录仍保留。新实例默认使用项目内的密码和密钥，需重新配置工具和访问凭据。已有项目数据时此选项不会清空或重置它。后续更新用 `bash start.sh` 即可。
- 需要保留原账号、密钥和工具时，先确认当前仓库没有 .env 和 runtime/data，再在根目录执行以下一次性操作。自定义旧目录的用户请替换路径。

```sh
docker compose --project-directory "$HOME/.local/share/yq-mcphub" stop hub
mkdir -p -m 700 runtime
cp -an ~/.local/share/yq-mcphub/.env .
cp -an ~/.local/share/yq-mcphub/data runtime/
bash start.sh
```

旧目录保留作备份。若需回滚，在新仓库执行 docker compose down，确认旧目录仍有对应的镜像、凭据及配置后在旧目录恢复。切换后新增的数据需单独备份。

## 开发验证

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm exec tsc -p frontend/tsconfig.json
pnpm exec jest --runInBand tests/frontend/httpCurl.test.ts src/clients/__tests__/httpToolInput.test.ts src/clients/__tests__/openapi-request-body-content-types.test.ts
```
