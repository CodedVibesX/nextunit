import {formatDate as date, display, cmp, km, airport} from './normalize.js'

export const FORBIDDEN_WORDS=['opening','opens','opened','will open','launch','launching','confirmed','owner','owned','owns','distress','struggling','bankrupt','debt','behind','closing','closed','failing','cash','guarantee','definitely','certainly']
export const ALLOWED_SENTENCES=['Nothing on this page confirms an opening.',
  'Verified here means one thing: the same legal entity appears on two state license records.',
  'HubSpot column "Company owner" is the rep who works the account.']
export const UNCERTAINTY_LINE='A new address can be a move, a second concept or a change of entity. The records do not say which.'
export const labels={verified:'Same licensee on two state records',probable:'Same trade name, related company names',name_only:'Name match only'}
export const managerLabel='A named manager appears on two state records'
// An address may be evidence for several filings. Count its record only once,
// giving stronger evidence priority over a second, weaker mention.
export function otherPlaces(lead) {
  const strong=new Set(lead.existing.map(e=>e.rid)), names=new Set(), near=new Set(),managed=new Set()
  for(const f of lead.filings) for(const k of f.active_links) {
    if(k.type==='same_licensee'||(lead.tier==='probable'&&k.type==='same_trade_name_pattern')) strong.add(k.to)
    else if(k.type==='near_site') near.add(k.to)
    else if(k.type==='same_trade_name_pattern'&&k.evidence.includes('named as manager')) managed.add(k.to)
    else names.add(k.to)
  }
  for(const rid of strong) {names.delete(rid);near.delete(rid);managed.delete(rid)}
  for(const rid of managed) {names.delete(rid);near.delete(rid)}
  for(const rid of names) near.delete(rid)
  const more=lead.existing_count?' more':''
  const nameText=names.size?names.size+more+(names.size===1?' place shares the name.':' places share the name.'):''
  const nearText=near.size?near.size+(near.size===1?' nearby record may refer to the same site.':' nearby records may refer to the same site.'):''
  const managers=managed.size?managed.size+more+(managed.size===1?' place lists':' places list')+' the company as manager.':''
  return [nameText,managers,nearText].filter(Boolean).join(' ')
}
const windowText=d=>'first seen between '+date(d.seen_after)+' and '+date(d.seen_by)+' (two snapshots of the city list)'
const since=d=>'inspected by the city since at least '+date(d)
const inspected=(d,address)=>'The city first inspected a place with this name at '+display(address)+' on '+date(d)+'.'
const when=r=>{
  const d=r.dates
  if(d.seen_after) return windowText(d)
  if(d.first_inspection) return display(r.address)+', '+since(d.first_inspection)
  return date(d.received||d.original_issue||d.effective)
}
const source=r=>({source_name:r.src.startsWith('sla')?'New York State Liquor Authority':'New York City Health Department',
  source_url:r.url,date_text:when(r)})
