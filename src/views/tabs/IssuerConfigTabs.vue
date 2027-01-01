<script setup>
import TabHost from '../TabHost.vue'
import IssuerRulesView from '../issuer/IssuerRulesView.vue'
import IssuerAuditView from '../issuer/IssuerAuditView.vue'

const tabs = [
  { key: 'rules', label: '规则库', component: IssuerRulesView },
  { key: 'audit', label: '审查轨迹', component: IssuerAuditView },
]
</script>

<template>
  <TabHost :tabs="tabs" />
</template>
