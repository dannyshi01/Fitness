/* 健身菜單庫 · 畫面與操作:渲染、表單、篩選、匯出入、登入與啟動 */
let TAB = "library";
let menuSort = false;      // 菜單頁:排序模式
let libSearch = "";
let libCat = "";                 // 動作庫目前選的部位篩選
let libTag = "";                 // 動作庫目前選的標籤篩選(空字串 = 全部)

/* ---------------- 工具 ---------------- */
const $ = s => document.querySelector(s);
const esc = s => (s||"").replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
// ---- 標籤顏色 ----
const ICO_VIDEO='<svg viewBox="0 0 24 24" aria-label="有影片"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5v5l4.5-2.5z"/></svg>';
const ICO_IMG='<svg viewBox="0 0 24 24" aria-label="有圖片"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/></svg>';
function autoColor(name){ let h=0; for(const ch of name) h=(h*31+ch.charCodeAt(0))>>>0; return PALETTE[h%PALETTE.length].key; }
// 全部標籤 = 預設標籤(依預設順序,顏色以使用者設定為準)→ 自訂標籤 → 動作上用到但沒定義的
function tagDefsAll(){
  const stored=DB.tagDefs||[]; const byName=Object.fromEntries(stored.map(d=>[d.name,d]));
  const out=[], seen=new Set();
  const add=(name,color)=>{ if(seen.has(name)) return; seen.add(name); out.push({name,color}); };
  TAGS.forEach((t,i)=>add(t, (byName[t]&&byName[t].color)||PALETTE[i%PALETTE.length].key));
  stored.forEach(d=>add(d.name,d.color));
  DB.exercises.forEach(e=>(e.tags||[]).forEach(t=>add(t,autoColor(t))));
  return out;
}
const tagCls = name => { const d=tagDefsAll().find(x=>x.name===name); return "tc-"+(d?d.color:"gray"); };
async function setTagColor(name,color){
  DB.tagDefs=DB.tagDefs||[];
  let d=DB.tagDefs.find(x=>x.name===name); const old=d&&d.color;
  if(!d){ d={id:uid(),name,color}; DB.tagDefs.push(d); } else d.color=color;
  try{ await persistTagDef(d, DB.tagDefs.indexOf(d)); writeCache(); }
  catch(err){ if(old) d.color=old; else DB.tagDefs=DB.tagDefs.filter(x=>x!==d);
    alert("標籤顏色存不進去:"+errMsg(err)+"\n\n請先在 Supabase 執行 schema.sql 最後新增的 tag_defs 段落。"); }
}
async function moveMenu(id,dir){
  const m=DB.menus.find(x=>x.id===id); if(!m) return;
  const g=m.grp||"";
  const same=DB.menus.filter(x=>(x.grp||"")===g);       // 只在同群組內移動
  const j=same.indexOf(m)+dir; if(j<0||j>=same.length) return;
  const other=same[j];
  const before=DB.menus.slice();
  const a=DB.menus.indexOf(m), b=DB.menus.indexOf(other);
  [DB.menus[a],DB.menus[b]]=[DB.menus[b],DB.menus[a]];
  render();
  try{ await persistMenuOrder(DB.menus); writeCache(); }
  catch(err){ DB.menus=before; render();
    alert("排序存不進去:"+errMsg(err)+"\n\n請先在 Supabase 執行 schema.sql 最後新增的 menus.position 欄位。"); }
}
function exById(id){ return DB.exercises.find(e=>e.id===id); }

// 組數 / 次數可自由輸入。純數字或範圍(4、4-5、6~8)會補上單位;文字(力竭、到失敗)照原樣顯示
function fmtSR(v, unit){
  v=(v||"").trim(); if(!v) return "";
  return /^[\d.\s\-~–—到至+]+$/.test(v) ? v+unit : v;
}

// 把上傳圖片壓縮成最長邊 720px 的 JPEG,避免 localStorage 爆掉
function compressImage(file, cb){
  const reader=new FileReader();
  reader.onload=()=>{
    const im=new Image();
    im.onload=()=>{
      const MAX=720; let {width:w,height:h}=im;
      if(w>h && w>MAX){ h=Math.round(h*MAX/w); w=MAX; }
      else if(h>=w && h>MAX){ w=Math.round(w*MAX/h); h=MAX; }
      const cv=document.createElement("canvas"); cv.width=w; cv.height=h;
      cv.getContext("2d").drawImage(im,0,0,w,h);
      try{ cb(cv.toDataURL("image/jpeg",0.8)); }
      catch(err){ alert("圖片處理失敗"); }
    };
    im.onerror=()=>alert("無法讀取圖片");
    im.src=reader.result;
  };
  reader.onerror=()=>alert("讀取檔案失敗");
  reader.readAsDataURL(file);
}

/* ---------------- 渲染 ---------------- */
function render(){
  document.querySelectorAll(".tabbar button").forEach(b=>b.classList.toggle("active", b.dataset.tab===TAB));
  const titles={menus:"訓練菜單", library:"動作庫", framework:"訓練框架"};
  $("#hTitle").textContent = titles[TAB];
  $("#app").innerHTML = TAB==="menus" ? renderMenus() : TAB==="framework" ? renderFramework() : renderLibrary();
  $("#fab").style.display = TAB==="framework" ? "none" : "flex";
  wire();
}

function renderFramework(){
  const cards = FRAMEWORK.map(f=>`
    <details class="card fw">
      <summary><span class="fw-zone">${esc(f.zone)}</span><span class="fw-main">${esc(f.main)}</span></summary>
      <div class="fw-body">
        <div class="fw-line"><span class="fw-k">目標肌肉</span><span>${esc(f.muscle)}</span></div>
        <div class="fw-line"><span class="fw-k">常見代償</span><span class="warn">${esc(f.comp)}</span></div>
        <div class="fw-prog">
          <div class="fw-step"><span class="fw-badge reg">退階</span><span>${esc(f.regress)}</span></div>
          <div class="fw-step"><span class="fw-badge base">原始</span><span>${esc(f.base)}</span></div>
          <div class="fw-step"><span class="fw-badge adv">進階</span><span>${esc(f.advance)}</span></div>
        </div>
      </div>
    </details>`).join("");
  return `<div class="fw-intro">依身體區域的動作框架:每一區從「原始」動作做起,做穩了往「進階」推,卡關就退回「退階」。點各區域展開查看。</div>${cards}`;
}

