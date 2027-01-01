<script setup>
import TabHost from '../TabHost.vue'
import ModelProvidersView from '../ModelProvidersView.vue'
import TokenUsageView from '../TokenUsageView.vue'

const tabs = [
  { key: 'models', label: '模型配置', component: ModelProvidersView },
  { key: 'usage', label: '用量统计', component: TokenUsageView },
]
</script>

<template>
  <TabHost :tabs="tabs" />
</template>
