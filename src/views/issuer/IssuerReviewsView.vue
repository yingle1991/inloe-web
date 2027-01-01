<script setup>
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { listReviews, voidReview } from '../../api/issuer'

const route = useRoute()
const router = useRouter()
const rows = ref([])
const keyword = ref('')
const projectId = ref(route.query.projectId ? String(route.query.projectId) : '')
const projectLabel = ref(route.query.projectName ? String(route.query.projectName) : '')
const loading = ref(true)
const voiding = ref('')

async function load() {
  loading.value = true
  try {
    rows.value = (await listReviews({ keyword: keyword.value, projectId: projectId.value })).list
  } catch (e) { ElMessage.error(e.message || '查询失败') } finally {
    loading.value = false
  }
}
onMounted(load)

function newReview() {
  router.push({ path: '/workbench/reviews/new', query: projectId.value ? { projectId: projectId.value } : {} })
}

function clearProject() {
  projectId.value = ''
  projectLabel.value = ''
  router.replace({ path: route.path })
  load()
}

async function onVoid(row) {
  const { value } = await ElMessageBox.prompt('作废必填原因，轨迹保留不删除', '作废审查', {
    inputValidator: (v) => !!v?.trim() || '原因必填',
  }).catch(() => ({}))
  if (!value) return
  voiding.value = row.reviewId
  try { await voidReview(row.reviewId, value); ElMessage.success('已作废'); await load() }
  catch (e) { ElMessage.error(e.message || '作废失败') } finally { voiding.value = '' }
}
</script>

<template>
  <el-card>
    <div class="bar">
      <el-input v-model="keyword" placeholder="项目名搜索" clearable style="width: 260px" @keyup.enter="load" />
      <el-button :loading="loading" @click="load">查询</el-button>
      <el-button type="primary" @click="newReview">新建审查</el-button>
      <el-tag v-if="projectId" closable type="info" @close="clearProject">
        按项目筛选：{{ projectLabel || projectId }}
      </el-tag>
    </div>
    <el-table v-loading="loading" :data="rows" empty-text="暂无审查，点击新建审查发起">
      <el-table-column prop="projectName" label="项目" min-width="220" />
      <el-table-column prop="procurementMethodLabel" label="采购方式" width="110" />
      <el-table-column prop="categoryLabel" label="品类" width="80" />
      <el-table-column prop="budgetLabel" label="预算" width="110" />
      <el-table-column label="版本/轮次" width="110">
        <template #default="{ row }">v{{ row.documentVersionNo }} / 第{{ row.roundNo }}轮</template>
      </el-table-column>
      <el-table-column prop="statusLabel" label="状态" width="100" />
      <el-table-column label="四级计数" width="170">
        <template #default="{ row }">
          <el-tag type="danger" size="small">致命 {{ row.byRiskLevel.FATAL }}</el-tag>
          <el-tag type="warning" size="small">严重 {{ row.byRiskLevel.SERIOUS }}</el-tag>
          <el-tag size="small">一般 {{ row.byRiskLevel.GENERAL }}</el-tag>
          <el-tag type="info" size="small">建议 {{ row.byRiskLevel.ADVISORY }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="unclosedCount" label="未闭环" width="80" />
      <el-table-column prop="handlerName" label="经办人" width="130" />
      <el-table-column label="操作" width="220" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="router.push(`/workbench/reviews/${row.reviewId}/report`)">报告</el-button>
          <el-button link type="primary" @click="router.push(`/workbench/reviews/${row.reviewId}/rectify`)">整改复审</el-button>
          <el-button
            v-if="row.allowedActions?.includes('VOID')"
            link
            type="danger"
            :loading="voiding===row.reviewId" :disabled="!!voiding"
            @click="onVoid(row)"
          >作废</el-button>
        </template>
      </el-table-column>
    </el-table>
  </el-card>
</template>

<style scoped>
.bar { display: flex; gap: 12px; margin-bottom: 16px; }
</style>
