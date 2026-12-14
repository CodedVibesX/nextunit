export const clean = s => String(s ?? '').replace(/[\x00-\x1f\x7f-\x9f\s]+/g, ' ').trim()
export const display = clean
const fold = s => clean(s).normalize('NFKD').replace(/\p{M}/gu, '').toUpperCase()
const aliases = { INCORPORATED:'INC', CORPORATION:'CORP', LIMITED:'LTD', COMPANY:'CO' }
export function legalKey(s) {
  return fold(s).replace(/\bLIMITED LIABILITY COMPANY\b/g,'LLC')
    .replace(/\b(?:L[. ]+L[. ]+[CP]|L[. ]+P|I\.N\.C|C\.O\.R\.P|L\.T\.D|C\.O)\b/g, m=>m.replace(/[. ]/g,''))
    .replace(/['’‘.]/g,'').replace(/&/g,' AND ').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
    .split(' ').map(w=>aliases[w] ?? w).join(' ')
}
function stripUnits(s) {
  return s.replace(/(?:\b(?:STORE|UNIT|LOCATION|NO\.?|NUMBER)\s*)?#\s*\d+[A-Z]?\b/gi,' ')
    .replace(/\b(?:STORE|UNIT|LOCATION|NO\.?|NUMBER)\s*\d+[A-Z]?\s*$/i,'').trim()
}
export function accountName(s) {
  return display(stripUnits(clean(s)).replace(/\s+(?:II|III|IV|V|VI|VII|VIII|IX|X)$/i,'').replace(/[,\s-]+$/,'')) || display(s)
}
export function normalizeName(s) {
  const name = stripUnits(fold(s))
  return legalKey(name).replace(/^THE /,'').replace(/ (?:II|III|IV|V|VI|VII|VIII|IX|X)$/,'').trim()
}
export function isCompanyName(s) {
  // COMPANY is a marker anywhere. Its abbreviated form only counts at the end.
  return /\bCOMPANY\b/i.test(s) || /\b(LLC|INC|CORP|LTD|LP|LLP|PLLC|PC|GROUP|HOLDINGS|ENTERPRISES|PARTNERS|ASSOCIATES|TRUST|HOSPITALITY|MANAGEMENT|RESTAURANTS|FOUNDATION|UNIVERSITY|HOSPITAL|CENTER)\b|\bCO$/.test(legalKey(s))
}
// Only split a joint listing if every resulting entity passes the privacy rule.
export function companyParts(s) {
  if(!s) return []
  const role=/[,\s]+AS\s+(?:MGR|MANAGER)\.?$/i
  const parts=clean(s).split(/\s+(?:&|AND)\s+|[;/]/i).map(x=>{
    const label=x.replace(role,'').replace(/^[,\s]+|[,\s]+$/g,'')
    return {label,key:legalKey(label),manager:role.test(x)}
  })
  return parts.every(x=>isCompanyName(x.label))?parts:[{label:s,key:legalKey(s),manager:role.test(s)}]
}
export const companies=s=>companyParts(s).map(x=>x.label)
export function sharedCompany(left,right) {
  let managed
  for(const a of left) for(const b of right) if(a.key===b.key) {
    if(!a.manager&&!b.manager) return {...a,managed:false}
    managed??={...a,managed:true,otherManager:b.manager}
  }
  return managed
}

export function airport(r,extra='') {
  const primary=clean(r.address).toUpperCase()
  const full=primary+' '+clean(extra).toUpperCase()
  const lga=/\b(?:LGA|LA ?GUARDIA AIRPORT)\b/.test(full)
  const jfk=/\b(?:JFK|JOHN F\.? KENNEDY)\b/.test(full)
  if(!lga&&!jfk&&!(/\b(?:TERM(?:INAL)?|AIRPORT)\b/.test(full)&&/^(11430|11434|11371)$/.test(r.zip))) return null
  const name=lga||(!jfk&&r.zip==='11371')?'LaGuardia Airport':'JFK International Airport'
  const term=full.match(/\b(?:TERM(?:INAL)?\s*|T(?=\d))(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|\d+|[A-Z])\b/)?.[1]
  const terminal=({ONE:'1',TWO:'2',THREE:'3',FOUR:'4',FIVE:'5',SIX:'6',SEVEN:'7',EIGHT:'8'})[term]??term
  const space=full.match(/(?:\b(?:SPACES?|SPC|UNIT|GATE)\s*(?:NO\.?\s*)?#?\s*|#\s*)([A-Z]*\s*\d+[A-Z0-9]*(?:[.-]\d+)?)/)?.[1]?.replace(/\s/g,'')
  return {name,terminal,space,bare:!terminal&&!space&&!/\b(?:TERM(?:INAL)?|SPACES?|SPC|UNIT|GATE|BUILDING)\b/.test(primary)}
}
const streets = { STREET:'ST',STR:'ST',AVENUE:'AVE',AV:'AVE', NORTH:'N',SOUTH:'S',EAST:'E',WEST:'W',
  ROAD:'RD',BOULEVARD:'BLVD',PLACE:'PL',PARKWAY:'PKWY',SQUARE:'SQ',DRIVE:'DR',LANE:'LN',CIRCLE:'CIR',PLAZA:'PLZ',
  HIGHWAY:'HWY',TERRACE:'TER',COURT:'CT',BWAY:'BROADWAY',TURNPIKE:'TPKE',EXPRESSWAY:'EXPY',
  FIRST:'1',SECOND:'2',THIRD:'3',FOURTH:'4',FIFTH:'5',SIXTH:'6',SEVENTH:'7',EIGHTH:'8',NINTH:'9',TENTH:'10' }
const pairedHouse=/^(\d+)\s*[-–—]\s*(\d+)/
const queensBlock=(zip,first,last)=>/^11[01346]\d\d$/.test(zip)&&first.length<=3&&last.length===2
export function normalizeAddress(s, zip) {
  const postal=clean(zip).slice(0,5)
  const street = fold(s).replace(pairedHouse,(_,first,last)=>queensBlock(postal,first,last)?first+last:first)
    .replace(/^(\d+)[A-Z]\b/,'$1')
    .replace(/\s+A[./]?K[./]?A\.?\s+.*$/,'')
    .replace(/\b(?:J\.?F\.?K\.?|JOHN F\.? KENNEDY)(?: (?:INTERNATIONAL|INT'?L) AIRPORT| AIRPORT)?/g,'JFK')
    .replace(/[\s,]+(?:(?:\d+(?:ST|ND|RD|TH)?|GROUND|FIRST|SECOND|THIRD)\s*(?:FL|FLR|FLOOR)\b|(?:FLR?|FLOOR|SUITE|STE|UNIT|STORE|SPACE|SPC|APT|ROOM|RM|BSMT|BASEMENT|STORE(FRONT)?)\b|#).*$/,'')
    .replace(/\b(\d+)(ST|ND|RD|TH)\b/g,'$1').replace(/^(\d+)([EWNS])(?=\d|\s)/,'$1 $2')
    .replace(/\b([EWNS])(?=\d)/g,'$1 ').replace(/[^A-Z0-9]+/g,' ').trim()
    .split(' ').map(w=>streets[w] ?? w).join(' ')
  return street+'|'+postal
}
export function km(a,b) {
  if (a.lat == null || b.lat == null || a.lon == null || b.lon == null) return null
  return Math.hypot((a.lat-b.lat)*111.195, (a.lon-b.lon)*111.195*Math.cos((a.lat+b.lat)*Math.PI/360))
}
export const addressKey = r => normalizeAddress(r.address,r.zip)
// The public key uses the first number. The filed address retains the other end.
function lastHouse(r,first) {
  const pair=pairedHouse.exec(r.address)
  if(!pair||queensBlock(clean(r.zip).slice(0,5),pair[1],pair[2])) return first
  return Math.max(first,Number(pair[2]))
}
export function samePlace(a,b,ka=addressKey(a),kb=addressKey(b)) {
  if(a.src==='sla_active'&&b.src==='sla_active') {
    const campus=airport(a)
    if(campus&&campus.name===airport(b)?.name) return true
  }
  if (ka===kb) return !ka.startsWith('|')
  if((!a.zip||!b.zip)&&a.boro&&a.boro===b.boro&&ka.split('|')[0]===kb.split('|')[0]&&!ka.startsWith('|')) return true
  const distance=km(a,b)??Infinity
  if(distance<=0.030000001) return true
  const left=/^(\d+) ([^|]+)\|(.*)$/.exec(ka), right=/^(\d+) ([^|]+)\|(.*)$/.exec(kb)
  if(!left||!right||left[2]!==right[2]) return false
  const x=+left[1],y=+right[1]
  const gap=Math.max(x-lastHouse(b,y),y-lastHouse(a,x),0)
  return (gap===0&&left[3]===right[3])||(gap<=4&&distance<=0.060000001)
}
export const cmp = (a,b) => a<b ? -1 : a>b ? 1 : 0
export const day = s => clean(s).slice(0,10) || null
export const shift = (iso,n) => new Date(Date.parse(iso)+n*86400000).toISOString().slice(0,10)
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
export function formatDate(iso) {
  if (!iso) return 'Date unavailable'
  const [year,month,d] = day(iso).split('-')
  return months[+month-1]+' '+Number(d)+', '+year
}
