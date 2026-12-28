<script setup>
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  createAdminOrg,
  deleteAdminOrg,
  isAdmin,
  listAdminOrgs,
  updateAdminOrg,
} from '../api'
import { loadUser, state as session } from '../store'
import { formatTime } from '../format'

const router = useRouter()
const userReady = ref(false)
const admin = computed(() => isAdmin(session.user))

const loading = ref(false)
const orgs = ref([])
const orgTableRef = ref()
const keyword = ref('')
const statusFilter = ref('')

const createVisible = ref(false)
const createSubmitting = ref(false)
const createFormRef = ref()
const createForm = reactive({
  parentId: '',
  code: '',
  name: '',
  sortNo: 0,
})

const editVisible = ref(false)
const editSubmitting = ref(false)
const editFormRef = ref()
const editTarget = ref(null)
const editForm = reactive({
  parentId: '',
  name: '',
  sortNo: 0,
  status: 'ACTIVE',
})

const rootOrg = computed(() => orgs.value.find((org) => !org.parentId) || null)
const activeCount = computed(() => orgs.value.filter((org) => org.status === 'ACTIVE').length)
const isEditingRoot = computed(() => editTarget.value && !editTarget.value.parentId)

function orgOptionLabel(org) {
  const indent = '· '.repeat(Math.max(0, (org.depth || 1) - 1))
  const code = org.code ? `（${org.code}）` : ''
  return `${indent}${org.name}${code}`
}

function descendantIds(orgId) {
  const ids = new Set([orgId])
  let changed = true
  while (changed) {
    changed = false
    for (const org of orgs.value) {
      if (org.parentId && ids.has(org.parentId) && !ids.has(org.orgId)) {
        ids.add(org.orgId)
        changed = true
      }
    }
  }
  return ids
}

const editParentOptions = computed(() => {
  if (!editTarget.value) return []
  const blocked = descendantIds(editTarget.value.orgId)
  return orgs.value.filter((org) => !blocked.has(org.orgId))
})

const tableData = computed(() => {
  const term = keyword.value.trim().toLowerCase()
  const hasFilter = Boolean(term || statusFilter.value)
  if (hasFilter) {
    return orgs.value
      .filter((org) => {
        if (statusFilter.value && org.status !== statusFilter.value) return false
        if (!term) return true
        return `${org.name || ''} ${org.code || ''}`.toLowerCase().includes(term)
      })
      .map((org) => ({ ...org, children: undefined }))
  }
  const nodes = new Map(orgs.value.map((org) => [org.orgId, { ...org, children: [] }]))
  const roots = []
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : null
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return roots
})

const createRules = {
  parentId: [{ required: true, message: '请选择上级组织', trigger: 'change' }],
  code: [
    { required: true, message: '请输入组织编码', trigger: 'blur' },
    { max: 64, message: '组织编码最多 64 字符', trigger: 'blur' },
  ],
  name: [
    { required: true, message: '请输入组织名称', trigger: 'blur' },
    { max: 128, message: '组织名称最多 128 字符', trigger: 'blur' },
  ],
}

const editRules = {
  parentId: [
    {
      validator: (_, value, callback) => {
        if (!isEditingRoot.value && !value) {
          callback(new Error('请选择上级组织'))
          return
        }
        callback()
      },
      trigger: 'change',
    },
  ],
  name: [
    { required: true, message: '请输入组织名称', trigger: 'blur' },
    { max: 128, message: '组织名称最多 128 字符', trigger: 'blur' },
  ],
  status: [{ required: true, message: '请选择状态', trigger: 'change' }],
}

async function load() {
  loading.value = true
  try {
    const data = await listAdminOrgs()
    orgs.value = data.orgs || []
    await nextTick()
    if (!keyword.value.trim() && !statusFilter.value && orgTableRef.value) {
      const rootRow = tableData.value.find((row) => !row.parentId)
      if (rootRow) orgTableRef.value.toggleRowExpansion(rootRow, true)
    }
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    loading.value = false
  }
}

