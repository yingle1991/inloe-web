<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { isAdmin } from '../api'
import { state } from '../store'
import { loadMenuVisibility, menuState, setMenuVisible } from '../menu'

const loading = ref(false)
const savingKey = ref('')
const error = ref('')

const groups = computed(() => {
  const map = new Map()
  for (const item of menuState.items) {
    if (!map.has(item.group)) map.set(item.group, [])
    map.get(item.group).push(item)
  }
  return [...map.entries()].map(([name, items]) => ({ name, items }))
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    await loadMenuVisibility(true)
    if (!menuState.items.length) error.value = '菜单配置加载失败，请刷新重试'
  } catch (e) {
    error.value = e.message || '菜单配置加载失败'
  } finally {
    loading.value = false
  }
}

async function toggle(item, visible) {
  savingKey.value = item.key
  try {
    await setMenuVisible(item.key, visible)
    ElMessage.success(`「${item.label}」已${visible ? '显示' : '隐藏'}，全员刷新后生效`)
  } catch (e) {
    ElMessage.error(e.message || '保存失败')
    await load()
  } finally {
    savingKey.value = ''
  }
}

onMounted(load)
</script>

<template>
  <div class="menu-admin">
    <el-alert
      type="info"
      :closable="false"
      show-icon
      title="开关控制菜单在左侧栏是否显示，对所有角色生效（角色本身看不到的菜单仍看不到）；隐藏不影响后端权限与直达链接。公开公示默认隐藏，需要时在此打开。"
    />
    <el-alert v-if="error" type="error" :closable="false" show-icon :title="error" class="gap" />
    <el-empty v-if="!isAdmin(state.user)" description="仅管理员可配置菜单显隐" />
    <div v-else v-loading="loading">
      <section v-for="g in groups" :key="g.name" class="group">
        <h3>{{ g.name }}</h3>
        <el-table :data="g.items" size="small">
          <el-table-column prop="label" label="菜单" min-width="140" />
          <el-table-column prop="path" label="路径" min-width="220" />
          <el-table-column label="默认" width="90">
            <template #default="{ row }">{{ row.defaultVisible ? '显示' : '隐藏' }}</template>
          </el-table-column>
          <el-table-column label="显示" width="110">
            <template #default="{ row }">
              <el-switch
                :model-value="row.visible"
                :disabled="row.lockable"
                :loading="savingKey === row.key"
                @change="(v) => toggle(row, v)"
              />
              <span v-if="row.lockable" class="lock">不可隐藏</span>
            </template>
          </el-table-column>
        </el-table>
      </section>
    </div>
  </div>
</template>

<style scoped>
.menu-admin { display: flex; flex-direction: column; gap: 16px; }
.gap { margin-top: 4px; }
.group h3 { margin: 0 0 8px; font-size: 14px; color: #0f1115; }
.lock { margin-left: 8px; font-size: 12px; color: #81858c; }
</style>
