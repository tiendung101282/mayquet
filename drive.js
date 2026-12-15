/* Bản cài trên điện thoại: chia sẻ file và đồng bộ Google Drive của chính bạn */
'use strict';
const LS={get(k,d){try{const v=localStorage.getItem('mq.'+k);return v===null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem('mq.'+k,JSON.stringify(v))}catch(e){}}};

/* ---- Chia sẻ: bảng chia sẻ của iPhone, nếu không được thì tải về ---- */
let waiting=null;
function download(file){const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);say('Đã tải '+file.name)}
async function give(file){
  if(!(navigator.canShare&&navigator.canShare({files:[file]})))return download(file);
  try{await navigator.share({files:[file]});$('sendNow').hidden=true;say('Đã mở bảng chia sẻ.')}
  catch(e){
    if(e.name==='AbortError')return say('Đã đóng bảng chia sẻ.');
    if(e.name!=='NotAllowedError')return download(file);
    waiting=file;$('sendNow').hidden=false;$('sendNow').textContent='File đã sẵn sàng. Bấm để gửi '+file.name;
  }
}
save=async(filename,data)=>give(new File([data],filename,{type:filename.endsWith('.pdf')?'application/pdf':filename.endsWith('.jpg')?'image/jpeg':'application/json'}));
$('sendNow').onclick=()=>{$('sendNow').hidden=true;give(waiting)};

/* ---- Đăng nhập Google, chỉ xin quyền drive.file ---- */
const SCOPE='https://www.googleapis.com/auth/drive.file';
const here=()=>location.origin+location.pathname;
const tokenOK=()=>{const t=LS.get('token');return t&&t.exp>Date.now()+60000?t.value:null};
const status=(t,bad)=>{$('dStatus').textContent=t;$('dStatus').className=bad?'bad':'mute'};
const keep=r=>LS.set('token',{value:r.access_token,exp:Date.now()+(+r.expires_in||3600)*1000});
(function fromRedirect(){
  const h=new URLSearchParams(location.hash.slice(1));if(!h.has('state'))return;
  history.replaceState(null,'',here());
  if(h.get('state')===LS.get('state')&&h.get('access_token'))keep(Object.fromEntries(h));
  LS.set('state',null);
})();
function connectPopup(){
  const id=LS.get('clientId');if(!id)return status('Hãy dán Client ID và bấm Lưu cài đặt trước.',true);
  if(!window.google)return status('Chưa tải được thư viện Google. Kiểm tra mạng rồi mở lại app.',true);
  google.accounts.oauth2.initTokenClient({client_id:id,scope:SCOPE,
    callback:r=>{if(r.access_token&&google.accounts.oauth2.hasGrantedAllScopes(r,SCOPE)){keep(r);sync()}else status('Bạn chưa cấp quyền Drive.',true)},
    error_callback:e=>status('Không mở được cửa sổ đăng nhập ('+e.type+'). Hãy thử "Kết nối cách 2".',true)
  }).requestAccessToken();
}
function connectRedirect(){
  const id=LS.get('clientId');if(!id)return status('Hãy dán Client ID và bấm Lưu cài đặt trước.',true);
  const state=crypto.getRandomValues(new Uint32Array(4)).join('-');LS.set('state',state);
  location.href='https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:id,redirect_uri:here(),response_type:'token',scope:SCOPE,state});
}

