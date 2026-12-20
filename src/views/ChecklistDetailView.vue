<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  clearDefaultProfile,
  exportProfileFile,
  getProfile,
  getVersion,
  isAdmin,
  listVersions,
  patchProfileStatus,
  publishProfile,
  replaceItems,
  restoreVersion,
  reviewVersion,
  setDefaultProfile,
  updateProfile,
} from '../api'
import { state } from '../store'
import {
  formatAmountRange,
  formatTime,
  scopeLabel,
  scopeTagType,
  versionStatusLabel,
  versionStatusType,
} from '../format'

const route = useRoute()
const router = useRouter()
const profileId = route.params.profileId

const admin = computed(() => isAdmin(state.user))
const loading = ref(false)
const profile = ref(null)
const items = ref([])
const versions = ref([])
const activeTab = ref('items')
const dirty = ref(false)
const saving = ref(false)
let tempSeq = 0

const metaVisible = ref(false)
const metaForm = reactive({ name: '', description: '', minAmountWan: '', maxAmountWan: '' })

function yuanToWan(value) {
  if (value === null || value === undefined || value === '') return ''
  return String(Number(value) / 10000)
}

function parseWan(value, label) {
  const text = String(value ?? '').trim()
  if (!text) return null
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`${label}须为非负数字`)
  return Number((Number(text) * 10000).toFixed(2))
}

const itemVisible = ref(false)
const itemForm = reactive({
  key: '',
  group: '',
  clause: '',
  content: '',
  consequence: '',
  keywords: '',
  enabled: true,
})
const editingIndex = ref(-1)

const publishVisible = ref(false)
const publishNote = ref('')
const publishing = ref(false)

const snapshotVisible = ref(false)
const snapshot = ref(null)
const snapshotLoading = ref(false)

const reviewVisible = ref(false)
const reviewApprove = ref(true)
const reviewComment = ref('')
const reviewTarget = ref(null)
const reviewing = ref(false)

const consequenceOptions = ['废标', '否决投标', '重大偏差', '一般偏差', '评分项', '付款条件', '履约风险']

async function load() {
  loading.value = true
  try {
    profile.value = await getProfile(profileId)
    items.value = (profile.value.items || []).map((item) => ({ ...item, key: item.itemId }))
    dirty.value = false
    versions.value = await listVersions(profileId)
  } catch (error) {
    ElMessage.error(error.message)
    router.replace('/checklists')
  } finally {
    loading.value = false
  }
}

function openMeta() {
  Object.assign(metaForm, {
    name: profile.value.name,
    description: profile.value.description || '',
    minAmountWan: yuanToWan(profile.value.minAmount),
    maxAmountWan: yuanToWan(profile.value.maxAmount),
  })
  metaVisible.value = true
}

async function saveMeta() {
  let minAmount
  let maxAmount
  try {
    minAmount = parseWan(metaForm.minAmountWan, '金额下限')
    maxAmount = parseWan(metaForm.maxAmountWan, '金额上限')
    if (minAmount !== null && maxAmount !== null && maxAmount <= minAmount) {
      throw new Error('金额上限必须大于下限')
    }
  } catch (error) {
    ElMessage.warning(error.message)
    return
  }
  try {
    profile.value = await updateProfile(profileId, {
      name: metaForm.name.trim(),
      description: metaForm.description || null,
      minAmount,
      maxAmount,
    })
    metaVisible.value = false
    ElMessage.success('信息已保存')
  } catch (error) {
    ElMessage.error(error.message)
  }
}

async function toggleStatus() {
  const next = profile.value.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
  try {
    await ElMessageBox.confirm(
      next === 'ACTIVE' ? '启用后该清单可用于新建任务。' : '停用后新建任务将不能再选择该清单。',
      next === 'ACTIVE' ? '启用清单' : '停用清单',
      { type: 'warning' },
    )
  } catch {
    return
  }
  try {
    profile.value = await patchProfileStatus(profileId, next)
    ElMessage.success(next === 'ACTIVE' ? '已启用' : '已停用')
  } catch (error) {
    ElMessage.error(error.message)
  }
}

