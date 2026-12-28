<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  deleteModelProvider,
  getDataCredential,
  isAdmin,
  listModelProviders,
  saveDataCredential,
  saveModelProvider,
  setDefaultModelProvider,
  testModelProvider,
  toggleFallbackModelProvider,
} from '../api'
import { loadUser, state as session } from '../store'
import { formatTime } from '../format'

const router = useRouter()
const userReady = ref(false)
const admin = computed(() => isAdmin(session.user))

const loading = ref(false)
const providers = ref([])

const derivedMappings = computed(() =>
  providers.value
    .filter((row) => row.enabled)
    .map((row) => {
      if (row.apiProtocol === 'deepseek-official') {
        return {
          providerId: row.providerId,
          displayName: row.displayName || row.providerId,
          namespace: 'llm-deepseek',
          target: 'apiKeyEnv = DEEPSEEK_API_KEY',
          keyRef: 'DEEPSEEK_API_KEY',
          hasApiKey: Boolean(row.hasApiKey),
        }
      }
      const keyRef = `INLOE_PROVIDER_KEY_${String(row.providerId)
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '_')}`
      return {
        providerId: row.providerId,
        displayName: row.displayName || row.providerId,
        namespace: 'llm-pi-ai',
        target: `providers.${row.providerId}`,
        keyRef,
        hasApiKey: Boolean(row.hasApiKey),
      }
    }),
)

