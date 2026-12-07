/* 健身菜單庫 · 雲端資料層:Supabase 登入狀態、讀寫動作/菜單/圖片/影片、舊資料搬遷 */
// URL 與 publishable key 是給瀏覽器用的公開值;資料安全由資料庫的 RLS 權限規則 + 登入把關
const SUPA_URL = "https://zerymfrjnowwjdaqectk.supabase.co";
const SUPA_KEY = "sb_publishable_kqiAz5Cp_Wk3ZA3VFFttCA_VKQLc1XR";
const BUCKET = "exercise-images";
const VIDEO_BUCKET = "exercise-videos";
const MAX_VIDEO_MB = 50;                    // Supabase 免費方案單檔上限
const MAX_VIDEOS = 10;                      // 每個動作最多幾支影片
const SIGN_TTL = 21600;                     // 簽名網址有效 6 小時
const CACHE_KEY = "fitness_cache_v1";                                   // 離線時顯示用的上次資料
const LEGACY_KEYS = ["fitness_data_v3","fitness_data_v2","fitness_data_v1"]; // 舊版存在瀏覽器的資料,首次登入時搬上雲
let sb = null;
let USER = null;
let DB = { exercises: [], menus: [], tagDefs: [] };

// 一定要用 uuid:Postgres 的 id 欄位是 uuid 型別
function uid(){
  if(window.crypto && crypto.randomUUID) return crypto.randomUUID();
  const b=crypto.getRandomValues(new Uint8Array(16)); b[6]=(b[6]&15)|64; b[8]=(b[8]&63)|128;
  const h=[...b].map(x=>x.toString(16).padStart(2,"0")).join("");
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
const errMsg = err => (err && err.message) ? err.message : String(err);

const rowToEx = r => ({ id:r.id, name:r.name, cats:r.cats||[], tags:r.tags||[], equip:r.equip||"", source:r.source||"",
  sourceUrl:r.source_url||"", videoUrl:r.video_url||"", imagePath:r.image_path||"", imageData:"",
  // 影片是清單:[{path, url}],url 是載入後才補上的簽名網址。video_path(舊的單支欄位)只在讀取時當備援
  videos:((r.video_paths&&r.video_paths.length) ? r.video_paths : (r.video_path ? [r.video_path] : [])).map(p=>({path:p,url:""})),
  notes:r.notes||"",
  createdAt:Date.parse(r.created_at)||Date.now() });
// video_paths 只在有影片(或剛改過影片)時才送出,資料庫還沒加這個欄位時,一般儲存仍然正常
const exToRow = e => ({ id:e.id, name:e.name, cats:e.cats||[], tags:e.tags||[], equip:e.equip||"", source:e.source||"",
  source_url:e.sourceUrl||"", video_url:e.videoUrl||"", image_path:e.imagePath||"", notes:e.notes||"",
  ...(((e.videos&&e.videos.length)||e.videosDirty) ? { video_paths:(e.videos||[]).map(v=>v.path) } : {}),
  created_at:new Date(e.createdAt||Date.now()).toISOString(), updated_at:new Date().toISOString() });

function writeCache(){ try{ localStorage.setItem(CACHE_KEY, JSON.stringify({uid:USER.id, db:DB})); }catch(e){} }
function readCache(){ try{ const c=JSON.parse(localStorage.getItem(CACHE_KEY)||"null"); if(c&&USER&&c.uid===USER.id) return c.db; }catch(e){} return null; }

// 私有 bucket 的圖片、影片要用「有時效的簽名網址」顯示
async function signInto(list, bucket, pathKey, urlKey){
  const items=list.filter(e=>e[pathKey]);
  if(!items.length) return;
  const {data,error}=await sb.storage.from(bucket).createSignedUrls(items.map(e=>e[pathKey]),SIGN_TTL);
  if(error||!data) return;
  data.forEach(d=>{ const e=items.find(x=>x[pathKey]===d.path); if(e&&d.signedUrl) e[urlKey]=d.signedUrl; });
}
async function signVideos(list){
  const all=list.flatMap(e=>e.videos||[]);
  if(!all.length) return;
  const {data,error}=await sb.storage.from(VIDEO_BUCKET).createSignedUrls(all.map(v=>v.path),SIGN_TTL);
  if(error||!data) return;
  data.forEach(d=>{ const v=all.find(x=>x.path===d.path); if(v&&d.signedUrl) v.url=d.signedUrl; });
}
const attachMediaUrls = async list => { await signInto(list,BUCKET,"imagePath","imageData"); await signVideos(list); };

let COL={weight:false,grp:false,pos:false};   // 資料庫是否已有後加的欄位(menu_items.weight / menus.grp)
async function loadAll(){
  const [ex,me,mi]=await Promise.all([
    sb.from("exercises").select("*").order("created_at",{ascending:false}),
    sb.from("menus").select("*").order("created_at",{ascending:true}),
    sb.from("menu_items").select("*").order("position",{ascending:true}),
  ]);
  for(const r of [ex,me,mi]) if(r.error) throw r.error;
  if(mi.data.length) COL.weight='weight' in mi.data[0];
  if(me.data.length) COL.grp='grp' in me.data[0];
  const exercises=ex.data.map(rowToEx);
  if(me.data.length) COL.pos='position' in me.data[0];
  if(COL.pos) me.data.sort((a,b)=>(a.position-b.position)||(Date.parse(a.created_at)-Date.parse(b.created_at)));   // 依自訂順序;同序號再依建立時間
  const menus=me.data.map(r=>({ id:r.id, name:r.name, notes:r.notes||"", grp:r.grp||"", createdAt:Date.parse(r.created_at)||Date.now(), items:[] }));
  const byId=Object.fromEntries(menus.map(m=>[m.id,m]));
  mi.data.forEach(r=>{ const m=byId[r.menu_id]; if(m) m.items.push({ id:r.id, exId:r.exercise_id, sets:r.sets||"", reps:r.reps||"", weight:r.weight||"" }); });
  await attachMediaUrls(exercises);
  // 標籤顏色:tag_defs 表還沒建立時不影響其他功能,標籤用預設顏色
  const td=await sb.from("tag_defs").select("*").order("position",{ascending:true});
  const tagDefs=td.error?[]:td.data.map(r=>({ id:r.id, name:r.name, color:r.color||"gray" }));
  return { exercises, menus, tagDefs };
}

async function uploadImage(exId, dataUrl){
  const blob=await (await fetch(dataUrl)).blob();
  const path=`${USER.id}/${exId}-${Date.now()}-${uid().slice(0,8)}.jpg`;
  const up=await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type||"image/jpeg", upsert:false });
  if(up.error) throw up.error;
  return path;
}

