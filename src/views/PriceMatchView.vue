<template>
  <div style="padding:20px;max-width:1280px;margin:auto">
    <h2>{{ section==='match' ? '清单匹配' : section==='ingest' ? '入库预览' : '物料本体' }}</h2>
    <p>价格入库一次持续积累，日常只传清单。定价只来自知识库已入库记录，
       同物料多供应商候选全部并列人工选、不预选；过期价（合同超12个月）标示可用；
       无来源明示留空并列待补库。</p>
    <el-card v-if="stats && section!=='ontology'">
      知识库：物料 {{ stats.items }} · 生效价格 {{ stats.activePrices }}
      · 过期标示 {{ stats.expiredPrices }} · 日期缺失 {{ stats.dateMissingPrices }}
      · 别名映射 {{ stats.aliasCount }} · 快照 {{ stats.snapshot }}
      <span v-for="c in stats.byCategory" :key="c.category">
        ｜{{ c.category }} 物料{{ c.items }}/价格{{ c.prices }}</span>
    </el-card>

    <template v-if="section==='match'">
    <el-card>
      <h3>新清单匹配（只传清单）</h3>
      <el-upload :auto-upload="false" :on-change="f=>pickQuote(f)" :limit="1" :disabled="!!busy">
        <el-button :disabled="!!busy">选投标清单</el-button></el-upload>
      <span v-if="quoteFile" style="margin-left:8px">已选：{{ quoteFile.name }}</span>
      <el-button type="primary" :disabled="!quoteFile||!!busy" :loading="busy==='match'" @click="importQuote">{{ busy==='match'?'匹配中…':'导入清单并匹配知识库' }}</el-button>
      <span v-if="summary">{{ summary }}</span>
      <el-button v-if="projectId" :loading="busy==='export'" :disabled="!!busy" @click="exportFile">导出回填表</el-button>
      <el-alert v-if="busy==='match'" title="正在上传清单并匹配知识库，行数多时需等十几秒，请勿重复点击" type="info" show-icon :closable="false" style="margin-top:10px"><el-progress :percentage="100" :indeterminate="true" :duration="2" :show-text="false"/></el-alert>
      <div v-if="gaps.length" style="color:#b26a00;margin-top:8px">
        待补库：<span v-for="g in gaps" :key="g.category+g.match_status">
          {{ g.category }}({{ g.match_status }} {{ g.line_count }}行)；</span>
      </div>
    </el-card>

    </template>
    <template v-if="section==='ingest'">
    <el-card style="margin-top:12px">
      <h3>入库中心（库管理员：合同/集采增量入库，差异预览后发布）</h3>
      <el-select v-model="presetCategory" clearable filterable allow-create default-first-option
                 placeholder="预定品类（可选，整批归此品类）" style="width:260px" @change="rememberPreset">
        <el-option label="自动识别（不预定）" value=""/>
        <el-option v-for="c in presetOptions" :key="c.value" :label="c.label" :value="c.value"/>
      </el-select>
      <span style="color:#888;font-size:12px">选定后整批覆盖自动识别（如整批阀门）；可直接输入新品类名新建；会记住上次选择，清空即恢复自动识别。新品类需到「物料本体」新增/确认启用后才参与匹配。</span>
      <br/>
      <el-input v-model="supplier" placeholder="供应商（可选）" style="width:200px"/>
      <el-date-picker v-model="contractDate" type="date" value-format="YYYY-MM-DD"
                      placeholder="合同日期（留空自动识别，填了覆盖）"/>
      <el-upload :auto-upload="false" :on-change="f=>pickContract(f)" :limit="1" :disabled="!!busy">
        <el-button :disabled="!!busy">选合同/集采表（Excel/PDF/Word）</el-button></el-upload>
      <span v-if="contractFile" style="margin-left:8px">已选：{{ contractFile.name }}</span>
      <el-button type="primary" :disabled="!contractFile||!!busy" :loading="busy==='ingest'" @click="ingest">{{ busy==='ingest'?'抽取/OCR识别中…':'抽取并差异预览' }}</el-button>
      <el-alert v-if="busy==='ingest'" title="正在上传并抽取，扫描件逐页 OCR 识别（每页约2秒），请勿重复点击、勿关闭页面" type="info" show-icon :closable="false" style="margin-top:10px"><el-progress :percentage="100" :indeterminate="true" :duration="2" :show-text="false"/></el-alert>
      <h4 style="margin:16px 0 8px">差异预览批次（历史批次点「打开核对」查看明细，PREVIEW 状态可发布）</h4>
      <el-table :data="ingestList" max-height="260" v-loading="busy==='ingests'">
        <el-table-column prop="id" label="批次" width="70"/>
        <el-table-column prop="file_name" label="来源文件"/>
        <el-table-column prop="preset_category" label="预定品类" width="100"/>
        <el-table-column label="合同日期" width="150">
          <template #default="{row}">{{ row.contract_date ? String(row.contract_date).slice(0,10) : '未识别' }}
            <div v-if="row.contract_date_source" style="color:#888;font-size:11px">{{ row.contract_date_source }}</div></template>
        </el-table-column>
        <el-table-column prop="status" label="状态" width="110"/>
        <el-table-column prop="total_rows" label="总行" width="70"/>
        <el-table-column prop="new_item_count" label="新增物料" width="90"/>
        <el-table-column prop="anomaly_count" label="异常" width="70"/>
        <el-table-column prop="created_at" label="创建时间" width="170"/>
        <el-table-column label="操作" width="120">
          <template #default="{row}">
            <el-button size="small" type="primary" :loading="busy==='open-'+row.id" :disabled="!!busy" @click="openIngest(row.id)">打开核对</el-button>
          </template>
        </el-table-column>
      </el-table>
      <div v-if="!ingestList.length" style="color:#888;margin-top:6px">暂无入库批次（非库管理员无权查看批次列表）</div>
      <div v-if="ingestResult" style="margin-top:8px">
        批次 #{{ ingestResult.id }}<span v-if="ingestResult.preset_category">（预定品类：{{ ingestResult.preset_category }}，整批归此品类）</span>：共{{ ingestResult.total_rows }}行
        新增物料{{ ingestResult.new_item_count }} 新价格{{ ingestResult.new_price_count }}
        冲突{{ ingestResult.conflict_count }} 重复{{ ingestResult.duplicate_count }}
        异常{{ ingestResult.anomaly_count }} 待OCR/人工{{ ingestResult.ocr_pending_count }}
        <el-alert v-if="ingestResult.contract_date" type="success" :closable="false" show-icon style="margin-top:8px"
          :title="`合同日期：${String(ingestResult.contract_date).slice(0,10)}（${ingestResult.contract_date_source||'来源未记录'}）。不对可在上方手动填日期重新上传覆盖。`"/>
        <el-alert v-else type="warning" :closable="false" show-icon style="margin-top:8px"
          title="合同日期未自动识别到（无签订/生效日期字样），价格将标示日期缺失；可在上方手动填合同日期重新上传。"/>
        <el-alert v-if="ingestResult.ontologyDrafts?.length" type="warning" :closable="false" show-icon style="margin-top:8px"
          :title="`发现新品类，已自动生成本体草稿（未生效）：${ingestResult.ontologyDrafts.map(d=>d.category).join('、')}。请到左侧「物料本体」核对属性后确认启用，确认前不参与分类/匹配。`"/>
        <el-alert v-if="ingestResult.ontologyUpdate?.updated" type="success" :closable="false" show-icon style="margin-top:8px"
          :title="`选中品类「${ingestResult.ontologyUpdate.category}」本体已自动更新：+识别词${ingestResult.ontologyUpdate.addedKeywords?.length||0}（${(ingestResult.ontologyUpdate.addedKeywords||[]).join('、')}）+属性${ingestResult.ontologyUpdate.addedAttributes?.length||0}（${(ingestResult.ontologyUpdate.addedAttributes||[]).join('、')}）${ingestResult.ontologyUpdate.draft?'，草稿待到物料本体确认启用':''}，版本${ingestResult.ontologyUpdate.version}可回滚。`"/>
        <el-alert v-else-if="ingestResult.ontologyUpdate" type="info" :closable="false" show-icon style="margin-top:8px"
          :title="`本体未更新：${ingestResult.ontologyUpdate.reason||''}`"/>
        <el-alert v-if="ingestResult.ontologyDraftWarning" type="error" :closable="false" show-icon style="margin-top:8px"
          :title="ingestResult.ontologyDraftWarning"/>
        <el-button v-if="ingestResult.status==='PREVIEW'" type="success" :loading="busy==='publish'" :disabled="!!busy"
                   @click="publish">{{ busy==='publish'?'发布中…':`发布入库（入${publishableCount}行，排除${excludedCount}行）` }}</el-button>
        <div v-if="ingestResult.status==='PREVIEW'" style="margin-top:8px">
          勾选=入库，取消勾选=排除不入库（如抵押物料），排除留痕可恢复：
          <el-button size="small" :disabled="!!busy" @click="setAllExcluded(false)">全选入库</el-button>
          <el-button size="small" :disabled="!!busy" @click="invertExcluded">反选</el-button>
          <el-button size="small" type="warning" :disabled="!!busy" @click="setAllExcluded(true)">全部排除</el-button>
          <span style="color:#888">已排除 {{ excludedCount }} 行</span>
        </div>
        <el-table :data="ingestResult.rows" max-height="420" style="margin-top:8px"
                  :row-style="({row})=>row.excluded?{color:'#bbb',textDecoration:'line-through'}:{}">
          <el-table-column label="入库" width="60">
            <template #default="{row}">
              <el-checkbox :model-value="!row.excluded"
                :disabled="!!busy||ingestResult.status!=='PREVIEW'"
                @change="v=>toggleRow(row,!v)"/>
            </template>
          </el-table-column>
          <el-table-column prop="classify" label="分类" width="110"/>
          <el-table-column prop="category" label="品类" width="80"/>
          <el-table-column prop="name" label="品名"/>
          <el-table-column prop="spec_text" label="规格"/>
          <el-table-column prop="brand" label="品牌" width="100"/>
          <el-table-column prop="unit" label="单位" width="60"/>
          <el-table-column prop="quantity" label="数量" width="80"/>
          <el-table-column prop="supplier" label="供应商" width="120"/>
          <el-table-column prop="price_ex_tax" label="税前单价" width="110"/>
          <el-table-column prop="tax_rate" label="税率" width="70"/>
          <el-table-column prop="anomaly_reason" label="异常/提示"/>
          <el-table-column label="纠错留痕" width="200">
            <template #default="{row}">
              <span v-if="row.edited_by" style="color:#409eff">已纠错 {{ row.edited_by }}<br/>{{ row.edit_log }}</span>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="80" fixed="right">
            <template #default="{row}">
              <el-button size="small" :disabled="!!busy||ingestResult.status!=='PREVIEW'"
                         @click="openEdit(row)">纠错</el-button>
            </template>
          </el-table-column>
          <el-table-column label="排除留痕" width="170">
            <template #default="{row}">
              <span v-if="row.excluded" style="color:#e6a23c">已排除 {{ row.excluded_by||'' }} {{ row.exclude_reason||'' }}</span>
            </template>
          </el-table-column>
        </el-table>
        <div v-if="ingestResult.ocr_pending_count>0" style="margin-top:8px">
          扫描件待人工预览录入：
          <el-input v-model="manual.name" placeholder="品名" style="width:160px"/>
          <el-input v-model="manual.spec" placeholder="规格" style="width:140px"/>
          <el-input v-model="manual.unit" placeholder="单位" style="width:70px"/>
          <el-input v-model="manual.priceExTax" placeholder="不含税单价" style="width:110px"/>
          <el-button :loading="busy==='manual'" :disabled="!!busy" @click="addManual">补录一行</el-button>
        </div>
        <el-dialog v-model="editVisible" title="预览行纠错（保存后勾稽重算+留痕，发布只用修正值）" width="520px">
          <el-form label-width="90px">
            <el-form-item label="品名"><el-input v-model="editForm.name"/></el-form-item>
            <el-form-item label="规格"><el-input v-model="editForm.spec"/></el-form-item>
            <el-form-item label="品牌"><el-input v-model="editForm.brand"/></el-form-item>
            <el-form-item label="单位"><el-input v-model="editForm.unit"/></el-form-item>
            <el-form-item label="数量"><el-input-number v-model="editForm.quantity" :min="0" style="width:100%"/></el-form-item>
            <el-form-item label="税前单价"><el-input-number v-model="editForm.priceExTax" :min="0" :precision="4" style="width:100%"/></el-form-item>
            <el-form-item label="税率"><el-input-number v-model="editForm.taxRate" :min="0" :max="1" :step="0.01" style="width:100%"/></el-form-item>
          </el-form>
          <div style="color:#888;font-size:12px">保存后金额勾稽自动重算、异常/分类更新，修改原值→新值留痕；已排除行保持排除。</div>
          <template #footer>
            <el-button :disabled="!!busy" @click="editVisible=false">取消</el-button>
            <el-button type="primary" :loading="busy==='edit'" :disabled="!!busy" @click="saveEdit">保存纠错</el-button>
          </template>
        </el-dialog>
      </div>
    </el-card>

    </template>
    <template v-if="section==='match'">
    <el-table :data="lines" style="margin-top:16px" v-loading="busy==='match'||busy==='confirm'">
      <el-table-column prop="category" label="品类" width="110"/>
      <el-table-column prop="name" label="名称"/>
      <el-table-column prop="spec_text" label="规格"/>
      <el-table-column prop="match_status" label="状态" width="120"/>
      <el-table-column label="候选（全部并列，人工确认）" min-width="420">
        <template #default="{row}">
          <div v-for="c in row.candidates" :key="c.id" style="margin-bottom:6px">
            {{ c.item_name }} {{ c.item_spec }} 不含税 {{ c.price_ex_tax }}
            <span v-if="c.cover_price_ex_tax">+盖板 {{ c.cover_price_ex_tax }}</span>
            <el-button size="small" type="primary" :loading="busy==='confirm-'+c.id" :disabled="!!busy" @click="confirm(row,c)">确认此候选</el-button>
            <div style="color:#888;font-size:12px">
              {{ c.level }} 置信 {{ c.confidence }} {{ c.mapping_reason }} {{ c.note }}
              <span v-if="c.price_label">｜{{ c.price_label }}</span>
              <span v-if="c.alias_confirm_count">｜历史确认 {{ c.alias_confirm_count }} 次</span>
            </div>
          </div>
          <span v-if="!row.candidates?.length">{{ row.match_reason }}</span>
        </template>
      </el-table-column>
    </el-table>
    </template>
    <OntologyPanel v-if="section==='ontology'" style="margin-top:12px"/>
  </div>
