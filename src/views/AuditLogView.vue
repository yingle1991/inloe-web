<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { exportAuditCsv, isAdmin, queryAudit } from '../api'
import { loadUser, state as session } from '../store'
import { formatTime } from '../format'

const router = useRouter()
const userReady = ref(false)
const admin = computed(() => isAdmin(session.user))

const loading = ref(false)
const exporting = ref(false)
const rows = ref([])
const total = ref(0)
const dateRange = ref([])
const query = reactive({
  page: 1,
  size: 20,
  actor: '',
  action: '',
  object: '',
})

function currentFilters() {
  return {
    actor: query.actor.trim() || undefined,
    action: query.action.trim() || undefined,
    object: query.object.trim() || undefined,
    from: dateRange.value?.[0] || undefined,
    to: dateRange.value?.[1] || undefined,
  }
}

async function load() {
  loading.value = true
  try {
    const data = await queryAudit({
      page: query.page,
      size: query.size,
      ...currentFilters(),
    })
    rows.value = data.items || []
    total.value = data.total || 0
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    loading.value = false
  }
}

function search() {
  query.page = 1
  load()
}

function reset() {
  query.actor = ''
  query.action = ''
  query.object = ''
  dateRange.value = []
  query.page = 1
  load()
}

function hasDetail(detail) {
  return detail && typeof detail === 'object' && Object.keys(detail).length > 0
}

function prettyDetail(detail) {
  if (!hasDetail(detail)) return ''
  return JSON.stringify(detail, null, 2)
}

function detailSummary(detail) {
  if (!hasDetail(detail)) return '—'
  const compact = JSON.stringify(detail)
  return compact.length > 120 ? `${compact.slice(0, 120)}…` : compact
}

async function exportCsv() {
  exporting.value = true
  try {
    const count = await exportAuditCsv(currentFilters())
    ElMessage.success(count ? `已导出 ${count} 条审计记录` : '已导出审计日志')
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    exporting.value = false
  }
}

onMounted(async () => {
  if (!session.user) {
    try {
      await loadUser()
    } catch {
      // 路由守卫会处理未登录跳转
    }
  }
  userReady.value = true
  if (admin.value) await load()
})
</script>

<template>
  <div v-if="!userReady" v-loading="true" class="page-card placeholder" />
  <el-result
    v-else-if="!admin"
    icon="warning"
    title="无权访问"
    sub-title="审计日志仅管理员可查看和导出。"
  >
    <template #extra>
      <el-button type="primary" @click="router.push('/checklists')">返回标注清单</el-button>
    </template>
  </el-result>

  <div v-else class="page-card">
    <div class="page-head">
      <h2>审计日志</h2>
      <p class="sub">
        管理员可查看本租户全部审计记录；登录、用户维护、任务与配置变更均会留痕。导出上限
        10000 行，导出动作本身也会记录审计。
      </p>
    </div>

    <div class="toolbar">
      <el-input
        v-model="query.actor"
        clearable
        placeholder="操作人（用户 ID）"
        style="width: 180px"
        @keyup.enter="search"
      />
      <el-input
        v-model="query.action"
        clearable
        placeholder="动作，如 USER_CREATED"
        style="width: 190px"
        @keyup.enter="search"
      />
      <el-input
        v-model="query.object"
        clearable
        placeholder="对象，如 usr_xxx"
        style="width: 180px"
        @keyup.enter="search"
      />
      <el-date-picker
        v-model="dateRange"
        type="daterange"
        value-format="YYYY-MM-DD"
        start-placeholder="开始日期"
        end-placeholder="结束日期"
        range-separator="至"
        style="width: 260px"
        @change="search"
      />
      <el-button type="primary" :loading="loading" @click="search">查询</el-button>
      <el-button @click="reset">重置</el-button>
      <div class="spacer" />
      <el-button :loading="exporting" @click="exportCsv">导出 CSV</el-button>
    </div>

    <el-table v-loading="loading" :data="rows" row-key="auditId">
      <el-table-column type="expand">
        <template #default="{ row }">
          <div class="detail-box">
            <pre v-if="hasDetail(row.detail)">{{ prettyDetail(row.detail) }}</pre>
            <span v-else class="muted">无附加详情</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="时间" width="150">
        <template #default="{ row }">{{ formatTime(row.at) }}</template>
      </el-table-column>
      <el-table-column label="操作人" min-width="160">
        <template #default="{ row }">
          <div class="actor-cell">
            <span class="mono">{{ row.actor }}</span>
            <span class="muted">{{ row.actorType }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="动作" width="210">
        <template #default="{ row }">
          <el-tag size="small" effect="plain">{{ row.action }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="对象" min-width="150">
        <template #default="{ row }">
          <span class="mono">{{ row.object || '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="详情" min-width="220" show-overflow-tooltip>
        <template #default="{ row }">{{ detailSummary(row.detail) }}</template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无审计记录" />
      </template>
    </el-table>

    <div class="pager">
      <el-pagination
        v-model:current-page="query.page"
        v-model:page-size="query.size"
        :total="total"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next"
        @current-change="load"
        @size-change="() => { query.page = 1; load() }"
      />
    </div>
  </div>
</template>

<style scoped>
.placeholder {
  min-height: 260px;
}

.actor-cell {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}

.detail-box {
  padding: 8px 12px 12px 48px;
}

.detail-box pre {
  margin: 0;
  padding: 12px 14px;
  border-radius: 10px;
  background: #f9fafb;
  border: 1px solid var(--line);
  font-family: ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  color: #3a3d42;
  white-space: pre-wrap;
  word-break: break-word;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

@media (max-width: 720px) {
  .detail-box {
    padding-left: 12px;
  }
}
</style>
