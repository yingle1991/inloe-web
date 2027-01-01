<script setup>
import { onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { download, request } from '../api'

/** 完整价格清单（看板#68）：知识库全部价格观测查询/筛选/排序/分页/导出。 */
const loading = ref(false)
const exporting = ref(false)
const rows = ref([])
const total = ref(0)
const facets = reactive({ categories: [], suppliers: [], brands: [] })
const q = reactive({
  category: '', keyword: '', supplier: '', brand: '', status: 'ACTIVE',
  dates: [], priceMin: null, priceMax: null, expiredOnly: false,
  sort: 'contractDate', order: 'desc', page: 1, size: 20,
})

function params() {
  const p = new URLSearchParams()
  for (const k of ['category', 'keyword', 'supplier', 'brand', 'status', 'sort', 'order']) {
    if (q[k]) p.set(k, q[k])
  }
  if (q.dates?.length === 2) { p.set('dateFrom', q.dates[0]); p.set('dateTo', q.dates[1]) }
  if (q.priceMin != null) p.set('priceMin', q.priceMin)
  if (q.priceMax != null) p.set('priceMax', q.priceMax)
  if (q.expiredOnly) p.set('expiredOnly', 'true')
  return p
}

async function load() {
  loading.value = true
  try {
    const p = params()
    p.set('page', q.page); p.set('size', q.size)
    const r = await request('GET', `/api/pm/kb/prices?${p}`)
    rows.value = r.rows || []
    total.value = r.total || 0
  } catch (e) {
    ElMessage.error('价格清单加载失败：' + (e.message || e))
  } finally { loading.value = false }
}

async function loadFacets() {
  try {
    const r = await request('GET', '/api/pm/kb/prices/facets')
    facets.categories = r.categories || []
    facets.suppliers = r.suppliers || []
    facets.brands = r.brands || []
  } catch { /* 下拉为空不阻断列表 */ }
}

function search() { q.page = 1; load() }
function reset() {
  Object.assign(q, { category: '', keyword: '', supplier: '', brand: '', status: 'ACTIVE',
    dates: [], priceMin: null, priceMax: null, expiredOnly: false,
    sort: 'contractDate', order: 'desc', page: 1 })
  load()
}
function onSort({ prop, order }) {
  const map = { contractDate: 'contractDate', priceExTax: 'price', name: 'name',
    category: 'category', createdAt: 'createdAt', supplier: 'supplier' }
  if (prop && map[prop] && order) {
    q.sort = map[prop]
    q.order = order === 'ascending' ? 'asc' : 'desc'
  } else { q.sort = 'contractDate'; q.order = 'desc' }
  q.page = 1; load()
}
async function exportCsv() {
  exporting.value = true
  try {
    await download(`/api/pm/kb/prices/export?${params()}`)
    ElMessage.success('已导出当前筛选的价格清单')
  } catch (e) {
    ElMessage.error('导出失败：' + (e.message || e))
  } finally { exporting.value = false }
}

onMounted(() => { loadFacets(); load() })
</script>

<template>
  <div class="page">
    <el-card shadow="never">
      <template #header>
        <div class="head">
          <div>
            <b>价格清单</b>
            <span class="muted">公司价格知识库全部价格观测，共 {{ total }} 条；过期价标示可用，日期缺失明示</span>
          </div>
          <el-button type="primary" :loading="exporting" @click="exportCsv">导出 CSV</el-button>
        </div>
      </template>

      <el-form inline class="filters" @submit.prevent="search">
        <el-form-item label="品类">
          <el-select v-model="q.category" clearable filterable placeholder="全部品类" style="width: 150px">
            <el-option v-for="c in facets.categories" :key="c.value"
              :label="`${c.value} (${c.count})`" :value="c.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="关键词">
          <el-input v-model="q.keyword" clearable placeholder="物料/规格/品牌/供应商"
            style="width: 220px" @keyup.enter="search" />
        </el-form-item>
        <el-form-item label="供应商">
          <el-select v-model="q.supplier" clearable filterable placeholder="全部供应商" style="width: 170px">
            <el-option v-for="s in facets.suppliers" :key="s.value"
              :label="`${s.value} (${s.count})`" :value="s.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="品牌">
          <el-select v-model="q.brand" clearable filterable placeholder="全部品牌" style="width: 150px">
            <el-option v-for="b in facets.brands" :key="b.value"
              :label="`${b.value} (${b.count})`" :value="b.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="q.status" style="width: 120px">
            <el-option label="生效中" value="ACTIVE" />
            <el-option label="全部状态" value="ALL" />
            <el-option label="已被替代" value="SUPERSEDED" />
          </el-select>
        </el-form-item>
        <el-form-item label="合同日期">
          <el-date-picker v-model="q.dates" type="daterange" value-format="YYYY-MM-DD"
            start-placeholder="起" end-placeholder="止" style="width: 240px" />
        </el-form-item>
        <el-form-item label="不含税价">
          <el-input-number v-model="q.priceMin" :min="0" :controls="false" placeholder="最低" style="width: 100px" />
          <span class="dash">-</span>
          <el-input-number v-model="q.priceMax" :min="0" :controls="false" placeholder="最高" style="width: 100px" />
        </el-form-item>
        <el-form-item>
          <el-checkbox v-model="q.expiredOnly">只看过期价</el-checkbox>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="loading" @click="search">查询</el-button>
          <el-button @click="reset">重置</el-button>
        </el-form-item>
      </el-form>

      <el-table v-loading="loading" :data="rows" stripe border @sort-change="onSort">
        <el-table-column prop="category" label="品类" width="90" sortable="custom" />
        <el-table-column prop="name" label="物料" min-width="170" sortable="custom" show-overflow-tooltip />
        <el-table-column prop="spec" label="规格" min-width="180" show-overflow-tooltip />
        <el-table-column prop="brand" label="品牌" width="110" show-overflow-tooltip />
        <el-table-column prop="unit" label="单位" width="70" />
        <el-table-column prop="supplier" label="供应商" min-width="140" sortable="custom" show-overflow-tooltip />
        <el-table-column prop="priceExTax" label="不含税单价" width="120" align="right" sortable="custom" />
        <el-table-column prop="priceIncTax" label="含税单价" width="110" align="right" />
        <el-table-column prop="contractDate" label="合同日期" width="110" sortable="custom">
          <template #default="{ row }">{{ row.contractDate || '日期缺失' }}</template>
        </el-table-column>
        <el-table-column label="时效" min-width="170" show-overflow-tooltip>
          <template #default="{ row }">
            <el-tag v-if="row.expired" type="warning" size="small">已过期·标示可用</el-tag>
            <el-tag v-else-if="row.dateMissing" type="info" size="small">日期缺失·先按生效</el-tag>
            <el-tag v-else type="success" size="small">生效中</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="来源" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            {{ row.sourceFile || row.sourceType || '-' }}<span v-if="row.sourceRow"> · 第{{ row.sourceRow }}行</span>
          </template>
        </el-table-column>
        <el-table-column prop="createdAt" label="入库时间" width="160" sortable="custom" />
      </el-table>

      <el-pagination class="pager" background layout="total, sizes, prev, pager, next, jumper"
        :total="total" :page-sizes="[20, 50, 100, 200]"
        v-model:current-page="q.page" v-model:page-size="q.size"
        @current-change="load" @size-change="search" />
    </el-card>
  </div>
</template>

<style scoped>
.page { padding: 4px; }
.head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.muted { color: #909399; margin-left: 10px; font-size: 13px; }
.filters { margin-bottom: 6px; }
.dash { margin: 0 6px; color: #909399; }
.pager { margin-top: 14px; justify-content: flex-end; }
</style>