function menuCard(m){
  const items = m.items.map(it=>{
    const ex = exById(it.exId);
    if(!ex) return "";
    const detail = [fmtSR(it.sets,"組"), fmtSR(it.reps,"下"), it.weight].filter(Boolean).join(" × ");
    return `<div class="day-item"><span class="n">${esc(ex.name)}</span><span class="d">${esc(detail)}</span></div>`;
  }).join("");
  return `<div class="card">
    <div class="row">
      <div><strong style="font-size:16px">${esc(m.name)}</strong>
        <div class="tagline">${m.items.length} 個動作${m.notes?" · "+esc(m.notes):""}</div></div>
      <div class="spacer"></div>
      ${menuSort?`<button class="btn sm" data-mvmenu="${m.id}" data-dir="-1" aria-label="上移">↑</button><button class="btn sm" data-mvmenu="${m.id}" data-dir="1" aria-label="下移" style="margin-left:6px">↓</button>`
        :`<button class="btn sm" data-editmenu="${m.id}">編輯</button>`}
    </div>
    <div class="divide"></div>
    ${items || '<div class="muted small">尚未加入動作</div>'}
  </div>`;
}
const menuGroups = () => [...new Set(DB.menus.map(m=>m.grp||"").filter(Boolean))];

function renderMenus(){
  if(!DB.menus.length){
    return `<div class="empty">還沒有菜單<br><span class="small">點右下角 ＋ 建立一個訓練日課表</span></div>`;
  }
  const groups = menuGroups();
  const sortBar = DB.menus.length>1
    ? `<div class="row" style="margin-bottom:10px"><div class="hint">${menuSort?"用 ↑ ↓ 調整順序(群組內移動)":""}</div><div class="spacer"></div><button class="btn ${menuSort?'primary':'ghost'} sm" id="sortToggle">${menuSort?"完成":"排序"}</button></div>` : "";
  if(!groups.length) return sortBar + DB.menus.map(menuCard).join("");     // 沒用群組時維持原樣
  const sections = [...groups, ""].map(g=>{
    const list = DB.menus.filter(m=>(m.grp||"")===g);
    if(!list.length) return "";
    return `<details class="grp" open>
      <summary><span class="grp-name">${g?esc(g):"未分組"}</span>
        ${g?`<button class="btn ghost sm" data-editgrp="${esc(g)}" style="margin-left:auto">編輯群組</button>`:""}
        <span class="grp-count" ${g?'style="margin-left:6px"':""}>${list.length}</span></summary>
      <div class="grp-body">${list.map(menuCard).join("")}</div>
    </details>`;
  }).join("");
  return sortBar + sections;
}

// 一列動作(可點擊 → 開啟詳情)
function exRow(e){
  const thumb = e.imageData ? `<img class="thumb" src="${e.imageData}" alt="">` : "";
  // 點標籤 = 用這個標籤篩選(data-tagf);再點一次取消
  const tags = (e.tags||[]).map(t=>`<span class="tag-chip ${tagCls(t)} tap${libTag===t?' active':''}" data-tagf="${esc(t)}">${esc(t)}</span>`).join("");
  const nVid=(e.videos||[]).length;
  const meta = [e.equip, nVid>1 ? `${nVid} 支影片` : (nVid||e.sourceUrl) ? "有影片" : (e.source||""), e.notes?"有筆記":""].filter(Boolean).join(" · ");
  return `<div class="ex-row" data-viewex="${e.id}">
    ${thumb}
    <div style="flex:1; min-width:0">
      <div class="ex-name">${esc(e.name)}</div>
      ${tags?`<div class="chips" style="margin-top:3px">${tags}</div>`:""}
      ${meta?`<div class="ex-meta">${esc(meta)}</div>`:""}
    </div>
    ${(nVid||e.sourceUrl||e.imageData)?`<span class="mi-ic">${(nVid||e.sourceUrl)?ICO_VIDEO:""}${e.imageData?ICO_IMG:""}</span>`:""}
    <span class="chev">›</span>
  </div>`;
}