const credLoading = ref(false)
const credSaving = ref(false)
const credFormRef = ref()
const credMeta = reactive({
  exists: false,
  hasToken: false,
  tokenSuffix: '',
  updatedBy: '',
  updatedAt: '',
  defaultCompanyName: '',
  secretConfigured: true,
})
const credForm = reactive({
  companyName: '',
  companyCode: '',
  baseUrl: '',
  token: '',
  enabled: true,
  clearToken: false,
})
const credRules = {
  companyName: [
    { required: true, message: '请输入企业名称', trigger: 'blur' },
    { max: 128, message: '企业名称最多 128 字符', trigger: 'blur' },
  ],
  companyCode: [{ max: 64, message: '企业编码最多 64 字符', trigger: 'blur' }],
  baseUrl: [{ max: 255, message: '数仓地址最多 255 字符', trigger: 'blur' }],
  token: [
    {
      validator: (_, value, callback) => {
        const text = (value || '').trim()
        if (credForm.clearToken) {
          callback()
          return
        }
        if (!credMeta.hasToken && !text) {
          callback(new Error('首次配置必须填写企业只读令牌'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
}
const tokenPlaceholder = computed(() => {
  if (credMeta.hasToken) {
    const suffix = credMeta.tokenSuffix ? ` ${credMeta.tokenSuffix}` : ''
    return `已保存${suffix}，留空保持不变`
  }
  return '请输入企业只读令牌（令牌只进不出，保存后仅展示尾号）'
})

const dialogVisible = ref(false)
const dialogSubmitting = ref(false)
const formRef = ref()
const editing = ref(null)
const form = reactive({
  providerId: '',
  displayName: '',
  apiProtocol: 'openai-completions',
  baseUrl: '',
  defaultModel: '',
  modelsText: '',
  apiKey: '',
  clearApiKey: false,
  enabled: true,
})

const PROTOCOL_OPTIONS = [
  { value: 'openai-completions', label: 'OpenAI 兼容端点' },
  { value: 'deepseek-official', label: 'DeepSeek 官方直连' },
]

const isEditing = computed(() => Boolean(editing.value))
const isDeepSeekOfficial = computed(() => form.apiProtocol === 'deepseek-official')
const keyPlaceholder = computed(() => {
  if (editing.value?.hasApiKey) {
    const suffix = editing.value.keySuffix ? ` ${editing.value.keySuffix}` : ''
    return `已保存${suffix}，留空保持不变`
  }
  return '请输入 API Key（加密保存，保存后仅显示尾号）'
})

const testVisible = ref(false)
const testing = ref(false)
const testResult = ref(null)
const testError = ref('')
const testForm = reactive({
  providerId: '',
  baseUrl: '',
  model: '',
  apiKey: '',
})

const formRules = {
  providerId: [
    { required: true, message: '请输入服务商标识', trigger: 'blur' },
    {
      pattern: /^[a-z0-9][a-z0-9_-]{1,31}$/,
      message: '服务商标识只能是小写字母、数字、- 或 _，2-32 位',
      trigger: 'blur',
    },
  ],
  displayName: [
    { required: true, message: '请输入显示名称', trigger: 'blur' },
    { max: 64, message: '显示名称最多 64 字符', trigger: 'blur' },
  ],
  apiProtocol: [{ required: true, message: '请选择接入协议', trigger: 'change' }],
  baseUrl: [
    {
      validator: (_, value, callback) => {
        const text = (value || '').trim()
        if (form.apiProtocol === 'openai-completions' && !text) {
          callback(new Error('OpenAI 兼容端点必须填写 Base URL'))
          return
        }
        if (text.length > 255) {
          callback(new Error('Base URL 最多 255 字符'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
  defaultModel: [
    { required: true, message: '请输入默认模型', trigger: 'blur' },
    { max: 64, message: '默认模型最多 64 字符', trigger: 'blur' },
  ],
}

function protocolLabel(value) {
  return PROTOCOL_OPTIONS.find((item) => item.value === value)?.label || value || '—'
}

function parseModels(text, defaultModel) {
  const parts = String(text || '')
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
  const seen = new Set()
  const result = []
  for (const part of parts) {
    if (!seen.has(part)) {
      seen.add(part)
      result.push(part)
    }
  }
  if (!result.length && defaultModel) result.push(defaultModel)
  return result
}

async function load() {
  loading.value = true
  try {
    const data = await listModelProviders()
    providers.value = data.items || []
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    loading.value = false
  }
}

async function loadCredential() {
  credLoading.value = true
  try {
    const data = await getDataCredential()
    const view = data.credential || null
    credMeta.exists = Boolean(view)
    credMeta.hasToken = Boolean(view?.hasToken)
    credMeta.tokenSuffix = view?.tokenSuffix || ''
    credMeta.updatedBy = view?.updatedBy || ''
    credMeta.updatedAt = view?.updatedAt || ''
    credMeta.defaultCompanyName = data.defaultCompanyName || ''
    credMeta.secretConfigured = data.secretConfigured !== false
    Object.assign(credForm, {
      companyName: view?.companyName || data.defaultCompanyName || '',
      companyCode: view?.companyCode || '',
      baseUrl: view?.baseUrl || '',
      token: '',
      enabled: view ? view.enabled !== false : true,
      clearToken: false,
    })
    credFormRef.value?.clearValidate()
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    credLoading.value = false
  }
}

async function saveCredential() {
  const valid = await credFormRef.value?.validate().catch(() => false)
  if (!valid) return
  credSaving.value = true
  try {
    const token = credForm.token.trim()
    await saveDataCredential({
      companyName: credForm.companyName.trim(),
      companyCode: credForm.companyCode.trim(),
      baseUrl: credForm.baseUrl.trim(),
      token: credForm.clearToken ? null : token || null,
      clearToken: Boolean(credForm.clearToken),
      enabled: credForm.enabled,
    })
    ElMessage.success('企业数据范围已保存')
    await loadCredential()
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    credSaving.value = false
  }
}

function handleCredClearTokenChange() {
  if (credForm.clearToken) credForm.token = ''
  credFormRef.value?.clearValidate('token')
}

function openCreate() {
  editing.value = null
  Object.assign(form, {
    providerId: '',
    displayName: '',
    apiProtocol: 'openai-completions',
    baseUrl: '',
    defaultModel: '',
    modelsText: '',
    apiKey: '',
    clearApiKey: false,
    enabled: true,
  })
  dialogVisible.value = true
  formRef.value?.clearValidate()
}

function openEdit(row) {
  editing.value = row
  Object.assign(form, {
    providerId: row.providerId,
    displayName: row.displayName || '',
    apiProtocol: row.apiProtocol || 'openai-completions',
    baseUrl: row.baseUrl || '',
    defaultModel: row.defaultModel || '',
    modelsText: Array.isArray(row.models) ? row.models.join(', ') : '',
    apiKey: '',
    clearApiKey: false,
    enabled: row.enabled !== false,
  })
  dialogVisible.value = true
  formRef.value?.clearValidate()
}

function handleProtocolChange() {
  if (!isEditing.value && form.apiProtocol === 'deepseek-official') {
    form.providerId = 'deepseek-official'
    formRef.value?.clearValidate('providerId')
  }
}

async function submitSave() {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  const providerId = form.providerId.trim()
  const defaultModel = form.defaultModel.trim()
  const payload = {
    providerId,
    displayName: form.displayName.trim(),
    apiProtocol: form.apiProtocol,
    baseUrl: form.baseUrl.trim(),
    defaultModel,
    models: parseModels(form.modelsText, defaultModel),
    enabled: form.enabled,
    clearApiKey: Boolean(form.clearApiKey),
  }
  const apiKey = form.apiKey.trim()
  if (apiKey) payload.apiKey = apiKey
  dialogSubmitting.value = true
  try {
    await saveModelProvider(providerId, payload)
    ElMessage.success(isEditing.value ? `已保存服务商 ${providerId}` : `已新增服务商 ${providerId}`)
    dialogVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(error.message)
  } finally {
    dialogSubmitting.value = false
  }
}

async function setDefault(row) {
  try {
    await setDefaultModelProvider(row.providerId)
    ElMessage.success(`已将 ${row.displayName} 设为默认服务商`)
    await load()
  } catch (error) {
    ElMessage.error(error.message)
  }
}

async function toggleFallback(row) {
  try {
    await toggleFallbackModelProvider(row.providerId)
    ElMessage.success(row.isFallback ? `已取消 ${row.displayName} 的备用状态` : `已将 ${row.displayName} 设为备用服务商`)
    await load()
  } catch (error) {
    ElMessage.error(error.message)
  }
}

async function removeProvider(row) {
  try {
    await ElMessageBox.confirm(
      `确认删除模型服务商「${row.displayName || row.providerId}」？删除后使用该服务商的任务将回退到默认配置。`,
      '删除服务商',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await deleteModelProvider(row.providerId)
    ElMessage.success(`已删除服务商 ${row.providerId}`)
    await load()
  } catch (error) {
    ElMessage.error(error.message)
  }
}

function openTest(row) {
  testError.value = ''
  testResult.value = null
  Object.assign(testForm, {
    providerId: row.providerId,
    baseUrl: row.baseUrl || '',
    model: row.defaultModel || '',
    apiKey: '',
  })
  testVisible.value = true
}

function handleMore(row, command) {
  if (command === 'default') setDefault(row)
  else if (command === 'fallback') toggleFallback(row)
  else if (command === 'delete') removeProvider(row)
}

async function runTest() {
  testing.value = true
  testError.value = ''
  testResult.value = null
  try {
    const payload = {
      providerId: testForm.providerId,
      baseUrl: testForm.baseUrl.trim() || undefined,
      model: testForm.model.trim() || undefined,
    }
    const apiKey = testForm.apiKey.trim()
    if (apiKey) payload.apiKey = apiKey
    testResult.value = await testModelProvider(payload)
  } catch (error) {
    testError.value = error.message
  } finally {
    testing.value = false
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
  if (admin.value) await Promise.all([load(), loadCredential()])
})
</script>

<template>
  <div v-if="!userReady" v-loading="true" class="page-card placeholder" />
  <el-result
    v-else-if="!admin"
    icon="warning"
    title="无权访问"
    sub-title="模型配置仅管理员可维护。"
  >
    <template #extra>
      <el-button type="primary" @click="router.push('/checklists')">返回标注清单</el-button>
    </template>
  </el-result>

  <div v-else class="models-page">
    <div class="page-card">
      <div class="page-head">
        <h2>模型配置</h2>
        <p class="sub">
          平台与 Inloe 插件共用的唯一模型配置入口：接入 OpenAI 兼容端点（硅基流动、火山方舟、公司网关、本地 vLLM 等）或 DeepSeek 官方直连；默认服务商对未单独指定模型的新任务生效，提交任务时也可覆盖，并可另设一个备用服务商自动切换续跑。
          启用中的服务商会自动派生为插件受管 model 段下发，无需在插件后台重复配置。当前共 {{ providers.length }} 个服务商。
        </p>
      </div>

    <div class="toolbar">
      <div class="spacer" />
      <el-button :loading="loading" @click="load">刷新</el-button>
      <el-button type="primary" @click="openCreate">新增服务商</el-button>
    </div>

    <el-table v-loading="loading" :data="providers" row-key="providerId">
      <el-table-column label="服务商" min-width="180">
        <template #default="{ row }">
          <div class="provider-cell">
            <b>{{ row.displayName }}</b>
            <div class="provider-tags">
              <span class="mono">{{ row.providerId }}</span>
              <el-tag v-if="row.isDefault" size="small" type="success">默认</el-tag>
              <el-tag v-if="row.isFallback" size="small" type="warning">备用</el-tag>
            </div>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="协议 / 端点" min-width="190">
        <template #default="{ row }">
          <div>{{ protocolLabel(row.apiProtocol) }}</div>
          <div class="sub-line mono">{{ row.baseUrl || '官方内置端点' }}</div>
        </template>
      </el-table-column>
      <el-table-column label="模型" min-width="170">
        <template #default="{ row }">
          <div class="mono">{{ row.defaultModel }}</div>
          <div class="sub-line">
            可用 {{ Array.isArray(row.models) ? row.models.length : 0 }} 个
            <template v-if="row.models && row.models.length">
              ：{{ row.models.join('、') }}
            </template>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="API Key" width="96">
        <template #default="{ row }">
          <span v-if="row.hasApiKey && row.keySuffix" class="mono">{{ row.keySuffix }}</span>
          <el-tag v-else-if="row.hasApiKey" size="small" type="warning">无法解密</el-tag>
          <span v-else class="sub-line">未配置</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="76">
        <template #default="{ row }">
          <el-tag size="small" :type="row.enabled ? 'success' : 'info'">
            {{ row.enabled ? '启用' : '停用' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="更新时间" width="130">
        <template #default="{ row }">
          <div>{{ formatTime(row.updatedAt) }}</div>
          <div v-if="row.updatedBy" class="sub-line">{{ row.updatedBy }}</div>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="190" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button link type="primary" @click="openTest(row)">测试</el-button>
          <el-dropdown trigger="click" @command="(cmd) => handleMore(row, cmd)">
            <el-button link type="primary">更多</el-button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item
                  command="default"
                  :disabled="row.isDefault || !row.enabled"
                >
                  设为默认
                </el-dropdown-item>
                <el-dropdown-item
                  command="fallback"
                  :disabled="!row.enabled && !row.isFallback"
                >
                  {{ row.isFallback ? '取消备用' : '设为备用' }}
                </el-dropdown-item>
                <el-dropdown-item command="delete" divided class="danger-item">
                  删除服务商
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无模型服务商，点击右上角新增" />
      </template>
    </el-table>

      <div class="foot-hint">
        API Key 加密入库，保存后仅展示尾号；官方直连的服务商标识固定为 deepseek-official。停用服务商时会同时取消其默认与备用标记。
      </div>
    </div>

    <div class="page-card">
      <div class="page-head">
        <h2>Inloe 插件模型下发（自动生成）</h2>
        <p class="sub">
          受管 model 段由本页启用中的服务商自动派生，经 zc-mcp-gateway 下发给 Inloe 插件；插件后台「受管设置」不再展示或接受 model 段，避免出现两份模型配置。
        </p>
      </div>
      <el-table :data="derivedMappings" row-key="providerId">
        <el-table-column label="服务商" min-width="180">
          <template #default="{ row }">
            <b>{{ row.displayName }}</b>
            <div class="sub-line mono">{{ row.providerId }}</div>
          </template>
        </el-table-column>
        <el-table-column label="DSH 设置命名空间" width="160">
          <template #default="{ row }">
            <span class="mono">{{ row.namespace }}</span>
          </template>
        </el-table-column>
        <el-table-column label="下发位置" min-width="190">
          <template #default="{ row }">
            <span class="mono">{{ row.target }}</span>
          </template>
        </el-table-column>
        <el-table-column label="凭据引用" min-width="230">
          <template #default="{ row }">
            <span class="mono">{{ row.keyRef }}</span>
          </template>
        </el-table-column>
        <el-table-column label="API Key" width="96">
          <template #default="{ row }">
            <el-tag v-if="row.hasApiKey" size="small" type="success">已下发</el-tag>
            <el-tag v-else size="small" type="warning">未配置</el-tag>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty description="暂无启用中的服务商，启用后自动派生下发" />
        </template>
      </el-table>
      <div class="foot-hint">
        DeepSeek 官方直连派生为 llm-deepseek（apiKeyEnv 指向 DEEPSEEK_API_KEY）；其他 OpenAI 兼容端点聚合到 llm-pi-ai 的 providers 中，凭据引用名为 INLOE_PROVIDER_KEY_&lt;服务商标识大写&gt;。密钥仅经服务端内部接口转发给网关，不在客户端明文留存。
      </div>
    </div>

    <div v-loading="credLoading" class="page-card">
      <div class="page-head">
        <h2>企业数据范围</h2>
        <p class="sub">
          为当前租户配置数仓只读令牌，限定 AI 查询可访问的企业数据范围。未配置或停用时回退到全局数仓令牌；令牌只进不出，保存后仅展示尾号。
        </p>
      </div>
      <el-alert
        v-if="!credMeta.secretConfigured"
        type="warning"
        :closable="false"
        show-icon
        title="未配置 INLOE_SECRET_KEY，无法加密保存企业令牌，请联系运维注入后再保存。"
        class="cred-alert"
      />
      <el-form ref="credFormRef" :model="credForm" :rules="credRules" label-position="top" @submit.prevent>
        <div class="form-grid">
          <el-form-item label="企业名称" prop="companyName">
            <el-input
              v-model="credForm.companyName"
              :placeholder="credMeta.defaultCompanyName || '请输入企业名称'"
            />
          </el-form-item>
          <el-form-item label="企业编码" prop="companyCode">
            <el-input v-model="credForm.companyCode" placeholder="可选，如 BBMG" />
          </el-form-item>
          <el-form-item label="数仓地址（可选，仅支持 http/https）" prop="baseUrl">
            <el-input v-model="credForm.baseUrl" placeholder="留空使用平台默认数仓地址" />
          </el-form-item>
          <el-form-item label="状态">
            <el-switch v-model="credForm.enabled" active-text="启用企业数据范围" />
          </el-form-item>
          <el-form-item label="企业只读令牌" prop="token" class="span-2">
            <el-input
              v-model="credForm.token"
              type="password"
              autocomplete="new-password"
              :disabled="credForm.clearToken"
              :placeholder="tokenPlaceholder"
              show-password
            />
          </el-form-item>
          <el-form-item v-if="credMeta.hasToken" label="令牌操作">
            <el-checkbox v-model="credForm.clearToken" @change="handleCredClearTokenChange">
              清除已保存的令牌
            </el-checkbox>
          </el-form-item>
        </div>
      </el-form>
      <div class="cred-footer">
        <span class="sub-line">
          <template v-if="credMeta.exists">
            最近更新：{{ formatTime(credMeta.updatedAt) }}<template v-if="credMeta.updatedBy"> · {{ credMeta.updatedBy }}</template>
          </template>
          <template v-else>尚未配置企业数据范围</template>
        </span>
        <div class="cred-actions">
          <el-button :loading="credLoading" @click="loadCredential">刷新</el-button>
          <el-button type="primary" :loading="credSaving" @click="saveCredential">保存企业数据范围</el-button>
        </div>
      </div>
    </div>

    <el-dialog
      v-model="dialogVisible"
      :title="isEditing ? `编辑服务商 · ${form.displayName || form.providerId}` : '新增服务商'"
      width="620px"
      destroy-on-close
    >
      <el-form ref="formRef" :model="form" :rules="formRules" label-position="top" @submit.prevent>
        <div class="form-grid">
          <el-form-item label="服务商标识" prop="providerId">
            <el-input
              v-model="form.providerId"
              :disabled="isEditing || isDeepSeekOfficial"
              placeholder="如 siliconflow"
            />
          </el-form-item>
          <el-form-item label="显示名称" prop="displayName">
            <el-input v-model="form.displayName" placeholder="如 硅基流动" />
          </el-form-item>
          <el-form-item label="接入协议" prop="apiProtocol">
            <el-select v-model="form.apiProtocol" style="width: 100%" @change="handleProtocolChange">
              <el-option
                v-for="item in PROTOCOL_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="Base URL" prop="baseUrl">
            <el-input
              v-model="form.baseUrl"
              :placeholder="isDeepSeekOfficial ? '官方直连可留空' : 'https://api.siliconflow.cn/v1'"
            />
          </el-form-item>
          <el-form-item label="默认模型" prop="defaultModel">
            <el-input v-model="form.defaultModel" placeholder="如 deepseek-ai/DeepSeek-V3" />
          </el-form-item>
          <el-form-item label="可用模型（逗号分隔，可只填默认模型）">
            <el-input v-model="form.modelsText" placeholder="模型1, 模型2" />
          </el-form-item>
          <el-form-item label="API Key" class="span-2">
            <el-input
              v-model="form.apiKey"
              type="password"
              autocomplete="new-password"
              :placeholder="keyPlaceholder"
              show-password
            />
          </el-form-item>
          <el-form-item label="状态">
            <el-switch v-model="form.enabled" active-text="启用该服务商" />
          </el-form-item>
          <el-form-item v-if="isEditing && editing && editing.hasApiKey" label="密钥操作">
            <el-checkbox v-model="form.clearApiKey">清除已保存的 Key</el-checkbox>
          </el-form-item>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="dialogSubmitting" @click="submitSave">
          {{ isEditing ? '保存修改' : '创建服务商' }}
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="testVisible" title="测试模型连接" width="520px" destroy-on-close>
      <div class="test-form">
        <div class="test-field">
          <span class="test-label">服务商</span>
          <span class="mono">{{ testForm.providerId }}</span>
        </div>
        <div class="test-field">
          <span class="test-label">Base URL</span>
          <el-input v-model="testForm.baseUrl" placeholder="留空使用已保存配置" />
        </div>
        <div class="test-field">
          <span class="test-label">模型</span>
          <el-input v-model="testForm.model" placeholder="留空使用默认模型" />
        </div>
        <div class="test-field">
          <span class="test-label">API Key</span>
          <el-input
            v-model="testForm.apiKey"
            type="password"
            autocomplete="new-password"
            placeholder="留空使用已保存的 Key"
            show-password
          />
        </div>
        <el-alert
          v-if="testResult"
          type="success"
          :closable="false"
          show-icon
          :title="`连接成功（耗时 ${testResult.latencyMs} ms）`"
        >
          <template #default>
            <div>
              可用模型 {{ testResult.modelCount }} 个
              <span v-if="testResult.models && testResult.models.length">
                ：{{ testResult.models.join('、') }}
              </span>
            </div>
            <div v-if="testResult.note">{{ testResult.note }}</div>
          </template>
        </el-alert>
        <el-alert
          v-else-if="testError"
          type="error"
          :closable="false"
          show-icon
          title="连接失败"
          :description="testError"
        />
      </div>
      <template #footer>
        <el-button @click="testVisible = false">关闭</el-button>
        <el-button type="primary" :loading="testing" @click="runTest">开始测试</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.placeholder {
  min-height: 260px;
}

.models-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.models-page .page-card {
  margin: 0;
}

.cred-alert {
  margin-bottom: 12px;
}

.cred-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 4px;
}

.cred-actions {
  display: flex;
  gap: 8px;
}

.provider-cell {
  line-height: 1.4;
}

.provider-tags {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
}

.sub-line {
  color: var(--ink3);
  font-size: 12px;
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

.test-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.test-field {
  display: grid;
  grid-template-columns: 88px 1fr;
  align-items: center;
  gap: 10px;
}

.test-label {
  color: var(--ink3);
  font-size: 13px;
}

:deep(.danger-item) {
  color: #d03050;
}

@media (max-width: 720px) {
  .form-grid {
    grid-template-columns: 1fr;
  }
}
</style>
