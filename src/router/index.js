import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('../views/LoginView.vue'),
    meta: { public: true },
  },
  { path: '/', redirect: '/checklists' },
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
    path: '/audit',
    name: 'audit',
    component: () => import('../views/AuditLogView.vue'),
  },
  { path: '/:pathMatch(.*)*', redirect: '/checklists' },
]

export default createRouter({ history: createWebHistory(), routes })