async function toggleDefault() {
  try {
    profile.value = profile.value.isDefault
      ? await clearDefaultProfile(profileId)
      : await setDefaultProfile(profileId)
    ElMessage.success(profile.value.isDefault ? '已设为默认清单' : '已取消默认')
  } catch (error) {
    ElMessage.error(error.message)
  }
}

function openAdd() {
  editingIndex.value = -1
  tempSeq += 1
  Object.assign(itemForm, {
    key: `tmp_${tempSeq}`,
    group: items.value.length ? items.value[items.value.length - 1].group || '' : '',
    clause: '',
    content: '',
    consequence: '',
    keywords: '',
    enabled: true,
  })
  itemVisible.value = true
}

function openEdit(row) {
  editingIndex.value = items.value.findIndex((item) => item.key === row.key)
  Object.assign(itemForm, {
    key: row.key,
    group: row.group || '',
    clause: row.clause || '',
    content: row.content || '',
    consequence: row.consequence || '',
    keywords: row.keywords || '',
    enabled: row.enabled !== false,
  })
  itemVisible.value = true
}

function applyItem() {
  if (!itemForm.group.trim() || !itemForm.content.trim()) {
    ElMessage.warning('分组与条目内容为必填')
    return
  }
  const value = {
    key: itemForm.key,
    itemId: itemForm.key.startsWith('tmp_') ? null : itemForm.key,
    group: itemForm.group.trim(),
    clause: itemForm.clause.trim(),
    content: itemForm.content.trim(),
    consequence: itemForm.consequence,
    keywords: itemForm.keywords.trim(),
    enabled: itemForm.enabled,
  }
  if (editingIndex.value >= 0) {
    items.value.splice(editingIndex.value, 1, value)
  } else {
    items.value.push(value)
  }
  dirty.value = true
  itemVisible.value = false
}

async function removeItem(row) {
  try {
    await ElMessageBox.confirm(`删除条目「${row.content.slice(0, 30)}」？保存后生效。`, '删除条目', {
      type: 'warning',
    })
  } catch {
    return
  }
  items.value = items.value.filter((item) => item.key !== row.key)
  dirty.value = true
}

function moveWithinGroup(index, delta) {
  const group = items.value[index].group
  const positions = items.value
    .map((item, i) => (item.group === group ? i : -1))
    .filter((i) => i >= 0)
  const pos = positions.indexOf(index)
  const swapPos = pos + delta
  if (swapPos < 0 || swapPos >= positions.length) return
  const swapIndex = positions[swapPos]
  const next = items.value.slice()
  ;[next[index], next[swapIndex]] = [next[swapIndex], next[index]]
  items.value = next
  dirty.value = true
}

async function saveItems() {
  if (!items.value.length) {
    ElMessage.warning('至少保留一个条目')
    return
  }
  saving.value = true
  try {
    const payload = items.value.map((item, index) => ({
      itemId: item.itemId || null,
      group: item.group,
      clause: item.clause || null,
      content: item.content,
      consequence: item.consequence || null,
      keywords: item.keywords || null,
      enabled: item.enabled,
      sortOrder: index + 1,
    }))
    const saved = await replaceItems(profileId, payload)
    items.value = (saved || []).map((item) => ({ ...item, key: item.itemId }))
    dirty.value = false
    profile.value.draftCount = items.value.length
    ElMessage.success('条目已保存')
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    saving.value = false
  }
}

function openPublish() {
  if (dirty.value) {
    ElMessage.warning('有未保存的条目修改，请先保存再发布')
    return
  }
  publishNote.value = ''
  publishVisible.value = true
}

async function submitPublish() {
  publishing.value = true
  try {
    const result = await publishProfile(profileId, publishNote.value || null)
    const reviewing = result.status === 'REVIEWING'
    ElMessage.success(
      reviewing
        ? `已提交集团审核（v${result.version ?? '?'}）`
        : `已发布 v${result.version ?? '?'}`,
    )
    publishVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    publishing.value = false
  }
}

