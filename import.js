/* Nhập file PDF: mỗi file thành một tài liệu, giữ nguyên file gốc */
'use strict';
pdfjsLib.GlobalWorkerOptions.workerSrc='pdf.worker.min.js';
const CDN='https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/';
const asPdf=b=>new Blob([b],{type:'application/pdf'});

$('pdfIn').onchange=async e=>{
  const files=[...e.target.files];e.target.value='';if(!files.length||busy)return;
  busy=true;leave();view();let last;const errs=[];
  for(const file of files){
    let pdf;
    try{
      pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,cMapUrl:CDN+'cmaps/',cMapPacked:true,standardFontDataUrl:CDN+'standard_fonts/'}).promise;
      if(pdf.numPages>150){errs.push(file.name+': quá 150 trang');continue}
      const list=[];
      for(let i=1;i<=pdf.numPages;i++){
        say('Đang nhập '+file.name+': trang '+i+'/'+pdf.numPages);
        const page=await pdf.getPage(i),base=page.getViewport({scale:1}),vp=page.getViewport({scale:2000/Math.max(base.width,base.height)});
        const c=canvas(Math.round(vp.width),Math.round(vp.height)),x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
        await page.render({canvasContext:x,viewport:vp}).promise;
        const b=await toBlob(c,.85);list.push({src:b,out:b,quad:FULL(),filter:'orig',rot:0,marks:[]});
        c.width=c.height=0;page.cleanup();
      }
      const doc=newDoc();doc.name=file.name.replace(/\.pdf$/i,'')||doc.name;doc.orig=asPdf(file);doc.edited=false;
      await store(doc,list);last=doc;
    }catch(x){errs.push(file.name+(x&&x.name==='PasswordException'?': file có mật khẩu':': không đọc được'))}
    finally{if(pdf)pdf.destroy()}
  }
  busy=false;say(errs.join('; '),errs.length);
  if(files.length===1&&last)openDoc(last);
};

/* Sửa trang thì đánh dấu; đổi tên thì không */
const persist0=persist;
persist=()=>{if(cur&&cur.orig)cur.edited=true;const p=persist0();draw0Button();return p};
$('name').onchange=()=>{cur.name=$('name').value.trim()||cur.name;$('name').value=cur.name;cur.updated=Date.now();store(cur,pages.map(({url,...p})=>p))};

const origFile=()=>new File([cur.orig],fname()+'.pdf',{type:'application/pdf'});
function draw0Button(){$('origPdf').hidden=!(cur&&cur.orig&&cur.edited)}
const draw0=draw;draw=()=>{draw0();draw0Button()};
$('origPdf').onclick=()=>give(origFile());
/* PDF chưa sửa và không chọn nén: gửi đúng file gốc (giữ chữ và chữ ký số) */
for(const id of ['pdf','share']){const made=$(id).onclick;$(id).onclick=()=>cur.orig&&!cur.edited&&!$('small').checked?give(origFile()):made()}

/* Sao lưu, khôi phục có kèm file PDF gốc */
$('backup').onclick=async()=>{
  if(!docs.length)return say('Chưa có tài liệu để sao lưu.',true);
  say('Đang tạo file sao lưu…');
  try{
    await chain;const parts=['{"v":1,"docs":['];
    for(const [i,d] of docs.entries()){
      const out=[];for(const {url,...p} of await pagesOf(d.id))out.push({...p,src:await toData(p.src),out:await toData(p.out)});
      parts.push((i?',':'')+JSON.stringify({id:d.id,name:d.name,created:d.created,updated:d.updated,order:d.order,orderAt:d.orderAt,edited:!!d.edited,orig:d.orig?await toData(d.orig):undefined,pages:out}));
    }
    parts.push(']}');await save('sao-luu-quet-'+stamp(Date.now()).replace(/[ .]/g,'-')+'.json',new Blob(parts));
  }catch(e){say('Không tạo được file sao lưu.',true)}
};
$('restore').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;say('Đang khôi phục…');
  try{
    let n=0;
    for(const d of JSON.parse(await file.text()).docs){
      const old=docs.find(x=>x.id===d.id);if(old&&old.updated>=d.updated)continue;
      const list=d.pages.map(p=>({tv:+p.tv||0,th:+p.th||0,ta:+p.ta||0,marks:Array.isArray(p.marks)?p.marks:[],quad:p.quad,filter:p.filter,rot:p.rot,src:fromData(p.src),out:fromData(p.out)}));
      const doc={id:String(d.id),name:String(d.name),created:+d.created,updated:+d.updated,count:0,thumb:null,edited:!!d.edited,order:d.order,orderAt:d.orderAt};
      if(typeof d.orig==='string'&&d.orig.startsWith('data:application/pdf;base64,'))doc.orig=asPdf(Uint8Array.from(atob(d.orig.slice(28)),c=>c.charCodeAt(0)));
      await store(doc,list);n++;
    }
    say('Đã khôi phục '+n+' tài liệu.');
  }catch(x){say('File sao lưu không hợp lệ.',true)}
};
