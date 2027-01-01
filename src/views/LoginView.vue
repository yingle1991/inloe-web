<script setup>
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { login } from '../api'
import { homePathForRole, loadUser, state } from '../store'

const route = useRoute()
const router = useRouter()

const formRef = ref(null)
const loading = ref(false)
const form = reactive({ username: '', password: '' })

const rules = {
  username: [{ required: true, message: '请输入账号', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
}

async function submit() {
  if (!formRef.value) return
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return
  loading.value = true
  try {
    await login(form.username.trim(), form.password)
    await loadUser()
    ElMessage.success('登录成功')
    router.replace(typeof route.query.redirect === 'string' ? route.query.redirect : homePathForRole(state.user))
  } catch (error) {
    ElMessage.error(error.message || '登录失败')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-page">
    <div class="login-card">
      <div class="brand">
        <div class="logo">{{ state.branding.logoText }}</div>
        <div>
          <b>{{ state.branding.brandName }}</b>
          <div v-if="state.branding.loginSubtitle" class="muted">
            {{ state.branding.loginSubtitle }}
          </div>
        </div>
      </div>

      <h2>{{ state.branding.loginTitle }}</h2>
      <p class="muted">使用管理员分配的试点账号登录；集团统一身份接入后停用。</p>

      <el-form ref="formRef" :model="form" :rules="rules" label-position="top" @submit.prevent>
        <el-form-item label="账号" prop="username">
          <el-input v-model="form.username" autocomplete="username" placeholder="试点账号" />
        </el-form-item>
        <el-form-item label="密码" prop="password">
          <el-input
            v-model="form.password"
            type="password"
            show-password
            autocomplete="current-password"
            placeholder="登录密码"
            @keyup.enter="submit"
          />
        </el-form-item>
        <el-button type="primary" class="submit" :loading="loading" @click="submit">
          登 录
        </el-button>
      </el-form>

      <p class="muted foot">连续登录失败会临时锁定账号；登录行为记入审计日志。</p>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  box-sizing: border-box;
  background: #f5f6f8;
}

.login-card {
  width: 400px;
  max-width: 100%;
  box-sizing: border-box;
  background: #fff;
  border: 1px solid #e2e7f0;
  border-radius: 16px;
  padding: 36px 32px 28px;
  box-shadow: 0 12px 40px #0f111514;
}

.brand {
  display: flex;
  align-items: center;
  gap: 12px;
}

.logo {
  width: 48px;
  height: 48px;
  border-radius: 14px;
  flex: 0 0 48px;
  background: #0f1115;
  color: #fff;
  font-weight: 700;
  font-size: 16px;
  letter-spacing: 0.5px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.brand b {
  font-size: 15px;
  letter-spacing: 0.2px;
  color: #0f1115;
}

.brand .muted {
  font-size: 12px;
  color: #61666b;
  margin-top: 2px;
}

h2 {
  margin: 24px 0 8px;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.3px;
  color: #0f1115;
}

p.muted {
  font-size: 14px;
  line-height: 1.6;
  color: #697386;
  margin: 0 0 26px;
}

.login-card :deep(.el-form-item) {
  margin-bottom: 16px;
}

.login-card :deep(.el-form-item__label) {
  color: #0f1115;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 7px;
  line-height: 1.4;
}

.login-card :deep(.el-input__wrapper) {
  min-height: 40px;
  border-radius: 8px;
  padding: 1px 11px;
  background: #fff;
  box-shadow: 0 0 0 1px #d7deea inset;
}

.login-card :deep(.el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 1px #0f1115 inset, 0 0 0 3px #0f11152e;
}

.login-card :deep(.el-input__inner) {
  color: #0f1115;
  font-size: 14px;
}

.submit {
  width: 100%;
  height: 40px;
  margin-top: 8px;
  border-radius: 9px;
  font-weight: 600;
  font-size: 14px;
}

.login-card p.muted.foot {
  margin: 20px 0 0;
  font-size: 12px;
  color: #9aa4b2;
  text-align: center;
}
</style>
