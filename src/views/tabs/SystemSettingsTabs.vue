<script setup>
import TabHost from '../TabHost.vue'
import BrandingView from '../BrandingView.vue'
import MenuAdminView from '../MenuAdminView.vue'
import AuditLogView from '../AuditLogView.vue'

const tabs = [
  { key: 'branding', label: '品牌设置', component: BrandingView },
  { key: 'menu', label: '菜单管理', component: MenuAdminView },
  { key: 'audit', label: '审计日志', component: AuditLogView },
]
</script>

<template>
  <TabHost :tabs="tabs" />
</template>