function timeline(lead,records) {
  const entries=[], seen=new Set()
  const atFiling=new Map(lead.filings.map(f=>[records[f.signals[0]].inspection_rid,f.address]))
  function add(rid) {
    if(seen.has(rid)) return
    seen.add(rid)
    const r=records[rid], d=r.dates
    const event=(day,date_kind,label)=>{if(day) entries.push({date:day,date_kind,label:label+' at '+display(r.address),rid})}
    event(d.received,'exact','State application received')
    event(d.original_issue||d.effective,'exact',d.original_issue?'State license first issued':'State license effective')
    if(d.seen_after) event(d.seen_by,'window','City application '+windowText(d))
    if(d.first_inspection && atFiling.has(rid)) entries.push({date:d.first_inspection,date_kind:'since_at_least',label:inspected(d.first_inspection,atFiling.get(rid)),rid})
    else if(d.first_inspection) event(d.first_inspection,'since_at_least','Place '+since(d.first_inspection))
    if(r.inspection_rid) add(r.inspection_rid)
  }
  for(const f of lead.filings) for(const rid of f.signals) add(rid)
  for(const x of lead.existing) add(x.rid)
  return entries.sort((a,b)=>cmp(a.date,b.date)||cmp(a.rid,b.rid))
}
export function describe(lead,records,nextDate,managerLinks,priorInspection) {
  const {tier,newest,filings,existing}=lead
  const franchise=lead.class==='franchise'
  const caveat=managerLinks.size?'A hired manager can run places for different companies.':
    franchise?(tier==='verified'?'The link covers units of the same licensee only.':'A brand match does not link other franchise units.'):
    tier==='probable'?'Related names suggest a link but do not establish a common operator.':
    tier==='name_only'?'A name match alone does not establish a common operator.':''
  const live=filings.flatMap(f=>f.active_links)
  const nearby=live.filter(k=>k.type==='near_site')
  const inspections=filings.map(f=>records[f.signals[0]]).filter(s=>s.inspection_rid)
  const local=filings.find(f=>f.signals.includes(newest.rid))
  const primary=records[local?.signals[0]]
  const port=primary&&airport(primary)
  const airportWarning='The address names the airport only. The records do not say which space.'
  const inspectionNotes=inspections.map(s=>{
    const day=records[s.inspection_rid].dates.first_inspection
    return 'The city already inspects a place with this name at '+s.address+'. The first inspection was on '+date(day)+
      (day<s.dates.received?', before the application. This can be an existing place asking for a license.':'.')
  })
  const uncertainty=[UNCERTAINTY_LINE,caveat,...inspectionNotes,local&&!newest.date&&!local.second_source?'The filing has no received date or second source.':'',
    port?.bare?airportWarning:'',
    otherPlaces(lead)].filter(Boolean).join(' ')
  const r=records[newest.rid]
  if(!r) return {why_now:{text:lead.state_reason,source_name:'',source_url:'',date_text:'',uncertainty},
    timeline:[],brief:[],draft:{subject:'',body:'',claims:[]},follow_up:{date:null,next_step:'Review the corrections before taking action.'}}
  const address=display(r.address), name=display(r.trade_name), d=r.dates
  const city=r.src==='dohmh_uninspected'
  const statement=city?name+' at '+address+' is on the city’s list of permit applications not yet inspected.':
    r.trade_name===r.legal_name&&lead.trade_name!==name?'The liquor license application for '+address+' lists '+name.replace(/\.$/,'')+'.':
    name+' has an application on file for a liquor license at '+address+'.'
  const timing=city?'The listing was '+when(r)+'.':d.received?'The state received it on '+date(d.received)+'.':
    'The state record has no received date.'
  const brief=[], claims=[]
  function fact(id,text,record,support=[record.rid]) {
    brief.push({id,text,supported_by:support,...source(record)})
  }
  function claim(id,text,support) {
    claims.push({id,text,supported_by:support})
  }
  fact(r.rid+'/filing',statement,r)
  fact(r.rid+'/date',timing,r,filings.flatMap(f=>f.signals).filter(id=>records[id].src===r.src&&when(records[id])===when(r)))
  if(!city) fact(r.rid+'/stage','The state lists the application at '+address+' as '+r.status+'.',r)
  const title=city?'City permit application':'Liquor license application'
  const intro=city?'The New York City Health Department lists a permit application for '+address+'. '+timing:
    "The State Liquor Authority's public list of pending applications shows "+(priorInspection?'a liquor license application for ':'one for ')+address+
    (d.received?', received '+date(d.received)+'.':'. The list gives no received date.')
  claim(r.rid+'/source',intro,[r.rid])
  for(const filing of inspections) {
    const inspection=records[filing.inspection_rid]
    if(brief.length<8) fact(inspection.rid+'/inspection',inspected(inspection.dates.first_inspection,filing.address),inspection,[filing.rid])
  }
  for(const f of filings) {
    const s=records[f.signals[0]]
    if(brief.length<8&&s.rid!==r.rid&&f.active_links.some(k=>managerLinks.has(k.lid)))
      fact(s.rid+'/applicants','The application for '+s.address+' lists '+s.legal_name+'.',s)
  }
  if(managerLinks.size&&brief.length<8&&!existing.slice(0,8-brief.length).some(e=>managerLinks.has(e.lid))) {
    const link=live.find(k=>managerLinks.has(k.lid))
    const filing=filings.find(f=>f.active_links.includes(link))
    fact(link.lid+'/manager','For '+filing.address+', '+link.evidence,records[link.to],[link.lid])
  }
  const bare=filings.map(f=>records[f.signals[0]]).find(s=>airport(s)?.bare)
  if(bare&&brief.length<8) fact(bare.rid+'/campus',display(bare.address)+'. '+airportWarning,bare)
  const paired=filings.find(f=>f.second_source)
  if(paired&&brief.length<8) {
    const u=records[paired.signals.find(id=>records[id].src==='dohmh_uninspected')]
    fact(u.rid+'/city','The city also lists a permit application at '+display(u.address)+' as not yet inspected.',u)
  }
  const airportLinks=port?local.active_links.filter(k=>k.type==='same_licensee'&&airport(records[k.to])?.name===port.name):[]
  const campusClaim=airportLinks.length?'The listed licensee holds '+airportLinks.length+' other license'+(airportLinks.length===1?'':'s')+' at '+port.name+'.':''
  if(campusClaim&&brief.length<8) fact(primary.rid+'/licenses',campusClaim,records[airportLinks[0].to],airportLinks.map(k=>k.lid))
  for(const e of existing.slice(0,8-brief.length)) {
    const link=live.find(k=>k.lid===e.lid)
    const target=records[e.rid]
    const support=live.filter(k=>k.type===link.type&&k.to===e.rid&&k.evidence===link.evidence).map(k=>k.lid)
    fact(e.lid+'/match',managerLinks.has(link.lid)||link.evidence.startsWith('One of the applicants')?link.evidence:
      (airport(target)?'The license record lists ':'The other address is ')+display(target.address)+'. '+link.evidence,target,support)
  }
  const places=existing.map(e=>({record:records[e.rid],distance:km(local,records[e.rid])??Infinity}))
    .sort((a,b)=>a.distance-b.distance||cmp(a.record.rid,b.record.rid))
  if(priorInspection) {
    claim(r.rid+'/scope','The listing gives no details about how you handle your accounting.',[r.rid])
  } else if(campusClaim) {
    claim(primary.rid+'/campus/'+airportLinks.length,campusClaim,airportLinks.map(k=>k.lid))
  } else if(places.length) {
    const sameLicense=existing.every(e=>local.active_links.some(k=>k.to===e.rid&&k.type==='same_licensee'))
    const n=places.length, addressText=display(places[0].record.address)
    const nearest=places[0].distance===Infinity?'including':places.at(-1).distance===Infinity?'the nearest mapped one at':'the nearest at'
    const locations=n===1?addressText:n+(places.some(p=>airport(p.record))?' locations including airport campuses, ':' other addresses, ')+nearest+' '+addressText
    const joint=local.active_links.some(k=>k.evidence.startsWith('One of the applicants'))
    const match=lead.tier_label===managerLabel?'A named manager appears on more than one public record. I cannot tell whether the businesses are related.':
      sameLicense?(joint?'One company on the filing also appears on state license records at ':'The state lists the same licensee at ')+locations+'.'+(franchise?' This link covers units of the same licensee only.':''):
      'I found possible matches at '+locations+'. I cannot tell whether the businesses are related.'
    const note=nearby.length?' I excluded nearby records that may describe the same site.':''
    claim(r.rid+'/comparison/'+n,match+note,live.map(k=>k.lid))
  } else {
    const link=live.find(k=>k.type!=='near_site')??nearby[0]
    const target=records[link.to]
    const caution=link.type==='near_site'?'The record at '+display(target.address)+' may refer to the same site.':
      link.evidence.startsWith('The company stem ')?'The name at '+target.address+' resembles the company name on the filing. I cannot tell whether the businesses are related.':
      'I saw the same name at '+display(target.address)+'. I cannot tell whether the businesses are related.'
    if(brief.length<8) fact(link.lid+'/evidence',caution,target,[link.lid])
    claim(link.lid+'/comparison',caution,[link.lid])
  }
  claim(r.rid+'/question','The public records do not tell me your plans. I would like to learn how you track costs by location. Who handles the books for this address?\n\n[Say who you are and which firm you are with]',filings.map(f=>f.signals[0]))
  const next_step=lead.state==='review'?'Check the filing and verify the operator before contacting anyone.':
    'Call the office and ask who handles the books for the filing address.'
  return {why_now:{text:statement+' '+timing,...source(r),uncertainty},timeline:timeline(lead,records),brief,
    draft:{subject:title+' at '+address,body:claims.map(c=>c.text).join('\n\n'),claims},follow_up:{date:nextDate,next_step}}
}
