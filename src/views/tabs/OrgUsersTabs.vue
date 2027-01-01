<script setup>
import TabHost from '../TabHost.vue'
import OrgManagementView from '../OrgManagementView.vue'
import UserManagementView from '../UserManagementView.vue'

const tabs = [
  { key: 'orgs', label: '组织管理', component: OrgManagementView },
  { key: 'users', label: '用户管理', component: UserManagementView },
]
</script>

<template>
  <TabHost :tabs="tabs" />
</template>
