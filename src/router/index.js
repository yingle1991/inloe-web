import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('../views/LoginView.vue'),
    meta: { public: true },
  },
  { path: '/', redirect: '/entry' },
  {
    path: '/entry',
    name: 'entry',
    component: () => import('../views/EntryView.vue'),
    meta: { layout: 'bare' },
  },
  {
    path: '/checklists',
    name: 'checklists',
    component: () => import('../views/ChecklistListView.vue'),
  },
  {
    path: '/checklists/:profileId',
    name: 'checklist-detail',
    component: () => import('../views/ChecklistDetailView.vue'),
  },
  {
    path: '/coverage',
    name: 'coverage',
    component: () => import('../views/CoverageView.vue'),
  },
  {
    path: '/agents',
    name: 'agents',
    component: () => import('../views/DigitalEmployeesView.vue'),
  },
  {
    path: '/app-workshop',
    name: 'app-workshop',
    component: () => import('../views/AppWorkshopView.vue'),
  },
  {
    path: '/knowledge',
    name: 'knowledge',
    component: () => import('../views/KnowledgeView.vue'),
  },
  {
    path: '/videos',
    name: 'videos',
    component: () => import('../views/VideoKnowledgeView.vue'),
  },
  {
    path: '/orgs',
    name: 'orgs',
    component: () => import('../views/OrgManagementView.vue'),
  },
  {
    path: '/users',
    name: 'users',
    component: () => import('../views/UserManagementView.vue'),
  },
  {
    path: '/models',
    name: 'models',
    component: () => import('../views/ModelProvidersView.vue'),
  },
  {
    path: '/usage',
    name: 'usage',
    component: () => import('../views/TokenUsageView.vue'),
  },
  {
    path: '/flow-templates',
    name: 'flow-templates',
    component: () => import('../views/FlowTemplatesView.vue'),
  },
  {
    path: '/notice-sites',
    name: 'notice-sites',
    component: () => import('../views/NoticeSitesView.vue'),
  },
  {
    path: '/branding',
    name: 'branding',
    component: () => import('../views/BrandingView.vue'),
  },
  {
    path: '/menu-admin',
    name: 'menu-admin',
    component: () => import('../views/MenuAdminView.vue'),
  },
  {
    path: '/audit',
    name: 'audit',
    component: () => import('../views/AuditLogView.vue'),
  },
  // 业务端（采购/审计业务人员）：独立工作台壳
  {
    path: '/workbench',
    name: 'workbench-home',
    component: () => import('../views/issuer/IssuerHomeView.vue'),
  },
  {
    path: '/workbench/reviews',
    name: 'workbench-reviews',
    component: () => import('../views/issuer/IssuerReviewsView.vue'),
  },
  {
    path: '/workbench/reviews/new',
    name: 'workbench-review-new',
    component: () => import('../views/issuer/IssuerNewReviewView.vue'),
  },
  {
    path: '/workbench/reviews/:id/report',
    name: 'workbench-report',
    component: () => import('../views/issuer/IssuerReportView.vue'),
  },
  {
    path: '/workbench/reviews/:id/rectify',
    name: 'workbench-rectify',
    component: () => import('../views/issuer/IssuerRectifyView.vue'),
  },
  {
    path: '/workbench/price-match',
    name: 'workbench-price-match',
    component: () => import('../views/PriceMatchView.vue'),
    props: { section: 'match' },
  },
  {
    path: '/workbench/price-list',
    name: 'workbench-price-list',
    component: () => import('../views/PriceListView.vue'),
  },
  {
    path: '/workbench/ingest-preview',
    name: 'workbench-ingest-preview',
    component: () => import('../views/PriceMatchView.vue'),
    props: { section: 'ingest' },
  },
  {
    path: '/workbench/ontology',
    name: 'workbench-ontology',
    component: () => import('../views/PriceMatchView.vue'),
    props: { section: 'ontology' },
  },
  // 旧业务路径重定向兼容
  { path: '/issuer', redirect: '/workbench' },
  { path: '/issuer/reviews', redirect: '/workbench/reviews' },
  { path: '/issuer/reviews/new', redirect: '/workbench/reviews/new' },
  { path: '/issuer/reviews/:id/report', redirect: (to) => `/workbench/reviews/${to.params.id}/report` },
  { path: '/issuer/reviews/:id/rectify', redirect: (to) => `/workbench/reviews/${to.params.id}/rectify` },
  // 管理端：只留规则库配置与审查轨迹
  {
    path: '/issuer/rules',
    name: 'issuer-rules',
    component: () => import('../views/issuer/IssuerRulesView.vue'),
  },
  {
    path: '/issuer/audit',
    name: 'issuer-audit',
    component: () => import('../views/issuer/IssuerAuditView.vue'),
  },
  { path: '/:pathMatch(.*)*', redirect: '/entry' },
]

export default createRouter({ history: createWebHistory(), routes })
