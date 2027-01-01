<script setup>
import TabHost from '../TabHost.vue'
import PriceMatchView from '../PriceMatchView.vue'
import PriceListView from '../PriceListView.vue'

const tabs = [
  { key: 'match', label: '清单匹配', component: PriceMatchView, props: { section: 'match' } },
  { key: 'list', label: '价格清单', component: PriceListView },
  { key: 'ingest', label: '入库预览', component: PriceMatchView, props: { section: 'ingest' } },
  { key: 'ontology', label: '物料本体', component: PriceMatchView, props: { section: 'ontology' } },
]
</script>

<template>
  <TabHost :tabs="tabs" />
</template>
