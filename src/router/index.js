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
  { path: '/:pathMatch(.*)*', redirect: '/checklists' },
]

export default createRouter({ history: createWebHistory(), routes })