function renderLibrary(){
  const searchBox = `<input id="libSearch" placeholder="搜尋動作…" value="${esc(libSearch)}" style="margin-bottom:12px">`;

  // 兩層篩選:第一層「部位」、第二層「標籤」,可單選也可一起用;各自的數字是套用另一層之後的動作數
  const hasTag=(e,t)=>(e.tags||[]).includes(t);
  const byTag = libTag ? DB.exercises.filter(e=>hasTag(e,libTag)) : DB.exercises;          // 只套標籤 → 算部位數
  const byCatOnly = libCat ? DB.exercises.filter(e=>e.cats.includes(libCat)) : DB.exercises; // 只套部位 → 算標籤數
  const catCount={}; byTag.forEach(e=>e.cats.forEach(c=>{ catCount[c]=(catCount[c]||0)+1; }));
  const tagCount={}; byCatOnly.forEach(e=>(e.tags||[]).forEach(t=>{ tagCount[t]=(tagCount[t]||0)+1; }));
  const allTags={}; DB.exercises.forEach(e=>(e.tags||[]).forEach(t=>{ allTags[t]=1; }));
  if(libTag && !allTags[libTag]) libTag="";              // 這個標籤已經沒有動作在用,自動取消篩選
  const catList=[...CAT_ORDER, ...Object.keys(catCount).filter(c=>!CAT_ORDER.includes(c))].filter(c=>catCount[c]||libCat===c);
  const tagList=tagDefsAll().map(d=>d.name).filter(t=>tagCount[t]||libTag===t);
  const catBar = `<div class="pk-flabel">部位</div><div class="filters" id="catBar"><button class="fchip ${!libCat?'on':''}" data-libcat="">全部部位</button>${
      catList.map(c=>`<button class="fchip ${libCat===c?'on':''}" data-libcat="${esc(c)}">${esc(c)} ${catCount[c]||0}</button>`).join("")}</div>`;
  const tagBar = tagList.length
    ? `<div class="pk-flabel">標籤</div><div class="filters" id="tagBar"><button class="fchip ${!libTag?'on':''}" data-libtag="">全部標籤</button>${
        tagList.map(t=>`<button class="fchip tagsel ${tagCls(t)} ${libTag===t?'on':''}" data-libtag="${esc(t)}">${esc(t)} ${tagCount[t]||0}</button>`).join("")}</div>`
    : "";
  const filterBars = catBar + tagBar;
  const pool = DB.exercises.filter(e=>(!libCat||e.cats.includes(libCat)) && (!libTag||hasTag(e,libTag)));
  const filtering = !!(libCat||libTag);
  const fdesc = [libCat?`部位「${esc(libCat)}」`:"", libTag?`標籤「${esc(libTag)}」`:""].filter(Boolean).join(" + ");

  // 搜尋模式:跨分類平鋪結果(同時套用標籤篩選)
  if(libSearch.trim()){
    const q=libSearch.trim().toLowerCase();
    const hits=pool.filter(e=>e.name.toLowerCase().includes(q)||(e.notes||"").toLowerCase().includes(q))
      .sort((a,b)=>b.createdAt-a.createdAt);
    const rows = hits.length ? hits.map(exRow).join("")
      : `<div class="empty">找不到「${esc(libSearch)}」${filtering?`(${fdesc})`:""}</div>`;
    return `${searchBox}${filterBars}<div class="hint" style="margin:2px 2px 10px">搜尋結果 ${hits.length} 筆${filtering?`・${fdesc}`:""}</div><div class="card" style="padding:2px 12px">${rows}</div>`;
  }

  // 分組收合模式(有選標籤時,各肌群自動展開,直接看到結果)
  const byCat={};
  pool.forEach(e=>{ const k=libCat || (CAT_ORDER.includes(e.cats[0])?e.cats[0]:"其他"); (byCat[k]=byCat[k]||[]).push(e); });
  const order=[...CAT_ORDER,...Object.keys(byCat).filter(c=>!CAT_ORDER.includes(c)),"其他"].filter((c,i,a)=>a.indexOf(c)===i);
  const groups = order.filter(c=>byCat[c]&&byCat[c].length).map(c=>{
    const rows = byCat[c].sort((a,b)=>b.createdAt-a.createdAt).map(exRow).join("");
    return `<details class="card grp"${filtering?' open':''}>
      <summary><span class="grp-name">${esc(c)}</span>
        <span class="grp-count">${byCat[c].length}</span></summary>
      <div class="grp-body">${rows}</div>
    </details>`;
  }).join("");

  const hint = filtering
    ? `${fdesc}共 ${pool.length} 個動作 · 點「全部」或再點一次可取消`
    : `共 ${DB.exercises.length} 個動作 · 點分類展開 · 可依部位與標籤篩選 · 點右下 ＋ 新增`;
  return `${searchBox}${filterBars}
    <div class="hint" style="margin:2px 2px 12px">${hint}</div>
    ${groups || '<div class="empty">還沒有動作,點右下 ＋ 新增</div>'}`;
}

/* ---------------- 事件綁定 ---------------- */
function wire(){
  const s=$("#libSearch"); if(s){ s.oninput=e=>{ libSearch=e.target.value; const pos=s.selectionStart;
    render(); const ns=$("#libSearch"); if(ns){ns.focus(); ns.setSelectionRange(pos,pos);} }; }
  document.querySelectorAll("[data-viewex]").forEach(b=>b.onclick=()=>openExerciseView(b.dataset.viewex));
  if($("#sortToggle")) $("#sortToggle").onclick=()=>{ menuSort=!menuSort; render(); };
  document.querySelectorAll("[data-mvmenu]").forEach(b=>b.onclick=()=>moveMenu(b.dataset.mvmenu,+b.dataset.dir));
  document.querySelectorAll("[data-editmenu]").forEach(b=>b.onclick=()=>openMenuForm(b.dataset.editmenu));
  document.querySelectorAll("[data-editgrp]").forEach(b=>b.onclick=async ev=>{
    ev.preventDefault(); ev.stopPropagation();           // 按鈕在 summary 裡,不要順便收合
    const from=b.dataset.editgrp;
    const to=prompt("群組名稱(留空 = 取消分組,這個群組內的菜單會變成「未分組」)", from);
    if(to===null) return;
    const name=to.trim(); if(name===from) return;
    try{
      await renameMenuGroup(from,name);
      DB.menus.forEach(m=>{ if((m.grp||"")===from) m.grp=name; });
      writeCache(); render();
    }catch(err){ alert("更新失敗:"+errMsg(err)); }
  });
  // 標籤篩選列
  document.querySelectorAll("[data-libcat]").forEach(b=>b.onclick=()=>{ libCat=(libCat===b.dataset.libcat)?"":b.dataset.libcat; render(); });
  document.querySelectorAll("[data-libtag]").forEach(b=>b.onclick=()=>{ libTag=b.dataset.libtag; render(); });
  // 直接點動作列上的標籤:篩選(再點一次取消),不會打開詳情
  document.querySelectorAll("[data-tagf]").forEach(b=>b.onclick=ev=>{
    ev.stopPropagation();
    libTag = (libTag===b.dataset.tagf) ? "" : b.dataset.tagf;
    render();
  });
}

/* ---------------- Sheet 控制 ---------------- */
function openSheet(html){ $("#sheet").innerHTML=html; $("#overlay").classList.add("open"); }
function closeSheet(){ $("#overlay").classList.remove("open"); }
$("#overlay").addEventListener("click",e=>{ if(e.target.id==="overlay") closeSheet(); });

