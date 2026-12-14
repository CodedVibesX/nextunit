import {clean, display, day, cmp, km, samePlace, normalizeName, legalKey, isCompanyName, addressKey, companyParts, sharedCompany, airport} from './normalize.js'
import {classify, food, distinctive, words, venueReason, brandStem, stemName, siteBrands, sameBrand, accountTitle} from './lists.js'

export const ENGINE_VERSION = '1'
const boroughs = {BRONX:'Bronx',KINGS:'Brooklyn',BROOKLYN:'Brooklyn',QUEENS:'Queens',RICHMOND:'Staten Island','STATEN ISLAND':'Staten Island','NEW YORK':'Manhattan',MANHATTAN:'Manhattan'}
const sources = {slaP:'sla_pending',slaA:'sla_active',doU:'dohmh_uninspected',doI:'dohmh_inspected'}
function recordUrl(type,id) {
  const value=encodeURIComponent(id)
  if(type==='slaP') return 'https://data.ny.gov/resource/f8i8-k2gm.json?application_id='+value
  if(type==='slaA') return 'https://data.ny.gov/resource/9s3h-dpkz.json?licensepermitid='+value
  return 'https://data.cityofnewyork.us/resource/43nn-pn8j.json?camis='+value+'&$limit=1'
}
function record(row,type,window) {
  const city=type.startsWith('do')
  const source_id=clean(row.application_id??row.licensepermitid??row.camis)
  const legal_name=!city && isCompanyName(row.legalname) ? clean(row.legalname) : null
  const dba=clean(row.dba)
  const trade_name=dba && !/^(?:n\/?a|none|null|tbd)$/i.test(dba) &&
    (city || legal_name || legalKey(dba)!==legalKey(row.legalname)) ? dba : legal_name || 'Unnamed applicant'
  const address=clean(city ? [row.building,row.street].join(' ') : row.actual_address_of_premises??row.actualaddressofpremises)
  const zip=clean(row.zip_code??row.zipcode).slice(0,5)
  const boro=boroughs[clean(row.premises_county??row.premisescounty??row.boro).toUpperCase()] ??
    (/^10[012]/.test(zip)?'Manhattan':zip.startsWith('112')?'Brooklyn':zip.startsWith('103')?'Staten Island':zip.startsWith('104')?'Bronx':zip.startsWith('11')?'Queens':'')
  const [x,y]=row.georeference?.coordinates??[row.longitude,row.latitude]
  const ok=+x>=-74.27 && +x<=-73.68 && +y>=40.47 && +y<=40.93
  const status={slaP:clean(row.status),slaA:'Active',doU:'Not yet inspected',doI:'Inspected'}[type]
  const r={rid:type+':'+source_id,src:sources[type],source_id,trade_name,legal_name,legal_is_person:!city&&!legal_name,
    address,zip,boro,lat:ok?+y:null,lon:ok?+x:null,kind:clean(row.description??row.cuisine_description),status,
    dates:{received:day(row.received_date),original_issue:day(row.originalissuedate),effective:day(row.effectivedate),
      expiration:day(row.expirationdate),first_inspection:day(row.first_inspection),last_inspection:day(row.last_inspection),
      seen_after:window?.[0]??null,seen_by:window?.[1]??null},url:recordUrl(type,source_id)}
  const name=trade_name==='Unnamed applicant'?'':normalizeName(trade_name)
  const entities=companyParts(legal_name)
  const stem=entities.length===1?brandStem(entities[0].label,address):''
  const blank=!city&&trade_name===legal_name
  const brand=blank?stem:distinctive(name)?name:''
  const building=/^\d{7}$/.test(row.bin)&&!/^\d0{6}$/.test(row.bin)?row.bin:null
  const extra=clean(row.additional_address_information??row.additionaladdressinformation)
  const port=airport(r,extra)
  // A primary address can name only the airport even when the publisher
  // supplies an exact unit on the second line. Preserve that information.
  if(port&&extra&&!address.toUpperCase().includes(extra.toUpperCase())) r.address+=', '+extra
  // A short brand can corroborate history at this site without establishing
  // an operator relationship across different streets.
  const brands=siteBrands([blank?'':name,...entities.map(e=>stemName(e.label,address))],address,extra)
  return {r,legal:legalKey(legal_name),entities,stem,blank,name,brand,building,port,key:addressKey(r),
    brands,tokens:new Set(brands.flat())}
}
function same(a,b) {
  if(a.port&&b.port) return a.port.name===b.port.name&&!!a.port.space&&!!a.port.terminal&&
    a.port.terminal===b.port.terminal&&a.port.space===b.port.space
  return samePlace(a.r,b.r,a.key,b.key)
}
function citySite(a,b) {
  if(a.port||b.port) return same(a,b)
  return same(a,b)||!!(a.building&&a.building===b.building)||(km(a.r,b.r)??Infinity)<=0.040000001
}
const inspectedHere=(f,y)=>f.signals.some(s=>citySite(s,y))
const idOrder=(a,b)=>cmp(a.r.rid,b.r.rid)
const recent=(a,b)=>cmp(b.r.dates.received||'',a.r.dates.received||'')||idOrder(a,b)
const usable=x=>x.r.address && !/^(?:N\/?A\b|UNKNOWN\b)/i.test(x.r.address)
function index(rows,field) {
  const map = new Map()
  for(const x of rows) {
    const keys=typeof field==='function'?field(x):[x[field]]
    for(const key of keys) if(key) {
      if(!map.has(key)) map.set(key,[])
      map.get(key).push(x)
    }
  }
  return k=>map.get(k)??[]
}
function hash(key) {
  let n=2166136261
  for(let i=0;i<key.length;i++) n=Math.imul(n^key.charCodeAt(i),16777619)
  return 'a'+(n>>>0).toString(16).padStart(8,'0')
}
export const ranking=['same_licensee','same_trade_name_pattern','same_trade_name','same_name_city','near_site']
const compact=stem=>stem.length>=7?stem.replaceAll(' ',''):stem
function match(x,y,stem) {
  if(y.r.src==='dohmh_inspected') return ['same_name_city','The '+(stem?'company stem':'trade name')+
    ' matches an inspected place at '+display(y.r.address)+'. The city list gives no licensee.']
  const shared=sharedCompany(x.entities,y.entities)
  if(shared?.managed) {
    const role=shared.manager?(shared.otherManager?'is named as manager on this application and on the license at ':
      'is named as manager on this application and is the licensee at '):
      'is an applicant here and is named as manager on the license at '
    return ['same_trade_name_pattern',shared.label+' '+role+y.r.address+'.']
  }
  if(x.legal && x.legal===y.legal) return ['same_licensee','Both state records name the licensee '+display(x.r.legal_name).replace(/\.$/,'')+'.']
  if(shared) return ['same_licensee','One of the applicants, '+display(shared.label)+', is also the licensee at '+display(y.r.address)+'.']
  if(stem&&x.stem) {
    if(y.legal&&(compact(x.stem)===compact(y.stem)||(' '+y.legal+' ').includes(' '+x.stem+' ')))
      return ['same_trade_name_pattern','The company names share the stem '+x.stem+'.']
    return ['same_trade_name','The company stem '+x.stem+' matches the licensed trade name only.']
  }
  const word=words(x.brand).find(w=>x.legal.split(' ').includes(w)&&y.legal.split(' ').includes(w))
  return word ? ['same_trade_name_pattern','The trade name matches and both company names contain '+word+'.']
    : ['same_trade_name','The trade name matches but the state records do not establish a common licensee.']
}
function locations(f,targets,stem=false) {
  const {x}=f
  const matches=[...new Set(targets)].filter(y=>y.r.src==='dohmh_inspected'?!inspectedHere(f,y):!same(x,y)).map(y=> {
    const [type,evidence]=match(x,y,stem)
    const dist=km(x.r,y.r)
    const near=dist!=null&&dist<=0.15&&!(x.port&&y.port)
    return {y,type:near?'near_site':type,evidence,distance_km:dist==null?null:+dist.toFixed(6)}
  }).sort((a,b)=>ranking.indexOf(a.type)-ranking.indexOf(b.type)||idOrder(a.y,b.y))
  const unique=[]
  // Keep license IDs for airport evidence. The view counts the campus once.
  for(const m of matches) if(m.y.port||!unique.some(o=>same(o.y,m.y))) unique.push(m)
  return unique
}
// Transitive union of filing keys. Generic names never enter the index.
function accounts(filings) {
  const parents=new Map()
  function root(k) {
    if(!parents.has(k)) parents.set(k,k)
    if(parents.get(k)!==k) parents.set(k,root(parents.get(k)))
    return parents.get(k)
  }
  const keys=filings.map(({x,operator})=>{
    const legal=operator?.key||x.legal
    const l=legal && 'legal:'+legal+(x.port&&!x.blank?'|'+x.name:''), n=x.brand && 'name:'+x.brand
    if(l&&n) {
      const [left,right]=[root(l),root(n)].sort()
      parents.set(right,left)
    }
    return l||n
  })
  return Object.entries(Object.groupBy(filings,(_,i)=>root(keys[i]))).sort(([a],[b])=>cmp(a,b))
}
function sample(rows) {
  const pts=rows.filter(x=>x.r.lon!=null)
  const n=Math.min(12000,pts.length)
  return Array.from({length:n},(_,i)=>{
    const {lon,lat}=pts[Math.floor(i*pts.length/n)].r
    return [+lon.toFixed(4),+lat.toFixed(4)]
  })
}
export function buildModel(raw,opts={}) {
  const {slaPending=[],slaActive=[],dohmhInspected=[],dohmhUninspected=[],dohmhPrev:prev}=raw
  const as_of=day(raw.asOf??opts.asOf)
  const meta={engine_version:ENGINE_VERSION,built_at:opts.builtAt??null,as_of,prev_snapshot_at:prev?.snapshot_at??null,
    sources:[...(raw.sources??[])].sort((a,b)=>cmp(a.key,b.key))}
  const prior=prev?.snapshot_at&&Array.isArray(prev.camis)?new Set(prev.camis.map(String)):null
  const seen=day(meta.sources.find(s=>s.key==='dohmh_uninspected')?.updated_at)||
    dohmhUninspected.map(r=>day(r.record_date)).filter(Boolean).sort().at(-1)||as_of
  const city=dohmhUninspected.map(r=>record(r,'doU',prior&&!prior.has(String(r.camis))?[day(prev.snapshot_at),seen]:null)).sort(idOrder)
  const pending=slaPending.filter(r=>food(r.description)).map(r=>record(r,'slaP')).sort(recent)
  const all=slaActive.map(r=>record(r,'slaA')).sort(idOrder)
  const active=all.filter(x=>food(x.r.kind)&&usable(x))
  const inspected=dohmhInspected.map(r=>record(r,'doI')).filter(usable).sort(idOrder)
  const byCompany=index(active,x=>x.entities.map(e=>e.key))
  const licensed=x=>[...new Set(x.entities.flatMap(e=>byCompany(e.key)))]
  const named=index(active,'brand'), checked=index(inspected,'brand')
  const byStem=index(active,x=>[compact(x.stem)])
  const byWord=index(inspected,x=>x.tokens)
  const citySignals=index(city,x=>x.tokens)
  function checkSite(f) {
    const {x}=f
    if([x,...f.duplicates].some(s=>licensed(s).some(y=>same(s,y)))) return true
    const possible=new Set([x,...f.duplicates].flatMap(s=>[...s.tokens].flatMap(w=>byWord(w))))
    f.inspection=[...possible].filter(y=>y.r.dates.first_inspection&&inspectedHere(f,y)&&
      [x,...f.duplicates].some(s=>sameBrand(s,y)))
      .sort((a,b)=>cmp(a.r.dates.first_inspection,b.r.dates.first_inspection)||idOrder(a,b))[0]
    return !!f.inspection && Date.parse(x.r.dates.received||as_of)-Date.parse(f.inspection.r.dates.first_inspection)>180*86400000
  }
  const screen={state_applications:slaPending.length,state_food_drink:pending.length,state_not_food:slaPending.length-pending.length,
    city_filings:city.length,city_new_since_prev:city.filter(x=>x.r.dates.seen_after).length,
    duplicates_merged:0,same_address_only:0,no_link:0,candidates:0}

  const groups=[]
  for(const x of pending) {
    if(!usable(x)){screen.no_link++;continue}
    const found=groups.find(({x:y})=>((x.legal&&x.legal===y.legal)||(x.brand&&x.brand===y.brand))&&
      (!(x.port||y.port)||x.name===y.name)&&same(x,y))
    if(found){ found.duplicates.push(x);screen.duplicates_merged++ }
    else groups.push({x,signals:[x],duplicates:[]})
  }
  // Attach city applications before testing history so the building ID is
  // available even if the inspected entrance is on a different street.
  const owners=new Map()
  for(const f of groups) {
    const x=f.x
    for(const u of new Set([...x.tokens].flatMap(w=>citySignals(w)))) {
      if(!usable(u)||!citySite(x,u)||!sameBrand(x,u)) continue
      const prior=owners.get(u)
      if(!prior||(x.brand===u.brand&&prior.x.brand!==u.brand)) owners.set(u,f)
    }
  }
  for(const [u,f] of owners) f.signals.push(u)
  const filings=[]
  for(const f of groups) {
    const {x}=f
    if(checkSite(f)) {
      screen.same_address_only++
      continue
    }
    const direct=licensed(x)
    // At a franchise or venue, the brand can name many unrelated operators.
    // Where the state names the company, keep its own units separate.
    const scoped=direct.length && classify([x.r],direct.map(y=>y.r)).class!=='group'
    const trade=x.blank?[]:[...named(x.brand),...checked(x.brand)]
    const useStem=!!x.stem&&(x.blank||!trade.some(y=>y.r.src==='dohmh_inspected'?!inspectedHere(f,y):!same(x,y)))
    const fallback=useStem?[...byStem(compact(x.stem)),...named(x.stem),...checked(x.stem)]:[]
    f.links=locations(f,scoped?direct:[...direct,...trade,...fallback],useStem)
    if(x.entities.length>1) {
      const common=f.links.filter(k=>k.type!=='near_site').map(k=>sharedCompany(x.entities,k.y.entities)).filter(Boolean)
      if(common.length&&common.every(c=>c.key===common[0].key)&&(x.blank||common[0].manager)) f.operator=common[0]
    }
    // Keep even unsupported filings until the account level site check.
    filings.push(f)
  }
  const cityGroups=[]
  for(const x of city) {
    if(owners.has(x)||!usable(x)||!x.brand||!x.r.dates.seen_after) continue
    if(!x.brand.includes(' ')&&!/^[A-Z]{7,}$/.test(x.brand)) continue
    const found=cityGroups.find(f=>f.x.brand===x.brand&&citySite(x,f.x))
    if(found) found.signals.push(x)
    else cityGroups.push({x,signals:[x],duplicates:[]})
  }
  for(const f of cityGroups) {
    if(checkSite(f)) continue
    f.links=locations(f,checked(f.x.brand))
    if(f.links.length>0&&f.links.length<=24) filings.push(f)
  }
  // Evaluate each account against one snapshot of the linked places, then
  // regroup survivors so an excluded filing cannot join two unrelated groups.
  const survivors=[]
  for(const [,group] of accounts(filings)) {
    const targets=new Set(group.flatMap(f=>f.links.map(l=>l.y)))
    for(const f of group) {
      const state=f.x.r.src==='sla_pending'
      if([...targets].some(y=>same(f.x,y))) {
        if(state) screen.same_address_only++
      } else if(f.links.length) survivors.push(f)
      else if(state) screen.no_link++
    }
  }
  const keep=new Map()
  function retain(x) {
    const {r}=x
    if(keep.has(r.rid)) return r.rid
    if(r.src==='sla_active'&&x.brand) {
      const inspection=checked(x.brand).filter(y=>y.r.dates.first_inspection&&same(x,y))
        .sort((a,b)=>cmp(a.r.dates.first_inspection,b.r.dates.first_inspection)||idOrder(a,b))[0]
      // Preserve the city source. Never make an inspection look like a state event.
      if(inspection) r.inspection_rid=retain(inspection)
    }
    keep.set(r.rid,r)
    return r.rid
  }
  const candidates=accounts(survivors).map(([group_key,group])=>{
    const cid=hash(group_key)
    group.sort((a,b)=>recent(a.x,b.x))
    const existing=[]
    const items=group.map(({x,signals,duplicates,links,inspection},j)=>{
      const fid=cid+'-f'+(j+1)
      const {address,zip,boro,lat,lon}=x.r
      if(inspection) x.r.inspection_rid=retain(inspection)
      return {fid,address,zip,boro,lat,lon,signals:signals.map(retain),duplicates:duplicates.map(retain),
        links:links.map(({y,...m},i)=>{
          if(m.type!=='near_site'&&!existing.some(o=>same(o,y))) existing.push(y)
          return {lid:fid+'-l'+(i+1),to:retain(y),...m}
        })}
    })
    const primary=group.find(f=>!venueReason(f.x.r))??group[0]
    const trade_name=accountTitle(primary.x.r,group.find(f=>f.x.blank&&f.operator)?.operator)
    return {cid,group_key,trade_name,...classify(group.map(f=>f.x.r),existing.map(x=>x.r)),filings:items}
  }).sort((a,b)=>cmp(a.cid,b.cid))
  screen.candidates=candidates.length
  return {meta,basemap:sample(all),records:Object.fromEntries([...keep].sort(([a],[b])=>cmp(a,b))),candidates,screen}
}
