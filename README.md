# inloe-web

INLOE 招投标管理端（A4）：标注清单维护与覆盖率看板、数字员工、业务知识库、视频知识管理，并承载部分业务工作台页面。

## 技术栈

- Vue 3 + Vite 6 + Element Plus
- 通过同源代理访问 Java 业务 API（本地开发默认 `http://127.0.0.1:18081`，可用 `INLOE_API` 覆盖），Cookie 会话 + CSRF

## 本地运行

```bash
npm install            # 已配 npmmirror 镜像
npm run dev            # http://localhost:5173
# 指定其他后端：
INLOE_API=http://127.0.0.1:8080 npm run dev
```

后端需要同时运行 INLOE Java API（试点账号登录）。前端登录走后端 `POST /api/auth/login`，与表单登录共用锁定与审计（CSRF 由 `/api/auth/csrf` 匿名获取）。

## 页面与功能范围

- `/login` 登录
- `/checklists` 标注清单：层级/状态/关键字筛选、分页；新建（可复制现有清单、可填金额区间）、导入（Markdown 表格 / CSV，支持选文件解析）
- `/checklists/:profileId` 清单详情：信息编辑、金额区间（下限/上限，万元不含税，左闭右开）、启停、默认；条目新增/编辑/删除/分组内上移下移/启用停用，整体保存草稿；发布（企业直发 / 集团送审）；版本快照查看、恢复、审核通过/驳回；导出 CSV / Markdown（UTF-8 BOM）
- `/coverage` 覆盖率看板：已完成任务列表，跳转 `/workbench/tasks/{taskId}` 覆盖率卡片，一键导出覆盖率 CSV（FR-28~30）
- `/agents` 数字员工：按名称/行业/能力/ID 筛选，查看与试运行数字员工，维护指令与技能（Skill 导入/编辑/停用）
- `/knowledge` 知识库检索：选择知识库进行问答检索（未选时使用服务端默认知识库）
- `/videos` 视频知识：视频上传（对象存储预签名直传、可见范围设置）、按标题/类型/状态筛选；详情含解析结论、转写文本、关键帧、知识切片与视频问答；支持人工确认解析结论、生成同步包/直接写入千帆知识库/登记映射等同步动作

## 权限

- ADMIN：全部操作（含发布审核、默认清单、导入、数字员工与知识维护）
- APPROVER：只读清单与版本
- SUBMITTER：仅覆盖率看板

具体接口权限以 Java 后端校验为准。

## 生产构建

```bash
npm run build          # 产出 dist/，由 nginx 托管并同源反代 /api、/logout、/workbench
```

## 部署

采用独立静态部署 + 同源反代（`/api`、`/logout`、`/workbench`、SSE 禁缓冲），详见 `deploy/README.md`：容器方式 `deploy/Dockerfile`（nginx 1.27-alpine + `deploy/default.conf.template`）；POC 环境 K8s 清单见主仓库 `INLOE-DSH-POC/deploy/k8s/web.yaml`（镜像 `inloe-web:k8s-ann1`，2 副本）。