/* ---------------- 動作詳情(檢視) ---------------- */
function openExerciseView(id){
  const e=exById(id); if(!e) return;
  const cats=e.cats.map(c=>`<span class="chip">${esc(c)}</span>`).join("");
  const tags=(e.tags||[]).map(t=>`<span class="tag-chip ${tagCls(t)} tap" data-tagf="${esc(t)}">${esc(t)}</span>`).join("");
  const eq=e.equip?`<span class="chip eq">${esc(e.equip)}</span>`:"";
  const img=e.imageData?`<img class="v-img" src="${e.imageData}" alt="">`:"";
  const vlist=(e.videos||[]).filter(v=>v.url);
  const vid=vlist.length ? `<div class="v-vids">${vlist.map((v,i)=>
    `<div><video class="v-vid" src="${v.url}" controls playsinline preload="metadata"></video>${vlist.length>1?`<div class="v-vcap">影片 ${i+1} / ${vlist.length}</div>`:""}</div>`).join("")}</div>` : "";
  const video=e.sourceUrl
    ? `<a class="btn primary v-video" href="${esc(e.sourceUrl)}" target="_blank" rel="noopener">開啟${e.source==="YouTube"?" YouTube":e.source==="IG"?" IG":""}影片 / 來源</a>`
    : (e.source?`<div class="v-src muted small">來源:${esc(e.source)}</div>`:"");
  openSheet(`
    <div class="sheethead"><button class="btn ghost sm" id="cxx">← 返回</button><h3>${esc(e.name)}</h3></div>
    <div class="chips" style="margin:2px 0 12px">${cats}${eq}${tags}</div>
    ${vid}${img&&vid?'<div style="height:10px"></div>':''}${img}
    ${video?`<div style="margin:${img?'12px':'0'} 0 4px">${video}</div>`:""}
    ${e.notes?`<div class="v-notes"><div class="v-notes-h"><span>動作說明 / 教練提示</span><button type="button" class="btn ghost sm copybtn" id="copyNotes">複製</button></div>${esc(e.notes).replace(/\n/g,"<br>")}</div>`:'<div class="muted small" style="margin-top:10px">尚無說明,點下方「編輯」補上重點或影片連結。</div>'}
    <div class="row" style="margin-top:20px; gap:8px">
      <button class="btn danger sm" id="vDel">刪除</button>
      <div class="spacer"></div>
      <button class="btn" id="vEdit" style="padding:9px 18px">編輯</button>
    </div>
  `);
  $("#cxx").onclick=closeSheet;
  document.querySelectorAll("#sheet [data-tagf]").forEach(b=>b.onclick=()=>{   // 詳情裡點標籤 → 回動作庫並套用篩選
    closeSheet(); TAB="library"; libSearch=""; libTag=b.dataset.tagf; render(); $("#app").scrollTop=0;
  });
  if($("#copyNotes")) $("#copyNotes").onclick=async ()=>{
    const btn=$("#copyNotes"), text=e.notes||"";
    let done=false;
    try{ await navigator.clipboard.writeText(text); done=true; }catch(_){}
    if(!done){                                   // 舊瀏覽器 / 非 https:改用選取後複製
      const ta=document.createElement("textarea"); ta.value=text; ta.style.cssText="position:fixed;opacity:0;";
      document.body.appendChild(ta); ta.select(); try{ done=document.execCommand("copy"); }catch(_){} ta.remove();
    }
    btn.textContent=done?"已複製 ✓":"複製失敗"; setTimeout(()=>{ if($("#copyNotes")) $("#copyNotes").textContent="複製"; },1500);
  };
  $("#vEdit").onclick=()=>openExerciseForm(id);
  $("#vDel").onclick=()=>deleteExercise(id);
}

async function deleteExercise(id){
  const e=exById(id); if(!e) return;
  if(!confirm("確定刪除「"+e.name+"」?")) return;
  try{
    await removeExercise(e);
    DB.exercises=DB.exercises.filter(x=>x.id!==id);
    DB.menus.forEach(m=>m.items=m.items.filter(it=>it.exId!==id));
    writeCache(); closeSheet(); render();
  }catch(err){ alert("刪除失敗:"+errMsg(err)); }
}

