<script setup>
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { login } from '../api'
import { loadUser } from '../store'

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
    router.replace(typeof route.query.redirect === 'string' ? route.query.redirect : '/checklists')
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
        <div class="logo">IN</div>
        <div>
          <b>INLOE</b>
          <div class="muted">AI 招投标数字员工平台 · 管理端</div>
        </div>
      </div>

      <h2>登录管理端</h2>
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
  background-color: #f5f7fb;
  background-image:
    radial-gradient(900px 420px at 15% -10%, #dde7fb 0%, rgba(245, 247, 251, 0) 60%),
    radial-gradient(700px 380px at 105% 108%, #e8eefb 0%, rgba(245, 247, 251, 0) 55%),
    linear-gradient(rgba(37, 99, 235, 0.035) 1px, transparent 1px),
    linear-gradient(90deg, rgba(37, 99, 235, 0.035) 1px, transparent 1px);
  background-size: auto, auto, 28px 28px, 28px 28px;
}

.login-card {
  width: 412px;
  max-width: 100%;
  box-sizing: border-box;
  background: #fff;
  border: 1px solid #e4e9f2;
  border-radius: 16px;
  padding: 32px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05), 0 24px 60px rgba(15, 23, 42, 0.12);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 22px;
}

.logo {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: linear-gradient(140deg, #4c86f5, #1238a6);
  color: #fff;
  font-weight: 700;
  font-size: 12.5px;
  letter-spacing: 0.5px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 14px rgba(37, 99, 235, 0.3);
}

h2 {
  margin: 0 0 6px;
  font-size: 21px;
  letter-spacing: -0.2px;
}

p.muted {
  font-size: 12px;
  line-height: 1.7;
  color: #475569;
}

.login-card :deep(.el-form-item__label) {
  color: #475569;
  font-size: 12px;
}

.login-card :deep(.el-input__wrapper) {
  min-height: 40px;
  border-radius: 9px;
}

.submit {
  width: 100%;
  height: 40px;
  margin-top: 6px;
  border-radius: 9px;
  font-weight: 500;
}

.foot {
  margin-top: 18px;
  font-size: 11px;
}
</style>
