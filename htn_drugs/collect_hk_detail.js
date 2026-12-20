// 약학정보원 상세 화면을 브라우저로 열어 성분/함량·허가일·품목기준코드 등을 텍스트로 수집
// 입력: raw/hk_search.json  출력: raw/hk_detail.json (drug_code -> 화면 텍스트에서 뽑은 필드)
const { chromium } = require('playwright'); const fs=require('fs');
const search=JSON.parse(fs.readFileSync(__dirname+'/raw/hk_search.json'));
const outPath=__dirname+'/raw/hk_detail.json';
const out=fs.existsSync(outPath)?JSON.parse(fs.readFileSync(outPath)):{};
const codes=process.argv.length>2?process.argv.slice(2):[...new Set(Object.values(search).flat().map(i=>i.drug_code))];
const between=(t,a,b)=>{const i=t.indexOf(a); if(i<0) return ''; const j=t.indexOf(b,i+a.length); return t.slice(i+a.length,j<0?undefined:j).trim();};
const after=(t,a)=>{const i=t.indexOf('\n'+a+'\n'); if(i<0) return ''; return t.slice(i+a.length+2).split('\n')[0].trim();};
(async()=>{
 const br=await chromium.launch(); const p=await br.newPage();
 await p.route(/common\.health\.kr|marketingtools/, r=>r.abort());
 for(const c of codes){ if(out[c]) continue;
  try{
   await p.goto('https://www.health.kr/drug/'+c,{waitUntil:'domcontentloaded',timeout:60000});
   await p.waitForSelector('text=품목기준코드',{timeout:20000});
   const t=await p.innerText('body');
   out[c]={ url:'https://www.health.kr/drug/'+c,
     제품명:after(t,'제품명'), 성분함량:between(t,'\n성분 / 함량\n','동일성분 의약품').split('\n').map(s=>s.trim()).filter(Boolean),
     단일복합:after(t,'단일 / 복합'), 제형:after(t,'제형'), 업체:after(t,'제조 / 수입사'),
     허가일줄:after(t,'허가일'), 품목기준코드:after(t,'품목기준코드'), 대조생동:after(t,'대조 / 생동'), 전문일반:after(t,'전문 / 일반') };
  }catch(e){ out[c]={error:String(e).slice(0,200)}; }
  fs.writeFileSync(outPath,JSON.stringify(out,null,1));
  await p.waitForTimeout(400);
 }
 await br.close();})();
