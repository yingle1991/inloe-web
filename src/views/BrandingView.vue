<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { getAdminBranding, isAdmin, saveBranding } from '../api'
import {
  DEFAULT_BRANDING,
  applyBranding,
  loadUser,
  state as session,
} from '../store'
import { formatTime } from '../format'

const userReady = ref(false)
const admin = computed(() => isAdmin(session.user))

const loading = ref(false)
const saving = ref(false)
const formRef = ref()
const meta = reactive({ updatedBy: '', updatedAt: null })

const form = reactive({
  brandName: '',
  logoText: '',
  brandSubtitle: '',
  loginTitle: '',
  loginSubtitle: '',
  documentTitle: '',
})

const controlChar = /[\u0000-\u001f\u007f]/

function textRule(label, max, required = false) {
  return {
    validator: (_, value, callback) => {
      const text = (value || '').trim()
      if (required && !text) {
        callback(new Error(`${label}不能为空`))
        return
      }
      if (text.length > max) {
        callback(new Error(`${label}过长（最多 ${max} 字符）`))
        return
      }
      if (controlChar.test(text)) {
        callback(new Error(`${label}不能包含控制字符`))
        return
      }
      callback()
    },
    trigger: 'blur',
  }
}

const rules = {
  brandName: [textRule('品牌名称', 64, true)],
  logoText: [textRule('Logo 文字', 16, true)],
  brandSubtitle: [textRule('侧边栏副标题', 64)],
  loginTitle: [textRule('登录页标题', 64, true)],
  loginSubtitle: [textRule('登录页副标题', 128)],
  documentTitle: [textRule('浏览器标题', 128)],
}

const previewTitle = computed(
  () =>
    form.documentTitle.trim() ||
    [form.brandName.trim(), form.brandSubtitle.trim()].filter(Boolean).join(' '),
)

function fillForm(data) {
  form.brandName = data.brandName || ''
  form.logoText = data.logoText || ''
  form.brandSubtitle = data.brandSubtitle || ''
  form.loginTitle = data.loginTitle || ''
  form.loginSubtitle = data.loginSubtitle || ''
  form.documentTitle = data.documentTitle || ''
}

async function load() {
  loading.value = true
  try {
    const data = await getAdminBranding()
    fillForm(data)
    meta.updatedBy = data.updatedBy || ''
    meta.updatedAt = data.updatedAt || null
  } catch (error) {
    ElMessage.error(error.message || '加载品牌配置失败')
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!formRef.value) return
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return
  saving.value = true
  try {
    const saved = await saveBranding({
      brandName: form.brandName.trim(),
      logoText: form.logoText.trim(),
      brandSubtitle: form.brandSubtitle.trim(),
      loginTitle: form.loginTitle.trim(),
      loginSubtitle: form.loginSubtitle.trim(),
      documentTitle: form.documentTitle.trim(),
    })
    applyBranding(saved)
    fillForm(saved)
    meta.updatedBy = saved.updatedBy || ''
    meta.updatedAt = saved.updatedAt || null
    ElMessage.success('品牌设置已保存，登录页与侧边栏立即生效')
  } catch (error) {
    ElMessage.error(error.message || '保存失败')
  } finally {
    saving.value = false
  }
}

function resetDefaults() {
  fillForm(DEFAULT_BRANDING)
  ElMessage.info('已填入默认文案，点击“保存设置”后生效')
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
  if (isAdmin(session.user)) {
    await load()
  }
})
</script>