/* ---------------- 動作表單 ---------------- */
function openExerciseForm(id, onDone){   // onDone(新動作id|null):從菜單裡新增動作時,儲存 / 返回後接回菜單
  const e = id? exById(id) : {name:"",cats:[],tags:[],equip:"",source:"",sourceUrl:"",notes:""};
  const eTags = e.tags||[];
  const catBtns = CATS.map(c=>`<button type="button" class="fchip ${e.cats.includes(c)?'on':''}" data-tc="${c}">${c}</button>`).join("");
  const eqOpts = ['<option value="">器材(選填)</option>',...EQUIP.map(x=>`<option ${e.equip===x?'selected':''}>${x}</option>`)].join("");
  const srcOpts = ['<option value="">來源(選填)</option>',...SOURCES.map(x=>`<option ${e.source===x?'selected':''}>${x}</option>`)].join("");
  openSheet(`
    <div class="sheethead"><button class="btn ghost sm" id="cxx">← 返回</button><h3>${id?'編輯動作':'新增動作'}</h3></div>
    <label>動作名稱 *</label>
    <input id="fName" value="${esc(e.name)}" placeholder="例:保加利亞分腿蹲" autofocus>
    <label>部位分類(肌群)<span class="muted">(可多選,先選一個也行)</span></label>
    <div class="filters" id="catPick" style="flex-wrap:wrap; overflow:visible">${catBtns}</div>
    <label>特色標籤 <span class="muted">(選填,可多選)</span></label>
    <div class="filters" id="tagPick" style="flex-wrap:wrap; overflow:visible"></div>
    <details id="tagMgr" style="margin-bottom:10px"><summary class="small" style="cursor:pointer; color:var(--muted)">新增標籤 / 調整標籤顏色</summary>
      <div id="tagEdit"></div>
    </details>
    <div class="row" style="gap:8px">
      <div style="flex:1"><label>器材</label><select id="fEquip">${eqOpts}</select></div>
      <div style="flex:1"><label>來源</label><select id="fSource">${srcOpts}</select></div>
    </div>
    <label>來源連結 <span class="muted">(IG / YouTube 網址,選填)</span></label>
    <input id="fUrl" value="${esc(e.sourceUrl)}" placeholder="https://www.instagram.com/…" inputmode="url">
    <label>筆記 / 教練提示</label>
    <textarea id="fNotes" placeholder="例:膝蓋不超過腳尖、核心收緊…">${esc(e.notes)}</textarea>
    <label>動作示範圖片 <span class="muted">(選填,可拍照或截圖)</span></label>
    <div class="imgrow">
      <button type="button" class="btn sm" id="pickImg">選擇圖片</button>
      <button type="button" class="btn ghost sm" id="clrImg" style="${e.imageData?'':'display:none'}">移除</button>
    </div>
    <img id="imgPrev" class="imgprev" src="${e.imageData||''}" style="${e.imageData?'':'display:none'}">
    <input type="file" id="fImgFile" accept="image/*" style="display:none">
    <label>示範影片 <span class="muted">(選填,可多支,每支上限 ${MAX_VIDEO_MB}MB,最多 ${MAX_VIDEOS} 支)</span></label>
    <div id="vidList"></div>
    <div class="imgrow">
      <button type="button" class="btn sm" id="pickVid">加入影片</button>
    </div>
    <input type="file" id="fVidFile" accept="video/*" multiple style="display:none">
    <div class="row" style="margin-top:18px; gap:8px">
      ${id?`<button class="btn danger sm" id="delEx">刪除</button>`:""}
      <div class="spacer"></div>
      <button class="btn primary" id="saveEx" style="padding:11px 20px">儲存</button>
    </div>
  `);
  let sel = [...e.cats];
  let selTags = [...eTags];
  let img = e.imageData || "";
  document.querySelectorAll("#catPick [data-tc]").forEach(b=>b.onclick=()=>{
    const c=b.dataset.tc; if(sel.includes(c)) sel=sel.filter(x=>x!==c); else sel.push(c);
    b.classList.toggle("on");
  });
  let newTagColor=PALETTE[0].key;
  const swatches=(cur,attr)=>`<div class="swatches">${PALETTE.map(c=>`<button type="button" class="sw tc-${c.key} ${cur===c.key?'on':''}" ${attr}="${c.key}" aria-label="${c.name}"></button>`).join("")}</div>`;
  function drawTags(){
    const defs=tagDefsAll();
    selTags.forEach(t=>{ if(!defs.find(d=>d.name===t)) defs.push({name:t,color:autoColor(t)}); });
    $("#tagPick").innerHTML=defs.map(d=>`<button type="button" class="fchip tagsel tc-${d.color} ${selTags.includes(d.name)?'on':''}" data-tg="${esc(d.name)}">${esc(d.name)}</button>`).join("");
    $("#tagEdit").innerHTML=`<div class="tagedit"><div class="hint">新增標籤</div>
        <div class="row" style="gap:8px"><input id="ntName" placeholder="標籤名稱" maxlength="12" style="flex:1"><button type="button" class="btn sm" id="ntAdd">新增</button></div>
        ${swatches(newTagColor,"data-nc")}</div>`+
      defs.map(d=>`<div class="tagedit"><span class="tag-chip tc-${d.color}">${esc(d.name)}</span>${swatches(d.color,'data-tcc="'+esc(d.name)+'" data-c')}</div>`).join("");
    document.querySelectorAll("#tagPick [data-tg]").forEach(b=>b.onclick=()=>{
      const t=b.dataset.tg; if(selTags.includes(t)) selTags=selTags.filter(x=>x!==t); else selTags.push(t);
      b.classList.toggle("on");
    });
    document.querySelectorAll("[data-nc]").forEach(b=>b.onclick=()=>{ newTagColor=b.dataset.nc; const v=$("#ntName").value; drawTags(); $("#ntName").value=v; });
    $("#ntAdd").onclick=async ()=>{
      const name=$("#ntName").value.trim(); if(!name) return;
      if(!tagDefsAll().find(d=>d.name===name)) await setTagColor(name,newTagColor);
      if(!selTags.includes(name)) selTags.push(name);
      drawTags();
    };
    document.querySelectorAll("[data-tcc]").forEach(b=>b.onclick=async ()=>{ await setTagColor(b.dataset.tcc,b.dataset.c); drawTags(); render(); });
  }
  drawTags();
  $("#pickImg").onclick=()=>$("#fImgFile").click();
  $("#clrImg").onclick=()=>{ img=""; $("#imgPrev").style.display="none"; $("#clrImg").style.display="none"; };
  $("#fImgFile").onchange=ev=>{
    const f=ev.target.files[0]; if(!f) return;
    compressImage(f, dataUrl=>{ img=dataUrl;
      $("#imgPrev").src=dataUrl; $("#imgPrev").style.display="block"; $("#clrImg").style.display="inline-flex"; });
    ev.target.value="";
  };
  // 影片:keep = 已上傳、要保留的路徑;added = 這次新選、儲存時才上傳的檔案
  const origVideos = (e.videos||[]).map(v=>v.path);
  let keep = [...origVideos];
  let added = [];
  let vidTouched = false;
  function vidRefresh(){
    const rows = [
      ...keep.map((p,i)=>`<div class="vrow"><span>影片 ${i+1}(已上傳)</span><button type="button" class="btn ghost sm" data-vold="${esc(p)}">移除</button></div>`),
      ...added.map((f,i)=>`<div class="vrow"><span>${esc(f.name)}(${(f.size/1048576).toFixed(1)}MB,儲存後上傳)</span><button type="button" class="btn ghost sm" data-vnew="${i}">移除</button></div>`),
    ].join("");
    $("#vidList").innerHTML = rows || '<div class="hint">還沒有影片</div>';
    document.querySelectorAll("[data-vold]").forEach(b=>b.onclick=()=>{ keep=keep.filter(x=>x!==b.dataset.vold); vidTouched=true; vidRefresh(); });
    document.querySelectorAll("[data-vnew]").forEach(b=>b.onclick=()=>{ added.splice(+b.dataset.vnew,1); vidRefresh(); });
    $("#pickVid").disabled = keep.length + added.length >= MAX_VIDEOS;
  }
  vidRefresh();
  $("#pickVid").onclick=()=>$("#fVidFile").click();
  $("#fVidFile").onchange=ev=>{
    const files=[...ev.target.files]; ev.target.value="";
    const rejected=[];
    for(const f of files){
      if(keep.length + added.length >= MAX_VIDEOS){ rejected.push(`${f.name}(已達 ${MAX_VIDEOS} 支上限)`); continue; }
      if(f.size > MAX_VIDEO_MB*1048576){ rejected.push(`${f.name}(${(f.size/1048576).toFixed(0)}MB,超過 ${MAX_VIDEO_MB}MB)`); continue; }
      added.push(f);
    }
    if(rejected.length) alert("以下影片沒有加入:\n"+rejected.join("\n")+"\n\n太大的影片請先剪短或降低畫質。");
    vidRefresh();
  };
  $("#cxx").onclick=()=>{ if(onDone) onDone(null); else if(id) openExerciseView(id); else closeSheet(); };   // 編輯中返回 = 回到該動作的詳情
  if(id) $("#delEx").onclick=()=>deleteExercise(id);
  $("#saveEx").onclick=async ()=>{
    const name=$("#fName").value.trim();
    if(!name){ alert("請輸入動作名稱"); return; }
    const btn=$("#saveEx"); btn.disabled=true; btn.textContent=added.length ? `上傳影片 0/${added.length}…` : "儲存中…";
    const base = id ? {...exById(id)} : { id:uid(), createdAt:Date.now(), imagePath:"", imageData:"", videoUrl:"", videos:[] };
    const ex = { ...base, name, cats:sel, tags:selTags, equip:$("#fEquip").value, source:$("#fSource").value,
      sourceUrl:$("#fUrl").value.trim(), notes:$("#fNotes").value.trim() };
    const vids = (added.length || vidTouched)
      ? { keep, add:added, onProgress:(i,n)=>{ btn.textContent=`上傳影片 ${i}/${n}…`; } } : undefined;
    try{
      await persistExercise(ex, img, vids);
      delete ex.videosDirty;
      if(id) Object.assign(exById(id), ex); else DB.exercises.push(ex);
      writeCache(); render();
      if(onDone) onDone(ex.id); else closeSheet();
    }catch(err){
      alert("儲存失敗:"+errMsg(err));
      btn.disabled=false; btn.textContent="儲存";
    }
  };
}

