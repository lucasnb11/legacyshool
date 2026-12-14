const {get, put} = require('@vercel/blob');
const {randomBytes, timingSafeEqual, createHash} = require('node:crypto');
const file = 'seletivo/2027/inscricoes.json';
const digest = s => createHash('sha256').update(s).digest();
const text = v => typeof v === 'string' ? v.trim().replace(/\s+/g,' ') : '';
const date = () => new Date().toISOString();
function registration(body) {
 const data = {};
 for (const k of ['Aluno','Nascimento','Segmento','Série','Turno','Rede','Escola','Responsável','WhatsApp','E-mail','Estado','Cidade','Origem','Profissão','Renda','Investimento']) {
  data[k] = text(body[k]);
  if (data[k].length>120 || (!data[k] && !['Profissão','Renda','Investimento','Escola'].includes(k))) return;
 }
 if (body.consent !== true || !data.Aluno.includes(' ') || !data.Responsável.includes(' ')) return;
 const birth = new Date(data.Nascimento);
 if (!Number.isFinite(+birth) || birth>=new Date() || birth.toISOString().slice(0,10)!==data.Nascimento) return;
 if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data['E-mail'])) return;
 const phone = data.WhatsApp.replace(/\D/g,'');
 if (!/^(55)?[1-9]\d9\d{8}$/.test(phone)) return;
 data.WhatsApp=phone.slice(-11);
 if (!['Manhã','Tarde','Sem preferência'].includes(data.Turno)) return;
 if (!['Primeira escola','Pública','Particular'].includes(data.Rede) || (data.Rede!=='Primeira escola'&&!data.Escola)) return;
 if (data.Segmento==='Educação Infantil' ? !['Maternal','Maternal II','Pré I','Pré II'].includes(data.Série) : data.Segmento!=='Ensino Fundamental'|| !/^[1-9]º ano$/.test(data.Série)) return;
 return {Protocolo:'LS27-'+randomBytes(6).toString('hex').toUpperCase(),Data:date(),...data,Prova:'Presencial',Consentimento:true,ConfirmadoEm:null};
}
async function read(){
 const result=await get(file,{access:'private',useCache:false});
 if(!result)return {rows:[]};
 const rows=await new Response(result.stream).json();
 if(!Array.isArray(rows)||!result.blob.etag)throw Error('invalid');
 return {rows,etag:result.blob.etag};
}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 const fail=code=>res.status(code).json({ok:false});
 if(req.method!=='POST'||!/^application\/json\b/i.test(req.headers['content-type']||''))return fail(405);
 const body=req.body;
 if(!body||JSON.stringify(body).length>4500)return fail(400);
 const admin=['list','mark'].includes(body.action);
 if(admin){
  const pw=process.env.SELETIVO_ADMIN_PASSWORD;
  if(!pw||!timingSafeEqual(digest(pw),digest(req.headers.authorization?.replace(/^Bearer /,'')||'')))return fail(403);
 }else if(body.action!=='register')return fail(400);
 const item=admin?null:registration(body);
 if(!admin&&!item)return fail(422);
 const receipt=r=>res.status(200).json({protocol:r.Protocolo});
 for(let attempt=0;attempt<4;attempt++){
  try{
   const {rows,etag}=await read();
   if(body.action==='list')return res.status(200).json({rows});
   if(admin){
    const row=rows.find(r=>r.Protocolo===body.protocol);
    if(!row)return fail(404);
    row.ConfirmadoEm=body.sent===true?date():null;
   }else{
    const same=rows.find(r=>r.Aluno.toLowerCase()===item.Aluno.toLowerCase()&&r.Nascimento===item.Nascimento&&r.WhatsApp===item.WhatsApp&&r['E-mail'].toLowerCase()===item['E-mail'].toLowerCase());
    if(same)return receipt(same);
    rows.unshift(item);
   }
   await put(file,JSON.stringify(rows),{access:'private',addRandomSuffix:false,contentType:'application/json',...(etag?{ifMatch:etag}:{allowOverwrite:false})});
   return admin?res.status(200).json({ok:true}):receipt(item);
  }catch{
   if(attempt===3)return fail(503);
   await new Promise(resolve=>setTimeout(resolve,100+Math.random()*250));
  }
 }
};