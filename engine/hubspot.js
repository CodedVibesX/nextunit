import {display} from './normalize.js'
import {otherPlaces} from './text.js'

const columns=['Name','Street Address','City','State/Region','Postal Code','Industry','Lifecycle Stage','Lead Status','Company owner',
  'nextunit_key','nextunit_operator_group','nextunit_licensee','nextunit_link_strength','nextunit_class','nextunit_new_addresses',
  'nextunit_existing_locations','nextunit_signal_source','nextunit_signal_date','nextunit_signal_record','nextunit_priority',
  'nextunit_why_now','nextunit_uncertainty','nextunit_follow_up_date','nextunit_next_step','nextunit_source_url']
export function hubspotRows(view,{rep='',today}={}) {
  return view.leads.filter(l=>l.state==='lead').map(l=>{
    const f=l.filings.find(x=>x.signals.includes(l.newest.rid))
    const more=otherPlaces(l)
    const group=l.trade_name+', '+l.existing_count+' linked location'+(l.existing_count===1?'':'s')+(more?'. '+more:'')
    const fields=[l.trade_name,display(f.address),f.boro==='Manhattan'?'New York':f.boro,'NY',f.zip,'Restaurants','lead','NEW',rep,
      l.cid,group,display(l.licensee),
      l.tier_label,l.class,l.filings.length,l.existing_count,l.why_now.source_name,l.newest.date,l.newest.rid,l.score,
      l.why_now.text,l.why_now.uncertainty,l.follow_up.date,l.follow_up.next_step,l.why_now.source_url]
    return Object.fromEntries(columns.map((c,i)=>[c,String(fields[i]??'')]))
  })
}
function cell(value) {
  let s=String(value??'').replace(/\r\n?|\n/g,'\r\n')
  if(/^\s*[=+@-]/.test(s)) s="'"+s
  return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s
}
export function toCsv(rows) {
  const keys=rows.length?Object.keys(rows[0]):columns
  return [keys,...rows.map(row=>keys.map(k=>row[k]))].map(line=>line.map(cell).join(',')).join('\r\n')+'\r\n'
}