</template>
<script setup>
import { ref, onMounted, computed, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { request, requestForm } from '../api'
import OntologyPanel from '../components/OntologyPanel.vue'
const props=defineProps({section:{type:String,default:'match'}})
// 三个菜单共用本组件，路由切换时实例被复用，section 必须响应式，否则点击菜单内容不变
const section=computed(()=>props.section)
const quoteFile=ref(null), contractFile=ref(null), projectId=ref(null), lines=ref([]),
  summary=ref(''), stats=ref(null), gaps=ref([]), supplier=ref(''), contractDate=ref(null),
  ingestResult=ref(null), ingestList=ref([]), presetCategory=ref(localStorage.getItem('inloe.presetCategory')||''), presetOptions=ref([]), manual=ref({name:'',spec:'',unit:'',priceExTax:''}), busy=ref(''), editVisible=ref(false), editRowId=ref(null), editForm=ref({name:'',spec:'',brand:'',unit:'',quantity:null,priceExTax:null,taxRate:0.13})
function pickQuote(f){ quoteFile.value=f.raw; ElMessage.success(`已选清单：${f.name}，点「导入清单并匹配知识库」开始`) }
function pickContract(f){ contractFile.value=f.raw; ElMessage.success(`已选文件：${f.name}，点「抽取并差异预览」开始`) }
async function run(key, fn, failMsg){
  if(busy.value) return
  busy.value=key
  try{ return await fn() }catch(e){ ElMessage.error(`${failMsg}：${e.message||'请求失败，请重试'}`) }
  finally{ busy.value='' }
}
async function loadStats(){ try{ stats.value=await request('GET','/api/pm/kb/stats') }catch(e){ ElMessage.error('知识库统计加载失败：'+(e.message||'')) } }
function rememberPreset(v){ if(v) localStorage.setItem('inloe.presetCategory',v); else localStorage.removeItem('inloe.presetCategory') }
async function loadPresetOptions(){ try{
  const o=await request('GET','/api/pm/kb/ontology'); const seen=new Map()
  const add=(name,suffix)=>{ if(name&&!seen.has(name)) seen.set(name,{value:name,label:name+(suffix||'')}) }
  add(o.bridge?.category); add(o.lamp?.category)
  ;(o.genericCategories||[]).forEach(g=>add(g.category, g.draft?'（本体草稿待确认）':g.enabled?'':'（本体未启用）'))
  ;(stats.value?.byCategory||[]).forEach(c=>add(c.category))
  presetOptions.value=[...seen.values()]
}catch(e){ /* 选项加载失败仍可手动输入新品类 */ } }
async function loadIngests(){ try{ ingestList.value=await request('GET','/api/pm/kb/ingests') }catch(e){ ingestList.value=[] } }
async function openIngest(id){ await run('open-'+id, async()=>{
  ingestResult.value=await request('GET',`/api/pm/kb/ingests/${id}`)
  ElMessage.success(`已打开批次 #${id}，共 ${ingestResult.value.rows?.length||0} 行明细`)
},'打开批次失败') }
onMounted(async()=>{ await loadStats(); loadIngests(); loadPresetOptions() })
watch(section,async()=>{ await loadStats(); loadIngests(); loadPresetOptions() })
async function importQuote(){ await run('match', async()=>{
  ElMessage.info('开始导入并匹配，请稍候…')
  const fd=new FormData(); fd.append('name','投标清单'); fd.append('file',quoteFile.value)
  const p=await requestForm('/api/pm/kb/projects',fd); projectId.value=p.projectId
  const m=await request('POST',`/api/pm/kb/projects/${p.projectId}/match`)
  summary.value=`共${m.total}行 有候选${m.withCandidates} 未匹配${m.unmatched} 无来源${m.noSource} 快照${m.kbSnapshot}`
  lines.value=await request('GET',`/api/pm/projects/${p.projectId}/lines`)
  gaps.value=await request('GET',`/api/pm/kb/projects/${p.projectId}/gaps`)
  ElMessage.success(`匹配完成：共${m.total}行，有候选${m.withCandidates}行`)
},'导入匹配失败') }
async function confirm(row,c){ await run('confirm-'+c.id, async()=>{
  await request('POST',`/api/pm/lines/${row.id}/confirm`,{candidateId:c.id})
  ElMessage.success('已确认，价格来自知识库记录 '+(c.kb_price_id||c.item_code))
  lines.value=await request('GET',`/api/pm/projects/${projectId.value}/lines`)
},'确认失败') }
async function ingest(){ await run('ingest', async()=>{
  ElMessage.info('开始抽取，扫描件将逐页 OCR 识别，请稍候…')
  const fd=new FormData(); fd.append('file',contractFile.value)
  if(supplier.value) fd.append('supplier',supplier.value)
  if(contractDate.value) fd.append('contractDate',contractDate.value)
  if(presetCategory.value) fd.append('presetCategory',presetCategory.value)
  ingestResult.value=await requestForm('/api/pm/kb/ingests',fd)
  await loadIngests()
  ElMessage.success(`抽取完成：共${ingestResult.value.total_rows}行${presetCategory.value?`，整批归「${presetCategory.value}」`:''}，核对差异预览后发布`)
  if(ingestResult.value.ontologyUpdate?.updated)
    ElMessage.success(`「${ingestResult.value.ontologyUpdate.category}」本体已自动更新：+识别词${ingestResult.value.ontologyUpdate.addedKeywords?.length||0} +属性${ingestResult.value.ontologyUpdate.addedAttributes?.length||0}`)
  if(ingestResult.value.ontologyDrafts?.length)
    ElMessage.warning(`新品类本体草稿待确认：${ingestResult.value.ontologyDrafts.map(d=>d.category).join('、')}，去物料本体确认启用`)
},'抽取失败') }
const excludedCount=computed(()=>ingestResult.value?.rows?.filter(r=>r.excluded).length||0)
const publishableCount=computed(()=>ingestResult.value?.rows?.filter(r=>!r.excluded&&['NEW_ITEM','NEW_PRICE','CONFLICT'].includes(r.classify)).length||0)
async function applyExclude(rowIds, excluded, msg){ await run('exclude', async()=>{
  ingestResult.value=await request('POST',`/api/pm/kb/ingests/${ingestResult.value.id}/rows/exclude`,
    {rowIds, excluded, reason: excluded?'人工排除不入库':null})
  ElMessage.success(msg)
},'排除设置失败') }
function toggleRow(row, excluded){ applyExclude([row.id], excluded, excluded?`已排除「${row.name}」，发布不入库`:`已恢复「${row.name}」入库`) }
function setAllExcluded(excluded){ applyExclude(ingestResult.value.rows.map(r=>r.id), excluded, excluded?'已全部排除':'已全选入库') }
async function invertExcluded(){ const ex=ingestResult.value.rows.filter(r=>!r.excluded).map(r=>r.id)
  const inc=ingestResult.value.rows.filter(r=>r.excluded).map(r=>r.id)
  await run('exclude', async()=>{
    if(ex.length) ingestResult.value=await request('POST',`/api/pm/kb/ingests/${ingestResult.value.id}/rows/exclude`,{rowIds:ex,excluded:true,reason:'反选排除'})
    if(inc.length) ingestResult.value=await request('POST',`/api/pm/kb/ingests/${ingestResult.value.id}/rows/exclude`,{rowIds:inc,excluded:false})
    ElMessage.success('已反选')
  },'反选失败') }
async function publish(){ await run('publish', async()=>{
  const r=await request('POST',`/api/pm/kb/ingests/${ingestResult.value.id}/publish`)
  ElMessage.success(`已发布 ${r.publishedRows} 行，排除不入库 ${r.excludedRows||0} 行，跳过 ${r.skippedRows} 行`)
  if(r.ontologyUpdate?.updated) ElMessage.success(`「${r.ontologyUpdate.category}」本体已按修正后品名增量更新`)
  if(r.ontologyUpdateWarning) ElMessage.warning(r.ontologyUpdateWarning)
  ingestResult.value=await request('GET',`/api/pm/kb/ingests/${ingestResult.value.id}`)
  loadStats(); loadIngests()
},'发布失败') }
async function addManual(){ await run('manual', async()=>{
  ingestResult.value=await request('POST',`/api/pm/kb/ingests/${ingestResult.value.id}/rows`,
    {...manual.value, priceExTax:Number(manual.value.priceExTax)})
  manual.value={name:'',spec:'',unit:'',priceExTax:''}
  ElMessage.success('已补录一行')
},'补录失败') }
function openEdit(row){ editRowId.value=row.id
  editForm.value={name:row.name||'',spec:row.spec_text||'',brand:row.brand||'',unit:row.unit||'',
    quantity:row.quantity!=null?Number(row.quantity):null,
    priceExTax:row.price_ex_tax!=null?Number(row.price_ex_tax):null,
    taxRate:row.tax_rate!=null?Number(row.tax_rate):0.13}
  editVisible.value=true }
async function saveEdit(){ await run('edit', async()=>{
  ingestResult.value=await request('PUT',`/api/pm/kb/ingests/${ingestResult.value.id}/rows/${editRowId.value}`,editForm.value)
  editVisible.value=false
  ElMessage.success('纠错已保存，勾稽与分类已重算，修改已留痕')
  await loadIngests()
},'纠错保存失败') }
function exportFile(){ ElMessage.info('正在生成导出文件…'); window.open(`/api/pm/projects/${projectId.value}/export`) }
</script>
