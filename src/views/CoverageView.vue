<script setup>
import { onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { exportCoverageCsv, listTasks } from '../api'
import { formatTime, isGeneralTask, taskProjectLabel, taskStateLabel, taskTypeLabel } from '../format'

const loading = ref(false)
const rows = ref([])
const total = ref(0)
const query = reactive({ page: 1, size: 10 })

async function load() {
  loading.value = true
  try {
    const data = await listTasks({
      state: 'COMPLETED',
      page: query.page,
      size: query.size,
    })
    rows.value = data.items || []
    total.value = data.total || 0
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    loading.value = false
  }
}

async function exportCsv(row) {
  try {
    const count = await exportCoverageCsv(row.taskId)
    ElMessage.success(count ? `已导出 ${count} 条覆盖明细` : '已导出覆盖率 CSV')
  } catch (error) {
    ElMessage.error(error.message)
  }
}

function openWorkbench(row) {
  window.open(`/workbench/tasks/${row.taskId}`, '_blank', 'noopener')
}

onMounted(load)
</script>

<template>
  <div class="page-card">
    <div class="page-head">
      <h2>覆盖率看板</h2>
      <p class="sub">已完成且产出结果的任务；覆盖率卡片与未命中明细在业务工作台查看。</p>
    </div>
    <div class="toolbar">
      <div class="spacer" />
      <el-button @click="load">刷新</el-button>
    </div>

    <el-alert
      type="info"
      :closable="false"
      show-icon
      title="覆盖率为命中条目数 / 清单条目数；低于阈值（90%）需人工复核。CSV 提供逐条判定与原文定位。"
      style="margin-bottom: 16px"
    />

    <el-table v-loading="loading" :data="rows">
      <el-table-column label="任务 ID" min-width="260">
        <template #default="{ row }">
          <span class="mono">{{ row.taskId }}</span>
        </template>
      </el-table-column>
      <el-table-column label="项目 / 任务域" width="150">
        <template #default="{ row }">{{ taskProjectLabel(row) }}</template>
      </el-table-column>
      <el-table-column label="类型" width="180">
        <template #default="{ row }">{{ taskTypeLabel(row.taskType) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="110">
        <template #default="{ row }">
          <el-tag size="small" type="success">{{ taskStateLabel(row.state) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="创建时间" width="170">
        <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
      </el-table-column>
      <el-table-column label="创建人" width="200" show-overflow-tooltip prop="creator" />
      <el-table-column label="操作" width="220" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openWorkbench(row)">
            {{ isGeneralTask(row) ? '查看任务详情' : '查看覆盖率' }}
          </el-button>
          <el-button
            v-if="!isGeneralTask(row)"
            link
            :disabled="row.resultAvailable === false"
            @click="exportCsv(row)"
          >
            导出 CSV
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无已完成任务" />
      </template>
    </el-table>

    <div class="pager">
      <el-pagination
        v-model:current-page="query.page"
        v-model:page-size="query.size"
        :total="total"
        :page-sizes="[10, 20, 50]"
        layout="total, sizes, prev, pager, next"
        @current-change="load"
        @size-change="() => { query.page = 1; load() }"
      />
    </div>
  </div>
</template>

<style scoped>
.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}
</style>
