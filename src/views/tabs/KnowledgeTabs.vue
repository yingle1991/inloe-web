<script setup>
import TabHost from '../TabHost.vue'
import KnowledgeView from '../KnowledgeView.vue'
import VideoKnowledgeView from '../VideoKnowledgeView.vue'

const tabs = [
  { key: 'docs', label: '文档', component: KnowledgeView },
  { key: 'videos', label: '视频', component: VideoKnowledgeView },
]
</script>

<template>
  <TabHost :tabs="tabs" />
</template>
