<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  clearDefaultProfile,
  createProfile,
  exportProfileFile,
  importProfile,
  isAdmin,
  listProfiles,
  setDefaultProfile,
} from '../api'
import { state } from '../store'
import { formatAmountRange, formatTime, scopeLabel, scopeTagType } from '../format'

const router = useRouter()

const loading = ref(false)
const rows = ref([])
const total = ref(0)
const query = reactive({ scope: '', status: '', keyword: '', page: 1, size: 10 })

const admin = computed(() => isAdmin(state.user))
const createVisible = ref(false)
const importVisible = ref(false)
const submitting = ref(false)
const copyOptions = ref([])

const createForm = reactive({
  name: '',
  scopeLevel: 'ENTERPRISE',
  description: '',
  copyFromId: '',
  minAmountWan: '',
  maxAmountWan: '',
})

const importForm = reactive({
  name: '',
  scopeLevel: 'ENTERPRISE',
  format: 'md',
  content: '',
  minAmountWan: '',
  maxAmountWan: '',
})

function parseWan(value, label) {
  const text = String(value ?? '').trim()
  if (!text) return null
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`${label}须为非负数字`)
  return Number((Number(text) * 10000).toFixed(2))
}

function amountPayload(form) {
  const minAmount = parseWan(form.minAmountWan, '金额下限')
  const maxAmount = parseWan(form.maxAmountWan, '金额上限')
  if (minAmount !== null && maxAmount !== null && maxAmount <= minAmount) {
    throw new Error('金额上限必须大于下限')
  }
  return { minAmount, maxAmount }
}

