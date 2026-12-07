# 独立静态部署

管理端以静态站点独立部署，同一域名下反向代理 `/api/`、`/logout`、`/workbench` 到 Java API；不随现有 inloe-web 发版，前端与后端各自发布。

## 构建

```bash
npm ci
npm run build          # 产出 dist/
```

## 方式一：容器（推荐）

镜像只打包已构建的 `dist`，构建阶段不访问 npm 源；CI 或本机先执行上面的 `npm run build`。

```bash
docker build -f deploy/Dockerfile -t inloe-web:0.1.0 .
docker run -d --name inloe-web -p 8082:80 \
  -e INLOE_API_UPSTREAM=http://api:8080 \
  inloe-web:0.1.0
```

镜像基于 `nginx:1.27-alpine`，启动时用 `INLOE_API_UPSTREAM` 渲染 `deploy/default.conf.template`。K8s 部署见 inloe-scm `deploy/k8s/web.yaml`。

## 方式二：主机 nginx

```bash
sudo mkdir -p /var/www/inloe-web && sudo rsync -a --delete dist/ /var/www/inloe-web/
sudo env INLOE_API_UPSTREAM=http://10.0.0.10:8080 \
  envsubst '${INLOE_API_UPSTREAM}' < deploy/default.conf.template \
  | sudo tee /etc/nginx/conf.d/inloe-web.conf
sudo nginx -t && sudo systemctl reload nginx
```

主机方式需把模板中的 `root /usr/share/nginx/html` 改为 `/var/www/inloe-web`。

## 必须保持的约定

- 单域名同源：前端、`/api`、`/workbench` 同一 Host，登录 Cookie 与 CSRF 才可用；跨域拆分需另行改造认证。
- `/workbench/tasks/*/stream` 的 SSE 必须关闭 `proxy_buffering` 并放宽读超时，否则详情页事件不实时。
- 页面路由使用 history 模式，其他路径回退 `index.html`。
- 后端升级不需要重新发前端；前端升级不影响后端。

## 上线自检

```bash
curl -sI http://<host>/ | head -1                 # 200
curl -s http://<host>/api/auth/csrf               # 200，含 token
# 浏览器登录后：清单列表可加载、任务详情 SSE 实时刷新
```

## 回滚

保留上一版 `dist`（或镜像 tag），切换目录/镜像后 reload 即可；后端接口无版本耦合。