function openCreate() {
  Object.assign(createForm, {
    parentId: rootOrg.value?.orgId || orgs.value[0]?.orgId || '',
    code: '',
    name: '',
    sortNo: 0,
  })
  createVisible.value = true
  createFormRef.value?.clearValidate()
}

async function submitCreate() {
  const valid = await createFormRef.value?.validate().catch(() => false)
  if (!valid) return
  createSubmitting.value = true
  try {
    await createAdminOrg({
      parentId: createForm.parentId || null,
      code: createForm.code.trim(),
      name: createForm.name.trim(),
      sortNo: Number(createForm.sortNo) || 0,
    })
    ElMessage.success(`已创建组织 ${createForm.name.trim()}`)
    createVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    createSubmitting.value = false
  }
}

function openEdit(row) {
  editTarget.value = row
  Object.assign(editForm, {
    parentId: row.parentId || '',
    name: row.name || '',
    sortNo: row.sortNo ?? 0,
    status: row.status || 'ACTIVE',
  })
  editVisible.value = true
  editFormRef.value?.clearValidate()
}

async function submitEdit() {
  const valid = await editFormRef.value?.validate().catch(() => false)
  if (!valid || !editTarget.value) return
  editSubmitting.value = true
  try {
    await updateAdminOrg(editTarget.value.orgId, {
      parentId: isEditingRoot.value ? null : editForm.parentId || null,
      name: editForm.name.trim(),
      sortNo: Number(editForm.sortNo) || 0,
      status: editForm.status,
    })
    ElMessage.success(`已保存组织 ${editForm.name.trim()}`)
    editVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    editSubmitting.value = false
  }
}

