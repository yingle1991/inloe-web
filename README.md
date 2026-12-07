# inloe-web

INLOE 招投标管理端（A4）：企业标注清单维护与覆盖率看板入口。

## 技术栈

- Vue 3 + Vite 6 + Element Plus
- 通过同源代理访问 Java 业务 API（默认 `http://127.0.0.1:18081`），Cookie 会话 + CSRF

## 本地运行

```bash
npm install            # 已配 npmmirror 镜像
npm run dev            # http://localhost:5173
# 指定其他后端：
INLOE_API=http://127.0.0.1:8080 npm run dev
```

后端需要同时运行 INLOE Java API（试点账号登录）。前端登录走后端 `POST /api/auth/login`，与表单登录共用锁定与审计。

## 功能范围

- 标注清单：筛选、分页、新建（可复制现有清单）、导入（Markdown 表格 / CSV）
- 条目维护：新增/编辑/删除/排序/启用停用，整体保存（草稿）
- 发布：企业清单直接发布，集团清单提交审核；版本快照查看、恢复、审核通过/驳回
- 清单设置：启用/停用、租户默认清单设置/取消
- 导出：草稿或指定版本导出 CSV / Markdown（UTF-8 BOM）
- 覆盖率看板：已完成任务列表，跳转业务工作台覆盖率卡片，一键导出覆盖率 CSV（FR-28~30）

## 权限

- ADMIN：全部操作（含发布审核、默认清单、导入）
- APPROVER：只读清单与版本
- SUBMITTER：仅覆盖率看板

## 生产构建

```bash
npm run build          # 产出 dist/，由网关或反向代理托管并转发 /api 与 /workbench
```

## 部署

采用独立静态部署 + 同源反代（`/api`、`/logout`、`/workbench`），详见 `deploy/README.md`：容器方式 `deploy/Dockerfile`，主机方式用 `deploy/default.conf.template` 渲染 nginx 配置。