<template>
  <div v-if="!userReady" v-loading="true" class="page-card placeholder" />
  <el-result
    v-else-if="!admin"
    icon="warning"
    title="无权访问"
    sub-title="品牌设置仅管理员可维护"
  />
  <div v-else class="page-card branding-page" v-loading="loading">
    <div class="page-head">
      <h2>品牌设置</h2>
      <p class="sub">自定义登录页与登录后侧边栏的品牌文案，保存后立即生效，无需重新构建或部署。</p>
      <p v-if="meta.updatedAt" class="muted meta-line">
        最近更新：{{ formatTime(meta.updatedAt) }}
        <span v-if="meta.updatedBy">· 操作人 {{ meta.updatedBy }}</span>
      </p>
    </div>

    <div class="branding-grid">
      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top"
        class="branding-form"
      >
        <el-form-item label="品牌名称" prop="brandName">
          <el-input v-model="form.brandName" maxlength="64" placeholder="INLOE" />
        </el-form-item>
        <el-form-item label="Logo 文字（1-4 个字最佳）" prop="logoText">
          <el-input v-model="form.logoText" maxlength="16" placeholder="IN" />
        </el-form-item>
        <el-form-item label="侧边栏副标题" prop="brandSubtitle">
          <el-input v-model="form.brandSubtitle" maxlength="64" placeholder="招投标管理端" />
        </el-form-item>
        <el-form-item label="登录页标题" prop="loginTitle">
          <el-input v-model="form.loginTitle" maxlength="64" placeholder="登录管理端" />
        </el-form-item>
        <el-form-item label="登录页副标题" prop="loginSubtitle">
          <el-input
            v-model="form.loginSubtitle"
            maxlength="128"
            placeholder="AI 招投标数字员工平台 · 管理端"
          />
        </el-form-item>
        <el-form-item label="浏览器标题（留空则使用“品牌名称 + 副标题”）" prop="documentTitle">
          <el-input v-model="form.documentTitle" maxlength="128" placeholder="INLOE 招投标管理端" />
        </el-form-item>
        <div class="actions">
          <el-button type="primary" :loading="saving" @click="save">保存设置</el-button>
          <el-button :disabled="saving" @click="resetDefaults">恢复默认文案</el-button>
        </div>
      </el-form>

      <div class="preview">
        <div class="preview-title">效果预览</div>
        <div class="preview-block">
          <div class="preview-label">登录页</div>
          <div class="preview-card">
            <div class="preview-brand">
              <div class="preview-logo">{{ form.logoText || 'IN' }}</div>
              <div>
                <b>{{ form.brandName || 'INLOE' }}</b>
                <div v-if="form.loginSubtitle" class="preview-muted">
                  {{ form.loginSubtitle }}
                </div>
              </div>
            </div>
            <div class="preview-login-title">{{ form.loginTitle || '登录管理端' }}</div>
          </div>
        </div>
        <div class="preview-block">
          <div class="preview-label">登录后侧边栏</div>
          <div class="preview-sidebar">
            <div class="preview-brand">
              <div class="preview-logo small">{{ form.logoText || 'IN' }}</div>
              <div class="preview-sidebar-text">
                <b>{{ form.brandName || 'INLOE' }}</b>
                <span v-if="form.brandSubtitle">{{ form.brandSubtitle }}</span>
              </div>
            </div>
          </div>
        </div>
        <div class="preview-block">
          <div class="preview-label">浏览器标题</div>
          <div class="preview-tab">{{ previewTitle || 'INLOE' }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.placeholder {
  min-height: 180px;
}

.meta-line {
  margin: 6px 0 0;
}

.branding-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 24px;
  align-items: start;
}

.branding-form {
  min-width: 0;
}

.actions {
  display: flex;
  gap: 10px;
  margin-top: 6px;
}

.preview {
  border: 1px solid #e2e7f0;
  border-radius: 14px;
  padding: 16px;
  background: #f9fafb;
}

.preview-title {
  font-size: 13px;
  font-weight: 600;
  color: #0f1115;
  margin-bottom: 12px;
}

.preview-block {
  margin-bottom: 14px;
}

.preview-block:last-child {
  margin-bottom: 0;
}

.preview-label {
  font-size: 11.5px;
  color: #81858c;
  margin-bottom: 6px;
}

.preview-card {
  background: #fff;
  border: 1px solid #e2e7f0;
  border-radius: 12px;
  padding: 16px;
}

.preview-brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.preview-logo {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: #0f1115;
  color: #fff;
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 0.5px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  overflow: hidden;
  white-space: nowrap;
}

.preview-logo.small {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  font-size: 11.5px;
}

.preview-brand b {
  font-size: 14px;
  color: #0f1115;
}

.preview-muted {
  font-size: 11.5px;
  color: #61666b;
  margin-top: 2px;
  word-break: break-word;
}

.preview-login-title {
  margin-top: 14px;
  font-size: 18px;
  font-weight: 700;
  color: #0f1115;
}

.preview-sidebar {
  background: #fff;
  border: 1px solid #e2e7f0;
  border-radius: 12px;
  padding: 10px 12px;
}

.preview-sidebar-text {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
  min-width: 0;
}

.preview-sidebar-text b {
  font-size: 13.5px;
}

.preview-sidebar-text span {
  font-size: 11px;
  color: #81858c;
  word-break: break-word;
}

.preview-tab {
  background: #fff;
  border: 1px solid #e2e7f0;
  border-radius: 9px;
  padding: 8px 12px;
  font-size: 12.5px;
  color: #3a3d42;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 900px) {
  .branding-grid {
    grid-template-columns: 1fr;
  }
}
</style>
