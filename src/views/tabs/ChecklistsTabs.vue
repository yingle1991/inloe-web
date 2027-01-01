<script setup>
import TabHost from '../TabHost.vue'
import ChecklistListView from '../ChecklistListView.vue'
import CoverageView from '../CoverageView.vue'

const tabs = [
  { key: 'list', label: '清单', component: ChecklistListView },
  { key: 'coverage', label: '覆盖率', component: CoverageView },
]
</script>

<template>
  <TabHost :tabs="tabs" />
</template>
