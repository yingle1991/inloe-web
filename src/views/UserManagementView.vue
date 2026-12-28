<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  createAdminUser,
  isAdmin,
  listAdminUsers,
  updateAdminUser,
  updateAdminUserStatus,
} from '../api'
import { loadUser, state as session } from '../store'
import { formatTime } from '../format'

const ROLE_LABELS = {
  ADMIN: '管理员',
  SUBMITTER: '提交人',
  APPROVER: '审批人',
  ANALYST: '分析员',
  SUPPLIER: '供应商',
}

const router = useRouter()
const userReady = ref(false)
const admin = computed(() => isAdmin(session.user))

const loading = ref(false)
const users = ref([])
const orgs = ref([])
const projects = ref([])
const roles = ref([])
const currentUserId = ref('')

const keyword = ref('')
const roleFilter = ref('')
const statusFilter = ref('')

const createVisible = ref(false)
const createSubmitting = ref(false)
const createFormRef = ref()
const createForm = reactive({
  username: '',
  displayName: '',
  password: '',
  role: 'SUBMITTER',
  orgId: '',
  projectId: '',
})

const editVisible = ref(false)
const editSubmitting = ref(false)
const editFormRef = ref()
const editTarget = ref(null)
const editForm = reactive({
  displayName: '',
  role: 'SUBMITTER',
  orgId: '',
  status: 'ACTIVE',
  projectId: '',
  newPassword: '',
  grants: [],
})

const orgById = computed(() => new Map(orgs.value.map((org) => [org.orgId, org])))
const projectById = computed(() => new Map(projects.value.map((project) => [project.projectId, project])))
const roleOptions = computed(() => {
  if (roles.value.length) return roles.value
  return Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }))
})

function roleLabel(role) {
  return roleOptions.value.find((item) => item.value === role)?.label || ROLE_LABELS[role] || role
}

function orgLabel(orgId) {
  const org = orgById.value.get(orgId)
  return org ? org.name : orgId || '未分配'
}

function orgOptionLabel(org) {
  const indent = '· '.repeat(Math.max(0, (org.depth || 1) - 1))
  const code = org.code ? `（${org.code}）` : ''
  return `${indent}${org.name}${code}`
}

function projectLabel(projectId) {
  if (!projectId) return '—'
  const project = projectById.value.get(projectId)
  return project ? project.name || projectId : projectId
}

const filteredUsers = computed(() => {
  const term = keyword.value.trim().toLowerCase()
  return users.value.filter((row) => {
    if (roleFilter.value && row.role !== roleFilter.value) return false
    if (statusFilter.value && row.status !== statusFilter.value) return false
    if (!term) return true
    const haystack = [
      row.username,
      row.displayName,
      row.orgName,
      row.orgId,
      row.projectId,
      projectLabel(row.projectId),
      ...(row.grants || []).map((id) => orgLabel(id)),
    ].filter(Boolean).join(' ').toLowerCase()
    return haystack.includes(term)
  })
})

const activeCount = computed(() => users.value.filter((row) => row.status === 'ACTIVE').length)

function validatePassword(_, value, callback) {
  if (!value) {
    callback()
    return
  }
  if (value.length < 10) {
    callback(new Error('口令至少 10 个字符'))
    return
  }
  if (new TextEncoder().encode(value).length > 72) {
    callback(new Error('口令不超过 72 字节'))
    return
  }
  callback()
}

function validateCreatePassword(_, value, callback) {
  if (!value) {
    callback(new Error('请输入初始口令'))
    return
  }
  validatePassword(_, value, callback)
}

function supplierProjectValidator(form) {
  return (_, value, callback) => {
    if (form.role === 'SUPPLIER' && !value) {
      callback(new Error('供应商角色必须绑定投标项目'))
      return
    }
    callback()
  }
}