/* ---------------- 菜單表單 ---------------- */
function openMenuForm(id){
  const orig = id ? DB.menus.find(x=>x.id===id) : null;
  const m = orig ? {...orig} : {name:"",notes:"",grp:"",items:[]};   // 複製一份編輯,取消就不會動到原資料
  let items = JSON.parse(JSON.stringify(m.items)).map(it=>({ ...it, id: it.id || uid() }));
  function draw(){
    const rows = items.map((it,i)=>{
      const ex=exById(it.exId); if(!ex) return "";
      return `<div class="mi">
        <div class="mi-top"><div class="nm">${esc(ex.name)}</div>
          <button class="btn ghost sm" data-up="${i}" aria-label="上移" ${i===0?"disabled":""}>↑</button>
          <button class="btn ghost sm" data-dn="${i}" aria-label="下移" ${i===items.length-1?"disabled":""}>↓</button>
          <button class="btn ghost sm" data-rm="${i}">✕</button></div>
        <div class="mi-in">
          <label>組數<input data-f="sets" data-i="${i}" value="${esc(it.sets||"")}" placeholder="4-5" maxlength="20" autocomplete="off"></label>
          <label>次數<input data-f="reps" data-i="${i}" value="${esc(it.reps||"")}" placeholder="6-8" maxlength="20" autocomplete="off"></label>
          <label>重量 / RPE<input data-f="weight" data-i="${i}" value="${esc(it.weight||"")}" placeholder="60-70kg / RPE 8" maxlength="30" autocomplete="off"></label>
        </div>
      </div>`;
    }).join("");
    openSheet(`
      <div class="sheethead"><button class="btn ghost sm" id="cxx">← 返回</button><h3>${id?'編輯菜單':'新增菜單'}</h3></div>
      <label>菜單名稱 *</label>
      <input id="mName" value="${esc(m.name)}" placeholder="例:週一 · 推日(胸肩三頭)">
      <label>群組 <span class="muted">(選填,例:增肌期、週課表;可輸入新群組)</span></label>
      <input id="mGrp" list="grpList" value="${esc(m.grp||"")}" placeholder="不分組" maxlength="30" autocomplete="off">
      <datalist id="grpList">${menuGroups().map(g=>`<option value="${esc(g)}">`).join("")}</datalist>
      <label>備註</label>
      <input id="mNotes" value="${esc(m.notes)}" placeholder="例:每組間休息 90 秒">
      <label style="margin-top:16px">動作清單</label>
      <div class="hint" style="margin:-2px 0 8px">組數、次數、重量都可填數字、範圍(例:4-5、60-70kg)或文字(例:力竭、RPE 8)</div>
      <div>${rows||'<div class="muted small" style="padding:6px 0">還沒加入動作</div>'}</div>
      <div class="row" style="gap:8px; margin-top:8px">
        <button class="btn" id="addItem" style="flex:1">＋ 從動作庫加入</button>
        <button class="btn" id="newItem" style="flex:1">＋ 新增動作</button>
      </div>
      <div class="row" style="margin-top:18px; gap:8px">
        ${id?`<button class="btn danger sm" id="delMenu">刪除</button>`:""}
        <div class="spacer"></div>
        <button class="btn primary" id="saveMenu" style="padding:11px 20px">儲存菜單</button>
      </div>
    `);
    function sync(){ m.name=$("#mName").value; m.notes=$("#mNotes").value; m.grp=$("#mGrp").value; }
    document.querySelectorAll("[data-f]").forEach(inp=>inp.oninput=()=>{ items[inp.dataset.i][inp.dataset.f]=inp.value; });
    const mv=(i,d)=>{ sync(); const j=i+d; if(j<0||j>=items.length) return; [items[i],items[j]]=[items[j],items[i]]; draw(); };
    document.querySelectorAll("[data-up]").forEach(b=>b.onclick=()=>mv(+b.dataset.up,-1));
    document.querySelectorAll("[data-dn]").forEach(b=>b.onclick=()=>mv(+b.dataset.dn,1));
    document.querySelectorAll("[data-rm]").forEach(b=>b.onclick=()=>{ sync(); items.splice(+b.dataset.rm,1); draw(); });
    $("#cxx").onclick=closeSheet;
    $("#newItem").onclick=()=>{ sync(); openExerciseForm(null, newId=>{    // 建好新動作後直接加進這份菜單
      if(newId && !items.find(x=>x.exId===newId)) items.push({id:uid(),exId:newId,sets:"",reps:"",weight:""});
      draw(); }); };
    $("#addItem").onclick=()=>{ sync(); openPicker(items.map(x=>x.exId), chosen=>{
      chosen.forEach(exId=>{ if(!items.find(x=>x.exId===exId)) items.push({id:uid(),exId,sets:"",reps:"",weight:""}); }); draw(); }); };
    if(id) $("#delMenu").onclick=async ()=>{
      if(!confirm("確定刪除這個菜單?")) return;
      try{ await removeMenu(id); DB.menus=DB.menus.filter(x=>x.id!==id); writeCache(); closeSheet(); render(); }
      catch(err){ alert("刪除失敗:"+errMsg(err)); }
    };
    $("#saveMenu").onclick=async ()=>{
      const name=$("#mName").value.trim(); if(!name){ alert("請輸入菜單名稱"); return; }
      const notes=$("#mNotes").value.trim(), grp=$("#mGrp").value.trim();
      const btn=$("#saveMenu"); btn.disabled=true; btn.textContent="儲存中…";
      const menu = orig ? { ...orig, name, notes, grp, items } : { id:uid(), name, notes, grp, items, createdAt:Date.now(), position:DB.menus.length };
      try{
        await persistMenu(menu);
        if(orig) Object.assign(orig, menu); else DB.menus.push(menu);
        writeCache(); closeSheet(); render();
      }catch(err){
        alert("儲存失敗:"+errMsg(err));
        btn.disabled=false; btn.textContent="儲存菜單";
      }
    };
  }
  draw();
}

