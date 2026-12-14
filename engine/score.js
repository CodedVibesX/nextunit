import {shift} from './normalize.js'

export const age=(asOf,date)=>(Date.parse(asOf)-Date.parse(date))/86400000
export function priority(asOf,newest,record,existing,filings,tier,category,managerOnly=false) {
  const parts=[]
  const add=(key,label,points,max,why)=>parts.push({key,label,points,max,why})
  const days=age(asOf,newest.date)
  const window=newest.date_kind==='window'
  const missing=!newest.date
  const recency=missing?4:window?16:days<=30?30:days<=90?22:days<=180?14:days<=365?8:3
  add('recency','Recency',recency,30,missing?'No received date is available.':window?
    'The city listing first appears between the two snapshots.':'The state received the application '+days+' days before the snapshot.')
  const supported=filings.some(f=>f.active_links.some(k=>k.type!=='near_site'))
  add('link','Link strength',supported?{verified:30,probable:18,name_only:6}[tier]:0,30,
    !supported?'No separate location is established.':managerOnly?'A named manager appears on two state records.':tier==='verified'?'Two state records name the same company.':tier==='probable'?
    'A distinctive part of a company name matches another company or trade name.':'Only the name matches.')
  const size=existing===0?0:existing===1?14:existing<10?20:existing<25?10:2
  add('size','Location count',size,20,existing+' linked location'+(existing===1?'':'s')+'. This fit band is an assumption a rep lead can change in engine/score.js.')
  const second=filings.some(f=>f.second_source)
  add('second_source','Second source',second?10:0,10,second?'A city application matches a new state filing address.':'No filing has both sources.')
  const stage=record?.src==='dohmh_uninspected'?4:({'Conditionally Approved':10,'Under Review':7,IntakeComplete:5,Reconsideration:3}[record?.status]??0)
  add('stage','Filing stage',stage,10,record?'The filing status is '+record.status+'.':'No filing remains.')
  const penalty=['national_chain','concession'].includes(category)?-40:category==='franchise'&&tier!=='verified'?-15:0
  add('class','Account class',penalty,0,penalty===-40?'National chains, concessions and venues receive a 40 point deduction.':
    penalty?'A franchise without a licensee match receives a 15 point deduction.':'No class deduction applies.')
  const score=record?Math.max(0,parts.reduce((n,p)=>n+p.points,0)):0
  return {score,score_parts:parts,date:shift(asOf,score>=70?2:score>=50?5:10)}
}