/* ---- Google Drive API ---- */
async function api(url,opt={}){
  const t=tokenOK();if(!t)throw new Error('auth');
  const r=await fetch(url.startsWith('http')?url:'https://www.googleapis.com/'+url,{...opt,headers:{Authorization:'Bearer '+t,...opt.headers}});
  if(r.status===401){LS.set('token',null);throw new Error('auth')}
  if(!r.ok)throw new Error('Drive '+r.status);
  return r;
}
const json=(url,method,body)=>api(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(r=>r.json());
async function listAll(){
  let out=[],page='';
  do{const q=new URLSearchParams({q:"appProperties has { key='app' and value='mayquet' } and trashed=false",fields:'nextPageToken,files(id,name,appProperties)',pageSize:'1000'});if(page)q.set('pageToken',page);
    const r=await (await api('drive/v3/files?'+q)).json();out=out.concat(r.files);page=r.nextPageToken}while(page);
  return out;
}
async function folder(files,kind,name,parent){
  const f=files.find(x=>x.appProperties.kind===kind);if(f)return f.id;
  const made=await json('drive/v3/files','POST',{name,mimeType:'application/vnd.google-apps.folder',parents:parent?[parent]:undefined,appProperties:{app:'mayquet',kind}});
  return made.id;
}
async function upload(fileId,meta,blob){
  const start=await api('upload/drive/v3/files'+(fileId?'/'+fileId:'')+'?uploadType=resumable',{method:fileId?'PATCH':'POST',headers:{'Content-Type':'application/json; charset=UTF-8','X-Upload-Content-Type':blob.type},body:JSON.stringify(meta)});
  const to=start.headers.get('Location');if(!to)throw new Error('Drive không trả địa chỉ tải lên');
  await api(to,{method:'PUT',headers:{'Content-Type':blob.type},body:blob});
}

/* ---- Đồng bộ: bản sửa sau cùng được giữ lại ---- */
const pagesOf=async id=>mem.get(id)||await req(db.transaction('pages').objectStore('pages').get(id));
async function pack(d){
  const parts=['{"v":1,"docs":[{"id":'+JSON.stringify(d.id)+',"name":'+JSON.stringify(d.name)+',"created":'+d.created+',"updated":'+d.updated+',"edited":'+!!d.edited+',"hasOrig":'+!!d.orig+',"pages":['];
  const list=await pagesOf(d.id);
  for(const [i,p] of list.entries()){const {url,...rest}=p;parts.push((i?',':'')+JSON.stringify({...rest,src:await toData(p.src),out:await toData(p.out)}))}
  parts.push(']}]}');return{data:new Blob(parts,{type:'application/json'}),list};
}
const rawStore=store;
let running=false,again=false,timer=null;
const later=()=>{clearTimeout(timer);if(tokenOK())timer=setTimeout(sync,4000)};
store=(doc,list)=>{
  const gone=LS.get('deleted',{});
  if(!list.length)gone[doc.id]=Date.now();else delete gone[doc.id];
  LS.set('deleted',gone);
  return rawStore(doc,list).then(later);
};
async function sync(){
  if(running){again=true;return}
  if(!db)return status('Trình duyệt chưa cho lưu dữ liệu nên chưa đồng bộ được.',true);
  if(!tokenOK())return status('Bấm "Kết nối Google Drive" để đồng bộ.');
  running=true;$('syncNow').disabled=true;
  try{
    status('Đang đồng bộ…');await chain;
    const files=await listAll(),root=await folder(files,'root',LS.get('folderName','Máy quét tài liệu')),dataDir=await folder(files,'data-folder','du-lieu-app',root);
    const remote=new Map(),pdfs=new Map(),origs=new Map();
    for(const f of files){const a=f.appProperties;if(a.kind==='data')remote.set(a.doc,{...f,updated:+a.updated});if(a.kind==='pdf')pdfs.set(a.doc,f);if(a.kind==='orig')origs.set(a.doc,f)}
    /* 1. tài liệu đã xóa trên máy: chuyển vào Thùng rác của Drive */
    const gone=LS.get('deleted',{});
    for(const [id,when] of Object.entries(gone)){const r=remote.get(id);if(r&&r.updated>when)continue;
      for(const f of [r,pdfs.get(id),origs.get(id)])if(f)await json('drive/v3/files/'+f.id,'PATCH',{trashed:true});remote.delete(id)}
    /* thứ tự tự sắp xếp: chỉ cập nhật thông tin file, không tải lại nội dung */
    for(const d of docs){const r=remote.get(d.id);if(!r)continue;const ro=+r.appProperties.orderAt||0,lo=d.orderAt||0;
      if(lo>ro)await json('drive/v3/files/'+r.id,'PATCH',{appProperties:{order:String(d.order),orderAt:String(lo)}});
      else if(ro>lo){d.order=+r.appProperties.order;d.orderAt=ro;db.transaction('docs','readwrite').objectStore('docs').put(d,d.id);drawList()}}
    /* 2. đẩy bản mới trên máy lên */
    let up=0,down=0;
    for(const d of [...docs]){
      const r=remote.get(d.id);if(r&&r.updated>=d.updated)continue;
      status('Đang tải lên: '+d.name);
      const stamped=d.updated,{data,list}=await pack(d),old=pdfs.get(d.id);
      if(d.orig){const o=origs.get(d.id);
        if(o)await json('drive/v3/files/'+o.id,'PATCH',{name:d.name+'.pdf'});
        else await upload(null,{name:d.name+'.pdf',parents:[root],appProperties:{app:'mayquet',kind:'orig',doc:d.id}},d.orig)}
      if(!d.orig||d.edited)await upload(old&&old.id,{name:d.name+(d.orig?' (đã sửa)':'')+'.pdf',appProperties:{app:'mayquet',kind:'pdf',doc:d.id},...(old?{}:{parents:[root]})},await makePDF(list,'a4'));
      await upload(r&&r.id,{name:d.name+'.scan.json',appProperties:{app:'mayquet',kind:'data',doc:d.id,updated:String(stamped),...(d.orderAt?{order:String(d.order),orderAt:String(d.orderAt)}:{})},...(r?{}:{parents:[dataDir]})},data);
      up++;
    }
    /* 3. tải về bản mới hơn hoặc máy chưa có */
    for(const [id,r] of remote){
      const local=docs.find(d=>d.id===id);if((local&&local.updated>=r.updated)||(cur&&cur.id===id))continue;
      status('Đang tải về: '+r.name.replace('.scan.json',''));
      for(const d of (await (await api('drive/v3/files/'+r.id+'?alt=media')).json()).docs){
        const list=d.pages.map(p=>({...p,src:fromData(p.src),out:fromData(p.out)}));
        const doc={id:String(d.id),name:String(d.name),created:+d.created,updated:+d.updated,count:0,thumb:null,edited:!!d.edited},o=origs.get(id),a=r.appProperties;
        if(a.orderAt){doc.order=+a.order;doc.orderAt=+a.orderAt}
        if(d.hasOrig&&o)doc.orig=new Blob([await (await api('drive/v3/files/'+o.id+'?alt=media')).blob()],{type:'application/pdf'});
        await rawStore(doc,list);down++;
      }
    }
    const at=new Date().toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'});
    status('Đã đồng bộ lúc '+at+' (tải lên '+up+', tải về '+down+').');
  }catch(e){
    status(e.message==='auth'?'Phiên Google đã hết hạn. Bấm "Kết nối Google Drive".':'Đồng bộ lỗi: '+e.message+'. Dữ liệu trên máy vẫn còn, hãy thử lại.',true);
  }
  running=false;$('syncNow').disabled=false;
  if(again){again=false;later()}
}

onOrder=later;
$('cid').value=LS.get('clientId','');$('fname').value=LS.get('folderName','Máy quét tài liệu');$('uri').textContent=here();$('origin').textContent=location.origin;
$('setSave').onclick=()=>{LS.set('clientId',$('cid').value.trim());LS.set('folderName',$('fname').value.trim()||'Máy quét tài liệu');status('Đã lưu cài đặt.')};
$('connect').onclick=connectPopup;$('connect2').onclick=connectRedirect;
$('syncNow').onclick=()=>tokenOK()?sync():connectPopup();
(async()=>{for(let i=0;i<50&&!db;i++)await new Promise(r=>setTimeout(r,100));await new Promise(r=>setTimeout(r,300));sync()})();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