async function viewSnapshot(row) {
  snapshotVisible.value = true
  snapshotLoading.value = true
  snapshot.value = null
  try {
    snapshot.value = await getVersion(profileId, row.version)
  } catch (error) {
    ElMessage.error(error.message)
    snapshotVisible.value = false
  } finally {
    snapshotLoading.value = false
  }
}

async function restore(row) {
  try {
    await ElMessageBox.confirm(
      `将 v${row.version} 的内容恢复为当前草稿（覆盖现有条目），是否继续？`,
      '恢复版本',
      { type: 'warning' },
    )
  } catch {
    return
  }
  try {
    const restored = await restoreVersion(profileId, row.version)
    items.value = (restored || []).map((item) => ({ ...item, key: item.itemId }))
    dirty.value = false
    ElMessage.success('已恢复到该版本草稿')
  } catch (error) {
    ElMessage.error(error.message)
  }
}

function openReview(row, approve) {
  reviewTarget.value = row
  reviewApprove.value = approve
  reviewComment.value = ''
  reviewVisible.value = true
}

async function submitReview() {
  reviewing.value = true
  try {
    await reviewVersion(
      profileId,
      reviewTarget.value.version,
      reviewApprove.value,
      reviewComment.value || null,
    )
    ElMessage.success(reviewApprove.value ? '已通过审核并发布' : '已驳回')
    reviewVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    reviewing.value = false
  }
}

async function exportFile(format, version) {
  try {
    await exportProfileFile(profileId, { format, version })
  } catch (error) {
    ElMessage.error(error.message)
  }
}

onBeforeRouteLeave(() => {
  if (dirty.value) {
    return window.confirm('条目有未保存的修改，确定离开？')
  }
  return true
})

onMounted(load)
</script>

