import {cmp,addressKey,samePlace,formatDate,companyParts,sharedCompany,display} from './normalize.js'
import {classify,venueReason,accountTitle} from './lists.js'
import {ranking} from './model.js'
import {priority,age} from './score.js'
import {describe,labels,managerLabel} from './text.js'

function deduplicate(links,records) {
  const seen=new Set(), places=[]
  for(const {to:rid,type:link_type,lid} of links) {
    if(seen.has(rid)) continue
    seen.add(rid)
    const r=records[rid],key=addressKey(r)
    if(!places.some(p=>samePlace(r,p.r,key,p.key))) places.push({key,r,entry:{rid,link_type,lid}})
  }
  return places.map(p=>p.entry)
}
function newestOf(f,records) {
  const record=records[f.signals[0]]
  const window=f.signals.map(id=>records[id]).find(r=>r.dates.seen_after)
  if(record.dates.received) return {rid:record.rid,date:record.dates.received,date_kind:'received'}
  if(window) return {rid:window.rid,date:window.dates.seen_by,date_kind:'window'}
  return {rid:record.rid,date:null,date_kind:'unknown'}
}
const newestFirst=(a,b)=>cmp(b.date||'',a.date||'')||cmp(a.date_kind,b.date_kind)||cmp(a.rid,b.rid)
const order=(a,b)=>b.score-a.score||cmp(b.newest.date||'',a.newest.date||'')||
  cmp(a.trade_name.toUpperCase(),b.trade_name.toUpperCase())||cmp(a.cid,b.cid)