async function uploadVideo(exId, file){
  const ext=((file.name||"").split(".").pop()||"mp4").toLowerCase().replace(/[^a-z0-9]/g,"")||"mp4";
  // 檔名加隨機碼:多支影片連續上傳時,不會因為同一毫秒而同名、互相覆蓋
  const path=`${USER.id}/${exId}-${Date.now()}-${uid().slice(0,8)}.${ext}`;
  const up=await sb.storage.from(VIDEO_BUCKET).upload(path, file, { contentType: file.type||"video/mp4", upsert:false });
  if(up.error) throw up.error;
  return path;
}

// img:表單裡目前的圖片。"data:..." = 新選的;空字串 = 移除;其他(簽名網址)= 沒改
// vids:undefined = 影片沒改;否則 { keep:[保留的路徑], add:[新選的 File], onProgress(已傳, 總數) }
async function persistExercise(ex, img, vids){
  const store=sb.storage.from(BUCKET);
  if(img && img.startsWith("data:")){
    const old=ex.imagePath;
    ex.imagePath=await uploadImage(ex.id, img);
    const s=await store.createSignedUrl(ex.imagePath,SIGN_TTL);
    ex.imageData=(s.data&&s.data.signedUrl)||img;
    if(old) await store.remove([old]);
  }else if(!img && ex.imagePath){
    await store.remove([ex.imagePath]); ex.imagePath=""; ex.imageData="";
  }
  const vstore=sb.storage.from(VIDEO_BUCKET);
  let removed=[]; const uploaded=[];
  if(vids){
    const before=(ex.videos||[]);
    const kept=before.filter(v=>vids.keep.includes(v.path));
    removed=before.filter(v=>!vids.keep.includes(v.path)).map(v=>v.path);
    try{
      for(const f of vids.add){
        const path=await uploadVideo(ex.id, f);
        uploaded.push(path);
        const s=await vstore.createSignedUrl(path,SIGN_TTL);
        kept.push({ path, url:(s.data&&s.data.signedUrl)||"" });
        if(vids.onProgress) vids.onProgress(uploaded.length, vids.add.length);
      }
    }catch(err){
      if(uploaded.length) await vstore.remove(uploaded).catch(()=>{});   // 中途失敗:把這次已上傳的清掉
      throw err;
    }
    ex.videos=kept; ex.videosDirty=true;
  }
  const {error}=await sb.from("exercises").upsert(exToRow(ex));
  if(error){ if(uploaded.length) await vstore.remove(uploaded).catch(()=>{}); throw error; }
  if(removed.length) await vstore.remove(removed);    // 資料庫更新成功後才刪被移除的影片
}
async function removeExercise(ex){
  const {error}=await sb.from("exercises").delete().eq("id",ex.id);   // menu_items 會連帶刪除
  if(error) throw error;
  if(ex.imagePath) await sb.storage.from(BUCKET).remove([ex.imagePath]);
  const vp=(ex.videos||[]).map(v=>v.path);
  if(vp.length) await sb.storage.from(VIDEO_BUCKET).remove(vp);
}
async function persistMenu(m){
  const mrow={ id:m.id, name:m.name, notes:m.notes||"",
    created_at:new Date(m.createdAt||Date.now()).toISOString(), updated_at:new Date().toISOString() };
  if(COL.pos && typeof m.position==="number") mrow.position=m.position;
  if(m.grp||COL.grp) mrow.grp=m.grp||"";      // grp 欄位後來才加:有用到(或欄位已存在)才送
  const a=await sb.from("menus").upsert(mrow);
  if(a.error) throw a.error;
  // weight 欄位(schema 後來才加):有任何重量資料才送,這樣欄位還沒建立時其他儲存也不會壞
  const sendW=m.items.some(it=>it.weight);
  const rows=m.items.map((it,i)=>{ const r={ id:it.id, menu_id:m.id, exercise_id:it.exId, sets:it.sets||"", reps:it.reps||"", position:i };
    if(sendW||COL.weight) r.weight=it.weight||""; return r; });
  if(rows.length){ const b=await sb.from("menu_items").upsert(rows); if(b.error) throw b.error; }
  let del=sb.from("menu_items").delete().eq("menu_id",m.id);            // 刪掉已被移除的項目
  if(rows.length) del=del.not("id","in",`(${rows.map(r=>r.id).join(",")})`);
  const c=await del; if(c.error) throw c.error;
}
async function renameMenuGroup(from,to){
  const {error}=await sb.from("menus").update({ grp:to }).eq("grp",from);
  if(error) throw error;
}
async function persistTagDef(d,position){
  const {error}=await sb.from("tag_defs").upsert({ id:d.id, name:d.name, color:d.color, position:position||0 });
  if(error) throw error;
}
async function persistMenuOrder(menus){
  const rs=await Promise.all(menus.map((m,i)=>sb.from("menus").update({ position:i }).eq("id",m.id)));
  const bad=rs.find(r=>r.error); if(bad) throw bad.error;
  COL.pos=true;
}
async function removeMenu(id){
  const {error}=await sb.from("menus").delete().eq("id",id);
  if(error) throw error;
}

