<script setup>
import TabHost from '../TabHost.vue'
import DigitalEmployeesView from '../DigitalEmployeesView.vue'
import AppWorkshopView from '../AppWorkshopView.vue'

const tabs = [
  { key: 'agents', label: '数字员工', component: DigitalEmployeesView },
  { key: 'workshop', label: '应用工坊', component: AppWorkshopView },
]
</script>

<template>
  <TabHost :tabs="tabs" />
</template>