/* ---------------- 動作選擇器 ---------------- */
function openPicker(already, cb){
  let picked = new Set();
  let q="", fCat="", fTag="";
  function draw(){
    let list=DB.exercises.slice().sort((a,b)=>b.createdAt-a.createdAt);
    if(fCat) list=list.filter(e=>e.cats.includes(fCat));
    if(fTag) list=list.filter(e=>(e.tags||[]).includes(fTag));
    if(q) list=list.filter(e=>e.name.toLowerCase().includes(q.toLowerCase())||(e.notes||"").toLowerCase().includes(q.toLowerCase()));

    // 只顯示實際有動作的肌群 / 標籤
    const usedCats=CATS.filter(c=>DB.exercises.some(e=>e.cats.includes(c)));
    const usedTags=tagDefsAll().map(d=>d.name).filter(t=>DB.exercises.some(e=>(e.tags||[]).includes(t)));
    const catChips=[`<button class="fchip ${!fCat?'on':''}" data-fc="">全部部位</button>`,
      ...usedCats.map(c=>`<button class="fchip ${fCat===c?'on':''}" data-fc="${c}">${c}</button>`)].join("");
    const tagChips=[`<button class="fchip ${!fTag?'on':''}" data-ft="">全部標籤</button>`,
      ...usedTags.map(t=>`<button class="fchip tagsel ${tagCls(t)} ${fTag===t?'on':''}" data-ft="${t}">${t}</button>`)].join("");

    const rows=list.map(e=>{
      const inMenu=already.includes(e.id);
      const tags=(e.tags||[]).map(t=>`<span class="tag-chip ${tagCls(t)}">${esc(t)}</span>`).join("");
      return `<label class="pick">
        <input type="checkbox" data-p="${e.id}" ${picked.has(e.id)?'checked':''} ${inMenu?'disabled':''}>
        <div style="flex:1; min-width:0"><div class="ex-name">${esc(e.name)} ${inMenu?'<span class="badge">已在菜單</span>':''}</div>
          <div class="chips">${e.cats.map(c=>`<span class="chip">${esc(c)}</span>`).join("")}${tags}</div></div>
      </label>`;
    }).join("") || '<div class="empty small">沒有符合的動作,換個篩選或先去動作庫新增</div>';

    openSheet(`
      <div class="sheethead"><button class="btn ghost sm" id="pclose">← 返回</button><h3>選擇動作</h3></div>
      <input id="pq" placeholder="搜尋動作名稱 / 筆記…" value="${esc(q)}" style="margin-bottom:10px">
      <div class="pk-flabel">部位</div>
      <div class="filters">${catChips}</div>
      <div class="pk-flabel">特色標籤</div>
      <div class="filters">${tagChips}</div>
      <div class="hint" style="margin:2px 2px 8px">符合 ${list.length} 個動作</div>
      <div>${rows}</div>
      <button class="btn primary" id="pdone" style="position:sticky; bottom:0; width:100%; margin-top:14px; padding:13px">加入所選 (${picked.size})</button>
    `);
    const pq=$("#pq");
    pq.oninput=e=>{ q=e.target.value; const pos=pq.selectionStart; draw();
      const np=$("#pq"); if(np){ np.focus(); np.setSelectionRange(pos,pos); } };
    document.querySelectorAll("[data-fc]").forEach(b=>b.onclick=()=>{ fCat=b.dataset.fc; draw(); });
    document.querySelectorAll("[data-ft]").forEach(b=>b.onclick=()=>{ fTag=b.dataset.ft; draw(); });
    document.querySelectorAll("[data-p]").forEach(cb2=>cb2.onchange=()=>{
      if(cb2.checked) picked.add(cb2.dataset.p); else picked.delete(cb2.dataset.p);
      $("#pdone").textContent=`加入所選 (${picked.size})`;
    });
    $("#pclose").onclick=()=>cb([]);
    $("#pdone").onclick=()=>{ cb([...picked]); };
  }
  draw();
}

