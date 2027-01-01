<script setup>
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ISSUER_MOCK, getTodos, listReviews } from '../../api/issuer'

const router = useRouter()
const todos = ref({ summary: {}, list: [] })
const recent = ref([])
const loading = ref(true)

onMounted(async () => {
  try {
    todos.value = await getTodos()
    recent.value = (await listReviews()).list.slice(0, 5)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div v-loading="loading">
    <el-alert
      :title="`招标侧事前审查：辅助审查风险提示，不替代法定审查。${ISSUER_MOCK ? '当前为 mock 数据。' : '已连接真实接口。'}`"
      type="info"
      show-icon
      :closable="false"
      style="margin-bottom: 16px"
    />
    <el-row :gutter="16">
      <el-col :span="6"><el-card><div class="num">{{ todos.summary.pendingConfirm ?? 0 }}</div><div>待确认</div></el-card></el-col>
      <el-col :span="6"><el-card><div class="num">{{ todos.summary.rectifying ?? 0 }}</div><div>整改中</div></el-card></el-col>
      <el-col :span="6"><el-card><div class="num">{{ todos.summary.pendingRecheck ?? 0 }}</div><div>待复审</div></el-card></el-col>
      <el-col :span="6"><el-card><div class="num warn">{{ todos.summary.overdue ?? 0 }}</div><div>超时</div></el-card></el-col>
    </el-row>

    <el-card style="margin-top: 16px">
      <template #header>
        <span>我的待办</span>
        <el-button type="primary" size="small" style="float: right" @click="router.push('/workbench/reviews/new')">
          新建审查
        </el-button>
      </template>
      <el-table :data="todos.list" empty-text="暂无待办">
        <el-table-column prop="typeLabel" label="类型" width="110" />
        <el-table-column prop="projectName" label="项目" />
        <el-table-column prop="findingCount" label="命中数" width="90" />
        <el-table-column label="停留" width="110">
          <template #default="{ row }">
            {{ row.stayDays }} 天
            <el-tag v-if="row.overdue" type="danger" size="small">超时 {{ row.overdueDays }} 天</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="140">
          <template #default="{ row }">
            <el-button link type="primary" @click="router.push(`/workbench/reviews/${row.reviewId}/report`)">看报告</el-button>
            <el-button link type="primary" @click="router.push(`/workbench/reviews/${row.reviewId}/rectify`)">整改</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card style="margin-top: 16px">
      <template #header>最近审查</template>
      <el-table :data="recent" empty-text="暂无审查">
        <el-table-column prop="projectName" label="项目" />
        <el-table-column prop="statusLabel" label="状态" width="110" />
        <el-table-column prop="overallConclusionLabel" label="总体结论" width="200" />
        <el-table-column prop="unclosedCount" label="未闭环" width="90" />
      </el-table>
    </el-card>

    <el-card style="margin-top: 16px">
      <template #header>业务快捷入口</template>
      <div class="quick-links">
        <a class="quick-link" href="/workbench/tasks">分析任务（任务看板）</a>
        <a class="quick-link" href="/workbench/approvals">审批待办</a>
      </div>
    </el-card>
  </div>
</template>

<style scoped>
.num { font-size: 28px; font-weight: 700; }
.warn { color: #f56c6c; }
.quick-links { display: flex; gap: 12px; flex-wrap: wrap; }
.quick-link { display: inline-flex; align-items: center; padding: 8px 14px; border: 1px solid #e2e7f0; border-radius: 10px; font-size: 13px; color: #0f1115; text-decoration: none; }
.quick-link:hover { border-color: #0f1115; background: #f8f9fb; }
</style>