const createRules = {
  username: [
    { required: true, message: '请输入用户名', trigger: 'blur' },
    {
      pattern: /^[A-Za-z0-9_.@-]{3,64}$/,
      message: '仅允许字母、数字、下划线、点、@ 和连字符，长度 3-64',
      trigger: 'blur',
    },
  ],
  displayName: [{ required: true, message: '请输入显示名称', trigger: 'blur' }],
  password: [{ validator: validateCreatePassword, trigger: 'blur' }],
  role: [{ required: true, message: '请选择角色', trigger: 'change' }],
  orgId: [{ required: true, message: '请选择所属组织', trigger: 'change' }],
  projectId: [{ validator: supplierProjectValidator(createForm), trigger: 'change' }],
}

const editRules = {
  displayName: [{ required: true, message: '请输入显示名称', trigger: 'blur' }],
  role: [{ required: true, message: '请选择角色', trigger: 'change' }],
  orgId: [{ required: true, message: '请选择所属组织', trigger: 'change' }],
  status: [{ required: true, message: '请选择状态', trigger: 'change' }],
  projectId: [{ validator: supplierProjectValidator(editForm), trigger: 'change' }],
  newPassword: [{ validator: validatePassword, trigger: 'blur' }],
}

async function load() {
  loading.value = true
  try {
    const data = await listAdminUsers()
    users.value = data.users || []
    orgs.value = data.orgs || []
    projects.value = data.projects || []
    roles.value = data.roles || []
    currentUserId.value = data.currentUserId || ''
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    loading.value = false
  }
}

function openCreate() {
  Object.assign(createForm, {
    username: '',
    displayName: '',
    password: '',
    role: 'SUBMITTER',
    orgId: orgs.value[0]?.orgId || '',
    projectId: '',
  })
  createVisible.value = true
  createFormRef.value?.clearValidate()
}

function onCreateRoleChange(role) {
  if (role !== 'SUPPLIER') createForm.projectId = ''
}

async function submitCreate() {
  const valid = await createFormRef.value?.validate().catch(() => false)
  if (!valid) return
  createSubmitting.value = true
  try {
    await createAdminUser({
      username: createForm.username.trim(),
      displayName: createForm.displayName.trim(),
      password: createForm.password,
      role: createForm.role,
      orgId: createForm.orgId,
      projectId: createForm.role === 'SUPPLIER' ? createForm.projectId || null : null,
    })
    ElMessage.success(`已创建用户 ${createForm.username.trim()}`)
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
    displayName: row.displayName || '',
    role: row.role || 'SUBMITTER',
    orgId: row.orgId || '',
    status: row.status || 'ACTIVE',
    projectId: row.projectId || '',
    newPassword: '',
    grants: [...(row.grants || [])],
  })
  editVisible.value = true
  editFormRef.value?.clearValidate()
}

function onEditRoleChange(role) {
  if (role !== 'SUPPLIER') editForm.projectId = ''
}

async function submitEdit() {
  const valid = await editFormRef.value?.validate().catch(() => false)
  if (!valid || !editTarget.value) return
  editSubmitting.value = true
  try {
    await updateAdminUser(editTarget.value.userId, {
      displayName: editForm.displayName.trim(),
      role: editForm.role,
      orgId: editForm.orgId,
      status: editForm.status,
      newPassword: editForm.newPassword || null,
      grants: editForm.grants,
      projectId: editForm.role === 'SUPPLIER' ? editForm.projectId || null : null,
    })
    ElMessage.success(`已保存用户 ${editTarget.value.username}`)
    editVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    editSubmitting.value = false
  }
}

