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
    component: () => import('../views/tabs/ChecklistsTabs.vue'),
  },
  {
    path: '/checklists/:profileId',
    name: 'checklist-detail',
    component: () => import('../views/ChecklistDetailView.vue'),
  },
  {
    path: '/coverage',
    name: 'coverage',
    redirect: '/checklists?tab=coverage',
  },
  {
    path: '/agents',
    name: 'agents',
    component: () => import('../views/tabs/AgentsTabs.vue'),
  },
  {
    path: '/app-workshop',
    name: 'app-workshop',
    redirect: '/agents?tab=workshop',
  },
  {
    path: '/knowledge',
    name: 'knowledge',
    component: () => import('../views/tabs/KnowledgeTabs.vue'),
  },
  {
    path: '/videos',
    name: 'videos',
    redirect: '/knowledge?tab=videos',
  },
  {
    path: '/orgs',
    name: 'orgs',
    component: () => import('../views/tabs/OrgUsersTabs.vue'),
  },
  {
    path: '/users',
    name: 'users',
    redirect: '/orgs?tab=users',
  },
  {
    path: '/models',
    name: 'models',
    component: () => import('../views/tabs/ModelUsageTabs.vue'),
  },
  {
    path: '/usage',
    name: 'usage',
    redirect: '/models?tab=usage',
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
    component: () => import('../views/tabs/SystemSettingsTabs.vue'),
  },
  {
    path: '/menu-admin',
    name: 'menu-admin',
    redirect: '/branding?tab=menu',
  },
  {
    path: '/audit',
    name: 'audit',
    redirect: '/branding?tab=audit',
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
    component: () => import('../views/tabs/PricingTabs.vue'),
  },
  {
    path: '/workbench/price-list',
    name: 'workbench-price-list',
    redirect: '/workbench/price-match?tab=list',
  },
  {
    path: '/workbench/ingest-preview',
    name: 'workbench-ingest-preview',
    redirect: '/workbench/price-match?tab=ingest',
  },
  {
    path: '/workbench/ontology',
    name: 'workbench-ontology',
    redirect: '/workbench/price-match?tab=ontology',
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
    component: () => import('../views/tabs/IssuerConfigTabs.vue'),
  },
  {
    path: '/issuer/audit',
    name: 'issuer-audit',
    redirect: '/issuer/rules?tab=audit',
  },
  { path: '/:pathMatch(.*)*', redirect: '/entry' },
]

export default createRouter({ history: createWebHistory(), routes })