<template>
  <div v-loading="loading">
    <div class="page-card head" v-if="profile">
      <div class="head-main">
        <el-button link @click="router.push('/checklists')">← 返回列表</el-button>
        <h2>
          {{ profile.name }}
          <el-tag v-if="profile.isDefault" size="small" type="success">默认</el-tag>
        </h2>
        <div class="tags">
          <el-tag size="small" :type="scopeTagType(profile.scopeLevel)">
            {{ scopeLabel(profile.scopeLevel) }}
          </el-tag>
          <el-tag size="small" :type="profile.status === 'ACTIVE' ? 'success' : 'info'">
            {{ profile.status === 'ACTIVE' ? '启用' : '停用' }}
          </el-tag>
          <span class="muted">
            金额区间（不含税）：{{ formatAmountRange(profile.minAmount, profile.maxAmount) }}
          </span>
          <span class="muted">当前版本：<span class="mono version-id" :title="profile.currentVersionId || ''">{{ profile.currentVersionId || '未发布' }}</span></span>
          <span class="muted">更新于 {{ formatTime(profile.updatedAt) }}</span>
        </div>
        <p v-if="profile.description" class="desc">{{ profile.description }}</p>
      </div>

      <div class="head-actions">
        <template v-if="admin">
          <el-button @click="openMeta">编辑信息</el-button>
          <el-button @click="toggleStatus">
            {{ profile.status === 'ACTIVE' ? '停用' : '启用' }}
          </el-button>
          <el-button
            :disabled="!profile.currentVersionId || profile.status !== 'ACTIVE'"
            @click="toggleDefault"
          >
            {{ profile.isDefault ? '取消默认' : '设为默认' }}
          </el-button>
        </template>
        <el-dropdown>
          <el-button>导出</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item @click="exportFile('csv')">导出草稿 CSV</el-dropdown-item>
              <el-dropdown-item @click="exportFile('md')">导出草稿 Markdown</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button v-if="admin" type="primary" @click="openPublish">发布</el-button>
      </div>
    </div>

    <div class="page-card body" v-if="profile">
      <el-tabs v-model="activeTab">
        <el-tab-pane label="条目编辑" name="items">
          <div class="toolbar">
            <span class="muted">共 {{ items.length }} 条；仅启用的条目参与覆盖率考核。</span>
            <span v-if="dirty" class="dirty">有未保存修改</span>
            <div class="spacer" />
            <template v-if="admin">
              <el-button @click="openAdd">新增条目</el-button>
              <el-button type="primary" :loading="saving" :disabled="!dirty" @click="saveItems">
                保存条目
              </el-button>
            </template>
          </div>

          <el-table :data="items" border size="small" max-height="560" row-key="key">
            <el-table-column label="分组" width="120" prop="group" />
            <el-table-column label="条款" width="90" prop="clause" />
            <el-table-column label="条目内容" min-width="300" show-overflow-tooltip prop="content" />
            <el-table-column label="后果类型" width="110" prop="consequence" />
            <el-table-column label="关键词" width="150" show-overflow-tooltip prop="keywords" />
            <el-table-column label="启用" width="70">
              <template #default="{ row }">
                <el-tag size="small" :type="row.enabled ? 'success' : 'info'">
                  {{ row.enabled ? '是' : '否' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column v-if="admin" label="操作" width="190" fixed="right">
              <template #default="{ row, $index }">
                <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
                <el-button link @click="moveWithinGroup($index, -1)">上移</el-button>
                <el-button link @click="moveWithinGroup($index, 1)">下移</el-button>
                <el-button link type="danger" @click="removeItem(row)">删除</el-button>
              </template>
            </el-table-column>
            <template #empty>
              <el-empty description="暂无条目，先导入或新增" />
            </template>
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="版本记录" name="versions">
          <el-table :data="versions" border size="small">
            <el-table-column label="版本" width="80">
              <template #default="{ row }">v{{ row.version }}</template>
            </el-table-column>
            <el-table-column label="状态" width="100">
              <template #default="{ row }">
                <el-tag size="small" :type="versionStatusType(row.status)">
                  {{ versionStatusLabel(row.status) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="条目数" width="80" prop="itemCount" />
            <el-table-column label="变更说明" min-width="200" show-overflow-tooltip prop="changeNote" />
            <el-table-column label="提交时间" width="150">
              <template #default="{ row }">{{ formatTime(row.submittedAt || row.createdAt) }}</template>
            </el-table-column>
            <el-table-column label="发布/审核" width="170">
              <template #default="{ row }">
                <template v-if="row.publishedAt">
                  <div>{{ formatTime(row.publishedAt) }}</div>
                  <div class="muted">发布人 {{ row.publishedBy }}</div>
                </template>
                <template v-else-if="row.reviewedAt">
                  <div>{{ formatTime(row.reviewedAt) }}</div>
                  <div class="muted">审核人 {{ row.reviewedBy }}</div>
                </template>
                <span v-else class="muted">—</span>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="280" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="viewSnapshot(row)">查看</el-button>
                <el-button link @click="exportFile('csv', row.version)">导出</el-button>
                <template v-if="admin">
                  <el-button link @click="restore(row)">恢复</el-button>
                  <template v-if="row.status === 'REVIEWING'">
                    <el-button link type="success" @click="openReview(row, true)">通过</el-button>
                    <el-button link type="danger" @click="openReview(row, false)">驳回</el-button>
                  </template>
                </template>
              </template>
            </el-table-column>
            <template #empty>
              <el-empty description="尚未发布过版本" />
            </template>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </div>

    <el-dialog v-model="metaVisible" title="编辑清单信息" width="480px">
      <el-form :model="metaForm" label-width="80px">
        <el-form-item label="名称" required>
          <el-input v-model="metaForm.name" maxlength="128" show-word-limit />
        </el-form-item>
        <el-form-item label="说明">
          <el-input v-model="metaForm.description" type="textarea" :rows="3" maxlength="512" />
        </el-form-item>
        <el-form-item label="金额区间">
          <div class="range-inputs">
            <el-input v-model="metaForm.minAmountWan" placeholder="下限不限" style="width: 130px" />
            <span class="muted">至</span>
            <el-input v-model="metaForm.maxAmountWan" placeholder="上限不限" style="width: 130px" />
            <span class="muted">万元（不含税）</span>
          </div>
          <div class="muted range-tip">左闭右开；下限含、上限不含，留空表示不限。</div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="metaVisible = false">取消</el-button>
        <el-button type="primary" @click="saveMeta">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="itemVisible" :title="editingIndex >= 0 ? '编辑条目' : '新增条目'" width="600px">
      <el-form :model="itemForm" label-width="90px">
        <el-form-item label="分组" required>
          <el-input v-model="itemForm.group" maxlength="64" placeholder="如：资格条件" />
        </el-form-item>
        <el-form-item label="条款号">
          <el-input v-model="itemForm.clause" maxlength="64" placeholder="如：1.1" />
        </el-form-item>
        <el-form-item label="条目内容" required>
          <el-input v-model="itemForm.content" type="textarea" :rows="4" maxlength="2000" show-word-limit />
        </el-form-item>
        <el-form-item label="后果类型">
          <el-select v-model="itemForm.consequence" filterable allow-create clearable style="width: 100%">
            <el-option v-for="option in consequenceOptions" :key="option" :label="option" :value="option" />
          </el-select>
        </el-form-item>
        <el-form-item label="关键词">
          <el-input v-model="itemForm.keywords" maxlength="512" placeholder="可选，用于辅助匹配" />
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="itemForm.enabled" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="itemVisible = false">取消</el-button>
        <el-button type="primary" @click="applyItem">确定</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="publishVisible" title="发布清单" width="480px">
      <p class="muted">
        企业清单发布后立即生效；集团清单将提交集团负责人审核，审核通过后生效。
      </p>
      <el-form label-width="80px">
        <el-form-item label="变更说明">
          <el-input v-model="publishNote" type="textarea" :rows="3" maxlength="512" show-word-limit />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="publishVisible = false">取消</el-button>
        <el-button type="primary" :loading="publishing" @click="submitPublish">确认发布</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="snapshotVisible" title="版本快照" width="820px">
      <div v-loading="snapshotLoading">
        <template v-if="snapshot">
          <p class="muted">
            v{{ snapshot.version }} ·
            {{ versionStatusLabel(snapshot.status) }} · 共
            {{ (snapshot.items || []).length }} 条
            <span v-if="snapshot.changeNote"> · {{ snapshot.changeNote }}</span>
          </p>
          <el-table :data="snapshot.items || []" border size="small" max-height="480">
            <el-table-column label="分组" width="110" prop="group" />
            <el-table-column label="条款" width="80" prop="clause" />
            <el-table-column label="内容" min-width="320" show-overflow-tooltip prop="content" />
            <el-table-column label="后果类型" width="110" prop="consequence" />
          </el-table>
        </template>
      </div>
    </el-dialog>

    <el-dialog
      v-model="reviewVisible"
      :title="reviewApprove ? '通过审核' : '驳回版本'"
      width="480px"
    >
      <p class="muted" v-if="reviewTarget">
        版本 v{{ reviewTarget.version }} · {{ reviewTarget.itemCount }} 条
      </p>
      <el-form label-width="80px">
        <el-form-item :label="reviewApprove ? '审核意见' : '驳回原因'">
          <el-input v-model="reviewComment" type="textarea" :rows="3" maxlength="512" show-word-limit />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="reviewVisible = false">取消</el-button>
        <el-button
          :type="reviewApprove ? 'success' : 'danger'"
          :loading="reviewing"
          @click="submitReview"
        >
          {{ reviewApprove ? '确认通过' : '确认驳回' }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.head {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}

.head h2 {
  margin: 8px 0 6px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.tags {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.desc {
  margin: 10px 0 0;
  color: #4b5563;
}

.head-actions {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.dirty {
  color: #d03050;
  font-size: 12px;
}

.range-inputs {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.range-tip {
  margin-top: 4px;
  font-size: 12px;
}
</style>