async function toggleStatus(row) {
  const next = row.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'
  const action = next === 'ACTIVE' ? '启用' : '停用'
  try {
    await ElMessageBox.confirm(`确认${action}用户「${row.username}」？`, '修改用户状态', {
      type: 'warning',
      confirmButtonText: action,
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  try {
    await updateAdminUserStatus(row.userId, next)
    ElMessage.success(`已${action}用户 ${row.username}`)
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
    sub-title="用户管理仅管理员可维护。"
  >
    <template #extra>
      <el-button type="primary" @click="router.push('/checklists')">返回标注清单</el-button>
    </template>
  </el-result>

  <div v-else class="page-card">
    <div class="page-head">
      <h2>用户管理</h2>
      <p class="sub">
        账号归属组织决定数据可见范围：默认可见所属组织及全部下级组织，例外授权可再追加其他组织。
        当前共 {{ users.length }} 个账号，{{ activeCount }} 个启用。
      </p>
    </div>

    <div class="toolbar">
      <el-input
        v-model="keyword"
        clearable
        placeholder="搜索用户名、显示名称、组织或项目"
        style="width: 260px"
      />
      <el-select v-model="roleFilter" clearable placeholder="全部角色" style="width: 140px">
        <el-option
          v-for="item in roleOptions"
          :key="item.value"
          :label="item.label"
          :value="item.value"
        />
      </el-select>
      <el-select v-model="statusFilter" clearable placeholder="全部状态" style="width: 120px">
        <el-option label="启用" value="ACTIVE" />
        <el-option label="停用" value="DISABLED" />
      </el-select>
      <div class="spacer" />
      <el-button :loading="loading" @click="load">刷新</el-button>
      <el-button type="primary" @click="openCreate">新增用户</el-button>
    </div>

    <el-table v-loading="loading" :data="filteredUsers">
      <el-table-column label="用户" min-width="170">
        <template #default="{ row }">
          <div class="user-cell">
            <b>{{ row.username }}</b>
            <span class="muted">{{ row.displayName }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="角色" width="100">
        <template #default="{ row }">
          <el-tag size="small" effect="plain" :type="row.role === 'ADMIN' ? 'danger' : 'info'">
            {{ roleLabel(row.role) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="所属组织" min-width="140">
        <template #default="{ row }">{{ row.orgName || orgLabel(row.orgId) }}</template>
      </el-table-column>
      <el-table-column label="绑定项目" min-width="150" show-overflow-tooltip>
        <template #default="{ row }">{{ projectLabel(row.projectId) }}</template>
      </el-table-column>
      <el-table-column label="例外授权" min-width="180">
        <template #default="{ row }">
          <div v-if="row.grants && row.grants.length" class="grant-tags">
            <el-tag
              v-for="orgId in row.grants"
              :key="orgId"
              size="small"
              effect="plain"
              :title="orgById.get(orgId)?.code || orgId"
            >
              {{ orgLabel(orgId) }}
            </el-tag>
          </div>
          <span v-else class="muted">—</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'ACTIVE' ? 'success' : 'info'">
            {{ row.status === 'ACTIVE' ? '启用' : '停用' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="最近登录" width="150">
        <template #default="{ row }">{{ formatTime(row.lastLoginAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="130" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button
            v-if="row.userId !== currentUserId"
            link
            :type="row.status === 'ACTIVE' ? 'danger' : 'primary'"
            @click="toggleStatus(row)"
          >
            {{ row.status === 'ACTIVE' ? '停用' : '启用' }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无匹配用户" />
      </template>
    </el-table>

    <el-dialog v-model="createVisible" title="新增用户" width="620px" destroy-on-close>
      <el-form
        ref="createFormRef"
        :model="createForm"
        :rules="createRules"
        label-position="top"
        @submit.prevent
      >
        <div class="form-grid">
          <el-form-item label="用户名" prop="username">
            <el-input
              v-model="createForm.username"
              placeholder="字母/数字/下划线/点/@/-，3-64 位"
              autocomplete="off"
            />
          </el-form-item>
          <el-form-item label="显示名称" prop="displayName">
            <el-input v-model="createForm.displayName" placeholder="例如：张三" />
          </el-form-item>
          <el-form-item label="初始口令" prop="password">
            <el-input
              v-model="createForm.password"
              type="password"
              show-password
              autocomplete="new-password"
              placeholder="至少 10 位，一次性加密入库"
            />
          </el-form-item>
          <el-form-item label="角色" prop="role">
            <el-select v-model="createForm.role" style="width: 100%" @change="onCreateRoleChange">
              <el-option
                v-for="item in roleOptions"
                :key="item.value"
                :label="`${item.label}（${item.value}）`"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="所属组织" prop="orgId">
            <el-select v-model="createForm.orgId" filterable style="width: 100%" placeholder="选择所属组织">
              <el-option
                v-for="org in orgs"
                :key="org.orgId"
                :label="orgOptionLabel(org)"
                :value="org.orgId"
              />
            </el-select>
          </el-form-item>
          <el-form-item
            v-if="createForm.role === 'SUPPLIER'"
            label="绑定投标项目"
            prop="projectId"
          >
            <el-select
              v-model="createForm.projectId"
              filterable
              style="width: 100%"
              placeholder="供应商角色必选"
            >
              <el-option
                v-for="project in projects"
                :key="project.projectId"
                :label="`${project.name || project.projectId}（${project.projectId}）`"
                :value="project.projectId"
              />
            </el-select>
          </el-form-item>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="createSubmitting" @click="submitCreate">
          创建用户
        </el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="editVisible"
      :title="editTarget ? `编辑用户 · ${editTarget.username}` : '编辑用户'"
      width="620px"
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
          <el-form-item label="用户名">
            <el-input :model-value="editTarget?.username || ''" disabled />
          </el-form-item>
          <el-form-item label="显示名称" prop="displayName">
            <el-input v-model="editForm.displayName" />
          </el-form-item>
          <el-form-item label="角色" prop="role">
            <el-select v-model="editForm.role" style="width: 100%" @change="onEditRoleChange">
              <el-option
                v-for="item in roleOptions"
                :key="item.value"
                :label="`${item.label}（${item.value}）`"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="所属组织" prop="orgId">
            <el-select v-model="editForm.orgId" filterable style="width: 100%">
              <el-option
                v-for="org in orgs"
                :key="org.orgId"
                :label="orgOptionLabel(org)"
                :value="org.orgId"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="状态" prop="status">
            <el-select v-model="editForm.status" style="width: 100%">
              <el-option label="启用" value="ACTIVE" />
              <el-option label="停用" value="DISABLED" />
            </el-select>
          </el-form-item>
          <el-form-item
            v-if="editForm.role === 'SUPPLIER'"
            label="绑定投标项目"
            prop="projectId"
          >
            <el-select v-model="editForm.projectId" filterable style="width: 100%">
              <el-option
                v-for="project in projects"
                :key="project.projectId"
                :label="`${project.name || project.projectId}（${project.projectId}）`"
                :value="project.projectId"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="重置口令（可选）" prop="newPassword">
            <el-input
              v-model="editForm.newPassword"
              type="password"
              show-password
              autocomplete="new-password"
              placeholder="留空保持不变，至少 10 位"
            />
          </el-form-item>
          <el-form-item label="例外授权（可选）" class="span-2">
            <el-select
              v-model="editForm.grants"
              multiple
              filterable
              clearable
              style="width: 100%"
              placeholder="默认可见所属组织及下级；这里追加其他可见组织"
            >
              <el-option
                v-for="org in orgs"
                :key="org.orgId"
                :label="orgOptionLabel(org)"
                :value="org.orgId"
              />
            </el-select>
            <div class="field-hint">追加后立即生效；移除标签即撤销该例外授权。</div>
          </el-form-item>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button type="primary" :loading="editSubmitting" @click="submitEdit">保存用户</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.placeholder {
  min-height: 260px;
}

.user-cell {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}

.grant-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  column-gap: 16px;
}

.form-grid .span-2 {
  grid-column: 1 / -1;
}

.field-hint {
  margin-top: 4px;
  color: var(--ink3);
  font-size: 12px;
  line-height: 1.4;
}

@media (max-width: 720px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
}
</style>