export function derive(model,corrections=[],opts={}) {
  const {records,meta:{as_of}}=model
  const leads=[],review=[],rejected=[]
  const counts={...model.screen,leads:0,verified:0,probable:0,rep_confirmed:0,review:0,rejected_by_rep:0,
    class_group:0,class_franchise:0,class_national_chain:0,class_concession:0,new_7d:0,new_30d:0,new_90d:0,links_rejected:0}
  const changes=Object.groupBy(corrections,x=>x.cid)
  for(const candidate of model.candidates) {
    const {cid}=candidate, edits=changes[cid]??[]
    const reject=edits.some(c=>c.type==='reject_account')
    const rejectedIds=new Set(edits.filter(c=>c.type==='reject_link').map(c=>c.lid))
    const retired=new Set()
    if(rejectedIds.size) for(const f of candidate.filings) {
      for(const link of f.links) if(rejectedIds.has(link.lid)) retired.add(link.to)
    }
    const filings=[]
    for(const {links,...f} of candidate.filings) {
      const active_links=[],rejected_links=[]
      for(const link of links) {
        if(retired.has(link.to)) {rejected_links.push(link); counts.links_rejected++}
        else active_links.push(link)
      }
      if(reject||!active_links.length||edits.some(c=>c.type==='reject_filing'&&c.fid===f.fid)) continue
      const src=new Set(f.signals.map(id=>records[id].src))
      filings.push({...f,signals:[...f.signals],duplicates:[...f.duplicates],active_links,rejected_links,
        second_source:src.has('sla_pending')&&src.has('dohmh_uninspected')})
    }
    const regular=filings.filter(f=>!venueReason(records[f.signals[0]]))
    const preferred=regular.length?regular:filings
    const newest=preferred.map(f=>newestOf(f,records)).sort(newestFirst)[0]??{rid:null,date:null,date_kind:'unknown'}
    const primary=records[newest.rid]
    const head=filings.find(f=>f.signals.includes(newest.rid))
    const inspection=filings.map(f=>records[f.signals[0]]).find(s=>{
      const first=records[s.inspection_rid]?.dates.first_inspection
      return first&&first<(s.dates.received||as_of)
    })
    const nearbyOnly=filings.some(f=>f.active_links.every(k=>k.type==='near_site'))
    const links=filings.flatMap(f=>f.active_links).filter(k=>k.type!=='near_site')
      .sort((a,b)=>ranking.indexOf(a.type)-ranking.indexOf(b.type))
    // A direct license elsewhere on a multi filing account cannot turn a
    // manager contract at this filing into proof of a shared licensee.
    let operator,managerOnly=false,managerLinks=new Set()
    for(const f of filings) {
      const source=records[f.signals[0]]
      const parts=companyParts(source.legal_name)
      if(!parts.length) continue
      const matches=[]
      for(const k of f.active_links) {
        if(k.type!=='same_licensee'&&k.type!=='same_trade_name_pattern') continue
        const target=records[k.to]
        if(parts.length===1&&!parts[0].manager&&!/\bas\s+(mgr|manager)\b/i.test(target.legal_name)) continue
        const shared=sharedCompany(parts,companyParts(target.legal_name))
        if(shared) matches.push(shared)
        if(shared?.managed) managerLinks.add(k.lid)
      }
      if(matches.some(c=>c.managed)&&!f.active_links.some(k=>k.type==='same_licensee')) managerOnly=true
      if(parts.length>1&&source.trade_name===source.legal_name&&matches.length&&matches.every(c=>c.key===matches[0].key))
        operator??=matches[0]
    }
    const tier=managerOnly?'probable':links[0]?.type==='same_licensee'?'verified':links[0]?.type==='same_trade_name_pattern'?'probable':'name_only'
    const counted=links.filter(k=>k.type==='same_licensee'||(tier==='probable'&&k.type==='same_trade_name_pattern'))
    const existing=deduplicate(counted,records)
    const missingDate=!!head&&!newest.date&&!head.second_source
    const rep_confirmed=!!head&&(!!inspection||tier==='name_only'||nearbyOnly||missingDate)&&edits.some(c=>c.type==='confirm_account')
    const category=classify(filings.map(f=>records[f.signals[0]]),existing.map(e=>records[e.rid]))
    const tier_label=rep_confirmed?'Confirmed by rep':managerOnly?managerLabel:labels[tier]
    let state='lead',state_reason=tier_label
    if(!head) {
      state='rejected'
      state_reason=reject?'The rep rejected this account.':"No supported match is left after the rep's corrections."
    } else if(inspection&&!rep_confirmed) {
      state='review'
      const date=formatDate(records[inspection.inspection_rid].dates.first_inspection)
      const where=filings.length>1?display(inspection.address):'this address'
      state_reason='The city inspected a place with this name at '+where+' on '+date+
        (inspection.dates.received?', before the application.':'. The application date is unavailable.')+' This can be an existing place asking for a license.'
    } else if(nearbyOnly&&!rep_confirmed) {
      state='review';state_reason='The only linked address is within 150 meters of the filing. This can be the same site.'
    } else if(missingDate&&!rep_confirmed) {
      state='review';state_reason='The filing has no received date or second source.'
    } else if(tier==='name_only'&&!rep_confirmed) {
      state='review';state_reason='Only the name matches. Check the operator before outreach.'
    }
    const {date,score,score_parts}=priority(as_of,newest,primary,existing.length,filings,tier,category.class,managerOnly)
    const lead={cid,trade_name:head?accountTitle(records[head.signals[0]],operator):candidate.trade_name,...category,state,state_reason,tier,
      tier_label,rep_confirmed,licensee:records[head?.signals[0]]?.legal_name??null,
      filings,existing,existing_count:existing.length,newest,score,score_parts}
    Object.assign(lead,describe(lead,records,date,managerLinks,!!inspection))
    if(state==='rejected') rejected.push(lead)
    else if(state==='review') review.push(lead)
    else {
      leads.push(lead)
      counts[rep_confirmed?'rep_confirmed':tier]++
      counts['class_'+lead.class]++
      for(const n of [7,30,90]) if(newest.date_kind==='received'&&age(as_of,newest.date)<n) counts['new_'+n+'d']++
    }
  }
  Object.assign(counts,{leads:leads.length,review:review.length,rejected_by_rep:rejected.length})
  return {as_of,leads:leads.sort(order),review:review.sort(order),rejected:rejected.sort(order),counts}
}
