<template>
  <div style="padding:20px;max-width:1200px;margin:auto">
    <h2>投标侧价格匹配（桥架 + 灯具）</h2>
    <p>定价只来自价格库，桥架类型/厚度、灯具族/功率疑似映射人工确认，无来源明示留空。</p>
    <el-card>
      <el-upload :auto-upload="false" :on-change="f=>libFile=f.raw" :limit="1"><el-button>选价格库</el-button></el-upload>
      <el-button type="primary" :disabled="!libFile" @click="importLib">导入价格库</el-button>
      <span v-if="lib">版本 {{ lib.versionNo }}，{{ lib.itemCount }} 行</span>
      <el-divider/>
      <el-upload :auto-upload="false" :on-change="f=>quoteFile=f.raw" :limit="1"><el-button>选投标清单</el-button></el-upload>
      <el-button type="primary" :disabled="!quoteFile||!lib" @click="importQuote">导入清单并匹配</el-button>
      <span v-if="summary">{{ summary }}</span>
      <el-button v-if="projectId" @click="exportFile">导出回填表</el-button>
    </el-card>
    <el-table :data="lines" style="margin-top:16px">
      <el-table-column prop="category" label="品类" width="110"/>
      <el-table-column prop="name" label="名称"/>
      <el-table-column prop="spec_text" label="规格"/>
      <el-table-column prop="match_status" label="状态" width="120"/>
      <el-table-column label="候选（人工确认）" min-width="340">
        <template #default="{row}">
          <div v-for="c in row.candidates" :key="c.id">
            {{ c.item_code }} {{ c.item_name }} {{ c.item_spec }} 不含税 {{ c.price_ex_tax }}
            <span v-if="c.cover_price_ex_tax">+盖板 {{ c.cover_price_ex_tax }}</span>
            <el-button size="small" type="primary" @click="confirm(row,c)">确认此候选</el-button>
            <div style="color:#888;font-size:12px">{{ c.level }} 置信 {{ c.confidence }} {{ c.mapping_reason }} {{ c.note }}</div>
          </div>
          <span v-if="!row.candidates?.length">{{ row.match_reason }}</span>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>
<script setup>
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { request, requestForm } from '../api'
const libFile=ref(null), quoteFile=ref(null), lib=ref(null), projectId=ref(null), lines=ref([]), summary=ref('')
async function importLib(){ const fd=new FormData(); fd.append('name','集采价格库'); fd.append('file',libFile.value)
  lib.value=await requestForm('/api/pm/libraries',fd); ElMessage.success('价格库导入完成') }
async function importQuote(){ const fd=new FormData(); fd.append('name','投标清单'); fd.append('libraryVersionId',lib.value.libraryVersionId); fd.append('file',quoteFile.value)
  const p=await requestForm('/api/pm/projects',fd); projectId.value=p.projectId
  const m=await request('POST',`/api/pm/projects/${p.projectId}/match`)
  summary.value=`共${m.total}行 有候选${m.withCandidates} 未匹配${m.unmatched} 无来源${m.noSource}`
  lines.value=await request('GET',`/api/pm/projects/${p.projectId}/lines`) }
async function confirm(row,c){ await request('POST',`/api/pm/lines/${row.id}/confirm`,{candidateId:c.id})
  ElMessage.success('已确认，价格来自价格库行 '+c.item_code)
  lines.value=await request('GET',`/api/pm/projects/${projectId.value}/lines`) }
function exportFile(){ window.open(`/api/pm/projects/${projectId.value}/export`) }
</script>
