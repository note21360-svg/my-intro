// 약학정보원 검색 화면을 브라우저로 열고, 화면이 쓰는 검색 JSON을 상품명마다 받아 저장
const { chromium } = require('playwright'); const fs=require('fs');
const brands=JSON.parse(fs.readFileSync(__dirname+'/brands.json'));
const all=[...brands['단일제'],...brands['복합제']];
const variants=b=>[...new Set([b,b.replace(/-/g,''),b.replace('HCT','에이치씨티')])];
(async()=>{
 const br=await chromium.launch(); const p=await br.newPage();
 await p.route(/common\.health\.kr|marketingtools/, r=>r.abort());
 await p.goto('https://www.health.kr/searchResult',{waitUntil:'domcontentloaded',timeout:60000});
 const out={};
 for(const b of all){ out[b]=[];
  for(const q of variants(b)){
   const r=await p.evaluate(async q=>{const x=await fetch('/api/searchDrug?page=1&limit=200&drugName='+encodeURIComponent(q)+'&total=1');return x.json()},q);
   for(const it of r.items) if(!out[b].some(o=>o.drug_code===it.drug_code)) out[b].push({...it,_query:q});
   await p.waitForTimeout(300);
  }}
 fs.mkdirSync(__dirname+'/raw',{recursive:true});
 fs.writeFileSync(__dirname+'/raw/hk_search.json',JSON.stringify(out,null,1));
 await br.close();})();