async function removeOrg(row) {
  try {
    await ElMessageBox.confirm(
      `确认删除组织「${row.name}」？仅有下级组织或用户归属时需先调整。`,
      '删除组织',
      {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消',
      },
    )
  } catch {
    return
  }
  try {
    await deleteAdminOrg(row.orgId)
    ElMessage.success(`已删除组织 ${row.name}`)
    await load()
  } catch (error) {
    ElMessage.error(error.message)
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
    sub-title="组织管理仅管理员可维护。"
  >
    <template #extra>
      <el-button type="primary" @click="router.push('/checklists')">返回标注清单</el-button>
    </template>
  </el-result>

  <div v-else class="page-card">
    <div class="page-head">
      <h2>组织管理</h2>
      <p class="sub">
        数据可见范围按组织树判定：上级组织可查看本级及全部下级组织的数据；例外授权在用户管理里按人追加。
        当前共 {{ orgs.length }} 个组织，{{ activeCount }} 个启用。
      </p>
    </div>

    <div class="toolbar">
      <el-input
        v-model="keyword"
        clearable
        placeholder="搜索组织名称或编码"
        style="width: 240px"
      />
      <el-select v-model="statusFilter" clearable placeholder="全部状态" style="width: 120px">
        <el-option label="启用" value="ACTIVE" />
        <el-option label="停用" value="DISABLED" />
      </el-select>
      <div class="spacer" />
      <el-button :loading="loading" @click="load">刷新</el-button>
      <el-button type="primary" :disabled="!orgs.length" @click="openCreate">
        新增组织
      </el-button>
    </div>

    <el-table
      ref="orgTableRef"
      v-loading="loading"
      :data="tableData"
      row-key="orgId"
      max-height="600"
      :tree-props="{ children: 'children' }"
    >
      <el-table-column label="组织名称" min-width="220">
        <template #default="{ row }">
          <span class="org-cell">
            <b>{{ row.name }}</b>
            <span v-if="!row.parentId" class="root-badge">根组织</span>
          </span>
        </template>
      </el-table-column>
      <el-table-column label="编码" width="120">
        <template #default="{ row }">
          <span class="mono">{{ row.code }}</span>
        </template>
      </el-table-column>
      <el-table-column label="层级" width="70">
        <template #default="{ row }">{{ row.depth }}</template>
      </el-table-column>
      <el-table-column label="用户数" width="80">
        <template #default="{ row }">{{ row.userCount ?? 0 }}</template>
      </el-table-column>
      <el-table-column label="排序" width="70">
        <template #default="{ row }">{{ row.sortNo ?? 0 }}</template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'ACTIVE' ? 'success' : 'info'">
            {{ row.status === 'ACTIVE' ? '启用' : '停用' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="创建时间" width="150">
        <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="130" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button v-if="row.parentId" link type="danger" @click="removeOrg(row)">
            删除
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无匹配组织" />
      </template>
    </el-table>

    <div class="foot-hint">
      点击行首箭头逐步展开下级组织，或在上方搜索名称/编码查看匹配结果；组织编码创建后不可修改，组织可按上级调整层级，但不能挂到自身或下级组织下面。
    </div>

    <el-dialog v-model="createVisible" title="新增组织" width="560px" destroy-on-close>
      <el-form
        ref="createFormRef"
        :model="createForm"
        :rules="createRules"
        label-position="top"
        @submit.prevent
      >
        <div class="form-grid">
          <el-form-item label="上级组织" prop="parentId" class="span-2">
            <el-select v-model="createForm.parentId" filterable style="width: 100%" placeholder="选择上级组织">
              <el-option
                v-for="org in orgs"
                :key="org.orgId"
                :label="orgOptionLabel(org)"
                :value="org.orgId"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="组织编码" prop="code">
            <el-input v-model="createForm.code" placeholder="如 TSDZ，创建后不可修改" />
          </el-form-item>
          <el-form-item label="组织名称" prop="name">
            <el-input v-model="createForm.name" placeholder="如 盾石信息" />
          </el-form-item>
          <el-form-item label="排序号">
            <el-input-number v-model="createForm.sortNo" :min="0" :max="9999" controls-position="right" />
          </el-form-item>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="createSubmitting" @click="submitCreate">
          创建组织
        </el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="editVisible"
      :title="editTarget ? `编辑组织 · ${editTarget.name}` : '编辑组织'"
      width="560px"
      destroy-on-close
    >
      <el-form
        ref="editFormRef"
        :model="editForm"
        :rules="editRules"
        label-position="top"
        @submit.prevent
      >
        <div class="form-grid">
          <el-form-item label="组织编码">
            <el-input :model-value="editTarget?.code || ''" disabled />
          </el-form-item>
          <el-form-item label="上级组织" prop="parentId">
            <el-input v-if="isEditingRoot" model-value="根组织（无上级）" disabled />
            <el-select v-else v-model="editForm.parentId" filterable style="width: 100%">
              <el-option
                v-for="org in editParentOptions"
                :key="org.orgId"
                :label="orgOptionLabel(org)"
                :value="org.orgId"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="组织名称" prop="name">
            <el-input v-model="editForm.name" />
          </el-form-item>
          <el-form-item label="排序号">
            <el-input-number v-model="editForm.sortNo" :min="0" :max="9999" controls-position="right" />
          </el-form-item>
          <el-form-item label="状态" prop="status">
            <el-select v-model="editForm.status" style="width: 100%">
              <el-option label="启用" value="ACTIVE" />
              <el-option label="停用" value="DISABLED" />
            </el-select>
          </el-form-item>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button type="primary" :loading="editSubmitting" @click="submitEdit">保存组织</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.placeholder {
  min-height: 260px;
}

.org-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  vertical-align: middle;
  line-height: 1.35;
}

.root-badge {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 6px;
  background: #f1f3f5;
  color: #61666b;
  font-size: 11px;
  line-height: 1.5;
}

.foot-hint {
  margin-top: 12px;
  color: var(--ink3);
  font-size: 12px;
}

.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  column-gap: 16px;
}

.form-grid .span-2 {
  grid-column: 1 / -1;
}

@media (max-width: 720px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
}
</style>