// 舊版 / 匯入檔 → 新結構(肌群 vs 標籤拆開)
function normalizeLegacy(d){
  const exercises=(d.exercises||[]).map(e=>{
    const cats=[], tags=[...(e.tags||[])];
    (e.cats||[]).forEach(c=>{ if(CATS.includes(c)) cats.push(c); else if(TAGS.includes(c)) tags.push(c); else if(c==="伸展") tags.push("活動度"); });
    return { ...e, cats: cats.length?[...new Set(cats)]:["全身"], tags:[...new Set(tags)] };
  });
  return { exercises, menus: d.menus||[] };
}

// 把一包 {exercises, menus} 寫進雲端。一律配發新 uuid,舊 id 只用來對應菜單裡的動作
async function bulkInsert(payload){
  const exMap={}, rows=[];
  for(const e of payload.exercises){
    const ex={ id:uid(), name:e.name, cats:e.cats||[], tags:e.tags||[], equip:e.equip||"", source:e.source||"",
      sourceUrl:e.sourceUrl||"", videoUrl:e.videoUrl||"", imagePath:"", notes:e.notes||"", createdAt:e.createdAt||Date.now() };
    exMap[e.id]=ex.id;
    if(e.imageData && e.imageData.startsWith("data:")) ex.imagePath=await uploadImage(ex.id, e.imageData);
    rows.push(exToRow(ex));
  }
  if(rows.length){ const r=await sb.from("exercises").insert(rows); if(r.error) throw r.error; }
  const menuRows=[], itemRows=[];
  (payload.menus||[]).forEach(m=>{
    const id=uid();
    menuRows.push({ id, name:m.name, notes:m.notes||"", created_at:new Date(m.createdAt||Date.now()).toISOString() });
    if(m.grp) menuRows[menuRows.length-1].grp=m.grp;
    (m.items||[]).forEach((it,i)=>{ const exId=exMap[it.exId];
      if(exId){ const r={ id:uid(), menu_id:id, exercise_id:exId, sets:it.sets||"", reps:it.reps||"", position:i }; if(it.weight) r.weight=it.weight; itemRows.push(r); } });
  });
  if(menuRows.length){ if(menuRows.some(x=>x.grp)) menuRows.forEach(x=>{ x.grp=x.grp||""; }); const r=await sb.from("menus").insert(menuRows); if(r.error) throw r.error; }
  if(itemRows.length){ const r=await sb.from("menu_items").insert(itemRows); if(r.error) throw r.error; }
}

// 第一次登入且雲端是空的:優先把這個瀏覽器裡舊版的資料搬上去;沒有就放預設動作庫
async function firstTimeSetup(){
  let payload=null;
  for(const k of LEGACY_KEYS){
    try{ const d=JSON.parse(localStorage.getItem(k)||"null");
      if(d && Array.isArray(d.exercises) && d.exercises.length){ payload=normalizeLegacy(d); break; } }catch(e){}
  }
  if(!payload) payload={ exercises:seedExercises(), menus:[] };
  await bulkInsert(payload);
}