/* ---------------- FAB ---------------- */
$("#fab").onclick=()=>{ if(TAB==="menus") openMenuForm(null); else openExerciseForm(null); };

/* ---------------- Tab 切換 ---------------- */
document.querySelectorAll(".tabbar button").forEach(b=>b.onclick=()=>{ TAB=b.dataset.tab; render(); });

/* ---------------- 匯出 / 匯入 ---------------- */
async function urlToDataUrl(url){
  const blob=await (await fetch(url)).blob();
  return await new Promise((ok,fail)=>{ const r=new FileReader(); r.onload=()=>ok(r.result); r.onerror=fail; r.readAsDataURL(blob); });
}
// 備份檔把圖片轉回 base64 內嵌,這樣備份才是完整的
$("#btnExport").onclick=async ()=>{
  const btn=$("#btnExport"); btn.disabled=true; btn.textContent="匯出中…";
  try{
    const exercises=[];
    for(const e of DB.exercises){
      const c={...e};
      if(c.imageData && !c.imageData.startsWith("data:")){ try{ c.imageData=await urlToDataUrl(c.imageData); }catch(_){ c.imageData=""; } }
      exercises.push(c);
    }
    const blob=new Blob([JSON.stringify({exercises, menus:DB.menus},null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob); const a=document.createElement("a");
    a.href=url; a.download="fitness-backup-"+new Date().toISOString().slice(0,10)+".json"; a.click();
    URL.revokeObjectURL(url);
  }finally{ btn.disabled=false; btn.textContent="匯出"; }
};
$("#btnImport").onclick=()=>$("#fileInput").click();
$("#fileInput").onchange=e=>{
  const f=e.target.files[0]; if(!f) return;
  const r=new FileReader();
  r.onload=async ()=>{
    let d; try{ d=JSON.parse(r.result); }catch(err){ alert("讀取失敗"); return; }
    if(!(d.exercises&&d.menus)){ alert("檔案格式不正確"); return; }
    if(!confirm("匯入會取代雲端上現有的所有動作與菜單,確定?")) return;
    setBanner("匯入中…");
    const oldEx=DB.exercises.slice(), oldMenuIds=DB.menus.map(m=>m.id);
    try{
      await bulkInsert(normalizeLegacy(d));      // 先寫入新的,成功後才刪舊的,中途失敗不會弄丟資料
      if(oldMenuIds.length){ const x=await sb.from("menus").delete().in("id",oldMenuIds); if(x.error) throw x.error; }
      if(oldEx.length){ const x=await sb.from("exercises").delete().in("id",oldEx.map(e=>e.id)); if(x.error) throw x.error; }
      const paths=oldEx.map(e=>e.imagePath).filter(Boolean);
      if(paths.length) await sb.storage.from(BUCKET).remove(paths);
      const vpaths=oldEx.flatMap(e=>(e.videos||[]).map(v=>v.path));
      if(vpaths.length) await sb.storage.from(VIDEO_BUCKET).remove(vpaths);
      DB=await loadAll(); writeCache(); setBanner(""); render();
    }catch(err){ setBanner(""); alert("匯入失敗:"+errMsg(err)); }
  };
  r.readAsText(f); e.target.value="";
};

/* ---------------- 登入 / 同步 / 啟動 ---------------- */
function setBanner(t){ const b=$("#banner"); b.textContent=t||""; b.hidden=!t; }
function showLogin(msg){ $("#login").classList.add("open"); $("#lgErr").textContent=msg||""; }
const seededKey = () => "fitness_seeded_"+USER.id;

async function startApp(){
  const cached=readCache();
  if(cached) DB=cached;
  render();                                   // 先用上次的資料畫出來,讓畫面立刻有東西
  setBanner("同步中…");
  try{
    let data=await loadAll();
    const empty=!data.exercises.length && !data.menus.length;
    if(empty && !localStorage.getItem(seededKey())){
      setBanner("第一次登入,建立資料中…");
      await firstTimeSetup();
      data=await loadAll();
    }
    if(data.exercises.length || data.menus.length) localStorage.setItem(seededKey(),"1");
    DB=data; writeCache(); setBanner("");
  }catch(err){
    setBanner(cached ? "離線中:顯示上次的資料,暫時無法儲存" : "無法讀取雲端資料:"+errMsg(err));
  }
  render();
}

$("#loginForm").onsubmit=async ev=>{
  ev.preventDefault();
  const btn=$("#lgBtn"); btn.disabled=true; btn.textContent="登入中…"; $("#lgErr").textContent="";
  let data, error;
  try{
    if(!sb) throw new Error("雲端元件沒有載入成功,請檢查網路後重新整理頁面");
    ({data,error}=await sb.auth.signInWithPassword({ email:$("#lgEmail").value.trim(), password:$("#lgPass").value }));
  }catch(err){ error=err; }               // 任何失敗都要恢復按鈕並顯示原因,不能讓畫面卡在「登入中…」
  btn.disabled=false; btn.textContent="登入";
  if(error){ $("#lgErr").textContent="登入失敗:"+errMsg(error); return; }
  USER=data.user; $("#lgPass").value=""; $("#login").classList.remove("open");
  await startApp();
};
$("#btnLogout").onclick=async ()=>{
  if(!confirm("確定登出?")) return;
  await sb.auth.signOut({scope:"local"});      // 只登出這台裝置,不影響其他裝置
  try{ localStorage.removeItem(CACHE_KEY); }catch(e){}
  USER=null; DB={exercises:[],menus:[]}; $("#app").innerHTML=""; setBanner(""); showLogin();
};

async function boot(){
  if(!window.supabase){ showLogin("無法載入雲端元件,請檢查網路後重新整理"); return; }
  sb=window.supabase.createClient(SUPA_URL, SUPA_KEY);
  const {data}=await sb.auth.getSession();
  if(data && data.session){ USER=data.session.user; await startApp(); }
  else showLogin();
}
boot();
