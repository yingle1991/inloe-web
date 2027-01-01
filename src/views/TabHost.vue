<script setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const props = defineProps({ tabs: { type: Array, required: true } })
const route = useRoute()
const router = useRouter()

const active = computed({
  get: () => (props.tabs.some((t) => t.key === route.query.tab) ? route.query.tab : props.tabs[0].key),
  set: (key) => router.replace({ path: route.path, query: { ...route.query, tab: key } }),
})
</script>

<template>
  <el-tabs v-model="active" class="tab-host">
    <el-tab-pane v-for="t in tabs" :key="t.key" :label="t.label" :name="t.key" lazy>
      <component :is="t.component" v-bind="t.props || {}" />
    </el-tab-pane>
  </el-tabs>
</template>