async function load() {
  loading.value = true
  try {
    const data = await listProfiles(query)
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
  Object.assign(query, { scope: '', status: '', keyword: '', page: 1 })
  load()
}

async function openCreate() {
  Object.assign(createForm, {
    name: '',
    scopeLevel: 'ENTERPRISE',
    description: '',
    copyFromId: '',
    minAmountWan: '',
    maxAmountWan: '',
  })
  createVisible.value = true
  try {
    const data = await listProfiles({ page: 1, size: 100 })
    copyOptions.value = data.items || []
  } catch {
    copyOptions.value = []
  }
}

async function submitCreate() {
  if (!createForm.name.trim()) {
    ElMessage.warning('请填写清单名称')
    return
  }
  let range
  try {
    range = amountPayload(createForm)
  } catch (error) {
    ElMessage.warning(error.message)
    return
  }
  submitting.value = true
  try {
    const created = await createProfile({
      name: createForm.name.trim(),
      scopeLevel: createForm.scopeLevel,
      description: createForm.description || null,
      copyFromId: createForm.copyFromId || null,
      ...range,
    })
    ElMessage.success('已创建清单')
    createVisible.value = false
    router.push(`/checklists/${created.profileId}`)
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    submitting.value = false
  }
}

function openImport() {
  Object.assign(importForm, {
    name: '',
    scopeLevel: 'ENTERPRISE',
    format: 'md',
    content: '',
    minAmountWan: '',
    maxAmountWan: '',
  })
  importVisible.value = true
}

function readFile(event) {
  const file = event.target.files && event.target.files[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    importForm.content = String(reader.result || '')
    if (!importForm.name) importForm.name = file.name.replace(/\.[^.]+$/, '')
    if (/\.csv$/i.test(file.name)) importForm.format = 'csv'
  }
  reader.readAsText(file, 'utf-8')
  event.target.value = ''
}

async function submitImport() {
  if (!importForm.name.trim() || !importForm.content.trim()) {
    ElMessage.warning('请填写名称并选择文件或粘贴内容')
    return
  }
  let range
  try {
    range = amountPayload(importForm)
  } catch (error) {
    ElMessage.warning(error.message)
    return
  }
  submitting.value = true
  try {
    const created = await importProfile({
      name: importForm.name.trim(),
      scopeLevel: importForm.scopeLevel,
      format: importForm.format,
      content: importForm.content,
      ...range,
    })
    ElMessage.success(`已导入清单（${(created.items || []).length} 条）`)
    importVisible.value = false
    router.push(`/checklists/${created.profileId}`)
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    submitting.value = false
  }
}

async function makeDefault(row) {
  try {
    await ElMessageBox.confirm(`将「${row.name}」设为租户默认清单？`, '设为默认', { type: 'warning' })
  } catch {
    return
  }
  try {
    await setDefaultProfile(row.profileId)
    ElMessage.success('已设为默认清单')
    load()
  } catch (error) {
    ElMessage.error(error.message)
  }
}

async function unsetDefault(row) {
  try {
    await clearDefaultProfile(row.profileId)
    ElMessage.success('已取消默认')
    load()
  } catch (error) {
    ElMessage.error(error.message)
  }
}

async function exportFile(row, format) {
  try {
    await exportProfileFile(row.profileId, { format })
  } catch (error) {
    ElMessage.error(error.message)
  }
}

function openDetail(row) {
  router.push(`/checklists/${row.profileId}`)
}

onMounted(load)
</script>

<template>
  <div class="page-card">
    <div class="page-head">
      <h2>标注清单</h2>
      <p class="sub">企业 / 集团标注清单的版本、默认清单与条目维护。</p>
    </div>
    <div class="toolbar">
      <el-select v-model="query.scope" placeholder="清单层级" clearable style="width: 140px">
        <el-option label="集团清单" value="GROUP" />
        <el-option label="企业清单" value="ENTERPRISE" />
      </el-select>
      <el-select v-model="query.status" placeholder="状态" clearable style="width: 120px">
        <el-option label="启用" value="ACTIVE" />
        <el-option label="停用" value="INACTIVE" />
      </el-select>
      <el-input
        v-model="query.keyword"
        placeholder="按名称搜索"
        clearable
        style="width: 220px"
        @keyup.enter="search"
      />
      <el-button type="primary" @click="search">查询</el-button>
      <el-button @click="reset">重置</el-button>
      <div class="spacer" />
      <template v-if="admin">
        <el-button type="primary" plain @click="openCreate">新建清单</el-button>
        <el-button plain @click="openImport">导入</el-button>
      </template>
    </div>

    <el-table v-loading="loading" :data="rows">
      <el-table-column label="名称" min-width="220">
        <template #default="{ row }">
          <el-link type="primary" @click="openDetail(row)">{{ row.name }}</el-link>
          <el-tag v-if="row.isDefault" size="small" type="success" class="ml">默认</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="层级" width="110">
        <template #default="{ row }">
          <el-tag size="small" :type="scopeTagType(row.scopeLevel)">{{ scopeLabel(row.scopeLevel) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'ACTIVE' ? 'success' : 'info'">
            {{ row.status === 'ACTIVE' ? '启用' : '停用' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="金额区间（不含税）" width="160">
        <template #default="{ row }">
          {{ formatAmountRange(row.minAmount, row.maxAmount) }}
        </template>
      </el-table-column>
      <el-table-column label="草稿条目" width="90" prop="draftCount" />
      <el-table-column label="当前版本" width="200">
        <template #default="{ row }">
          <span class="mono version-id" :title="row.currentVersionId || ''">
            {{ row.currentVersionId || '未发布' }}
          </span>
        </template>
      </el-table-column>
      <el-table-column label="更新时间" width="170">
        <template #default="{ row }">{{ formatTime(row.updatedAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="260" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openDetail(row)">进入</el-button>
          <el-button link @click="exportFile(row, 'csv')">导出 CSV</el-button>
          <el-button link @click="exportFile(row, 'md')">导出 MD</el-button>
          <template v-if="admin">
            <el-button
              v-if="!row.isDefault"
              link
              type="success"
              :disabled="row.status !== 'ACTIVE' || !row.currentVersionId"
              @click="makeDefault(row)"
            >
              设为默认
            </el-button>
            <el-button v-else link type="warning" @click="unsetDefault(row)">取消默认</el-button>
          </template>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无标注清单" />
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
        @size-change="search"
      />
    </div>

    <el-dialog v-model="createVisible" title="新建标注清单" width="480px">
      <el-form :model="createForm" label-width="90px">
        <el-form-item label="名称" required>
          <el-input v-model="createForm.name" maxlength="128" show-word-limit />
        </el-form-item>
        <el-form-item label="层级" required>
          <el-radio-group v-model="createForm.scopeLevel">
            <el-radio value="ENTERPRISE">企业清单</el-radio>
            <el-radio value="GROUP">集团清单</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="说明">
          <el-input v-model="createForm.description" type="textarea" :rows="2" maxlength="512" />
        </el-form-item>
        <el-form-item label="金额区间">
          <div class="range-inputs">
            <el-input v-model="createForm.minAmountWan" placeholder="下限不限" style="width: 140px" />
            <span class="muted">至</span>
            <el-input v-model="createForm.maxAmountWan" placeholder="上限不限" style="width: 140px" />
            <span class="muted">万元（不含税）</span>
          </div>
        </el-form-item>
        <el-form-item label="复制自">
          <el-select v-model="createForm.copyFromId" clearable placeholder="不复制" style="width: 100%">
            <el-option
              v-for="item in copyOptions"
              :key="item.profileId"
              :label="`${item.name}（${scopeLabel(item.scopeLevel)}）`"
              :value="item.profileId"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitCreate">创建</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="importVisible" title="导入标注清单" width="620px">
      <el-form :model="importForm" label-width="90px">
        <el-form-item label="名称" required>
          <el-input v-model="importForm.name" maxlength="128" show-word-limit />
        </el-form-item>
        <el-form-item label="层级" required>
          <el-radio-group v-model="importForm.scopeLevel">
            <el-radio value="ENTERPRISE">企业清单</el-radio>
            <el-radio value="GROUP">集团清单</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="金额区间">
          <div class="range-inputs">
            <el-input v-model="importForm.minAmountWan" placeholder="下限不限" style="width: 130px" />
            <span class="muted">至</span>
            <el-input v-model="importForm.maxAmountWan" placeholder="上限不限" style="width: 130px" />
            <span class="muted">万元（不含税）</span>
          </div>
        </el-form-item>
        <el-form-item label="格式">
          <el-radio-group v-model="importForm.format">
            <el-radio value="md">Markdown 表格</el-radio>
            <el-radio value="csv">CSV</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="文件">
          <input type="file" accept=".md,.csv,.txt" @change="readFile" />
        </el-form-item>
        <el-form-item label="内容">
          <el-input
            v-model="importForm.content"
            type="textarea"
            :rows="10"
            placeholder="选择文件自动填充，或直接粘贴内容"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="importVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitImport">导入</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.ml {
  margin-left: 8px;
}

.range-inputs {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.muted {
  color: #6b7280;
  font-size: 12px;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}
</style>
