# The runtime already provides Node, Python, uv and the locked production dependencies.
FROM samanhappy/mcphub@sha256:10f2945b9568876646b25a02ad4810ea68310c56ebd5d8d6c67e46c3167113e9 AS runtime
FROM runtime AS builder
WORKDIR /build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs ./
COPY patches patches
RUN cmp pnpm-lock.yaml /app/pnpm-lock.yaml && npm install --prefix /tools pnpm@10.34.9 --ignore-scripts --no-audit --no-fund
ENV PATH="/tools/node_modules/.bin:${PATH}"
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.json ./
COPY src src
COPY scripts scripts
COPY frontend frontend
COPY locales locales
RUN pnpm build

FROM runtime
COPY --from=builder /build/dist /app/dist
COPY --from=builder /build/frontend/dist /app/frontend/dist
COPY --from=builder /build/locales /app/locales
