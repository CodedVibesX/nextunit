import { normalizeName, legalKey, accountName } from './normalize.js'

const tokens = s => new Set(s.trim().split(/\s+/))
export const GENERIC_TOKENS = tokens('PIZZA PIZZERIA CHINESE CHINA RESTAURANT KITCHEN DELI DELICATESSEN GRILL CAFE COFFEE BAGEL BAGELS '+
  'BURGER BURGERS CHICKEN FRIED FRIES N AND FRESH CRISPY WOK NOODLE NOODLES SUSHI TACO TACOS GYRO GYROS HALAL FOOD FOODS '+
  'HOUSE EXPRESS CORNER SPOT BAR BAKERY KING KINGS GOLDEN GREAT WALL NEW NO MR STAR LUCKY FAMOUS ORIGINAL BEST TASTE OF '+
  'GARDEN DRAGON PALACE JOY HAPPY ROYAL PLUS SLICE SLICES PIE BBQ GOURMET MARKET GROCERY JUICE TEA BUBBLE HOT POT '+
  'DUMPLING DUMPLINGS SEAFOOD FISH WINGS SPICY SPICE SWEET HOME STYLE YUMMY STAND SHOP PLACE TRUCK CART EATS BITES BOX '+
  'STATION HUB LAB BISTRO DINER EATERY CUISINE FUSION ROOM OMAKASE IZAKAYA TAQUERIA TRATTORIA OSTERIA BRASSERIE CANTINA '+
  'PHO BANH BIRRIA TAPAS MEZZE DOSA BIRYANI KEBAB KABAB SHAWARMA FALAFEL AREPA AREPAS RAMEN HOTPOT POKE '+
  'INC CO LLC LTD LP LLP CORP THE GROUP HOLDINGS CLUB ASSOCIATES TRUST HOTEL LOUNGE WINE PUB TAVERN CATERING CATERERS '+
  'RESTAURANTS ICE CAKE CAKES BOWL BOWLS DONUTS CANDY BREAD GRILLE CAFFE DINING UNNAMED APPLICANT TBD NONE NA '+
  'SABOR BISTROT LUCK GOODNESS RESTAURANTE FOUNDATION MEDICAL CANCER HOSPITAL UNIVERSITY SCHOOL MANAGER MGR')
export const PLACE_WORDS = tokens('STATEN ISLAND BRONX BROOKLYN BKLYN QUEENS MANHATTAN HARLEM NORTH SOUTH EAST WEST STREET AVENUE '+
  'BOULEVARD ROAD PLACE SQUARE PARK SLOPE HEIGHTS HILL VILLAGE CITY YORK DOWNTOWN UPTOWN MIDTOWN WILLIAMSBURG BUSHWICK '+
  'GREENPOINT TRIBECA SOHO NOHO NOLITA CHELSEA ASTORIA FLUSHING JACKSON BAY RIDGE SUNSET TERMINAL STATION PLAZA CENTER '+
  'CENTRE BROADWAY LEXINGTON AMSTERDAM COLUMBUS MADISON FULTON CANAL ATLANTIC CARIBBEAN MEXICAN ITALIAN THAI INDIAN '+
  'JAPANESE KOREAN VIETNAMESE GREEK TURKISH LEBANESE PERUVIAN COLOMBIAN DOMINICAN JAMAICAN HAITIAN SOUL AMERICAN FRENCH '+
  'SPANISH LATIN ASIAN AFRICAN ETHIOPIAN AFGHAN KOSHER VEGAN CUBAN PUERTO RICAN MEDITERRANEAN EASTERN PAKISTANI '+
  'BANGLADESHI NEPALI TIBETAN SICHUAN SZECHUAN CANTONESE SHANGHAI TAIWANESE NATIONAL INTERNATIONAL GLOBAL ENTERPRISE '+
  'ENTERPRISES MANAGEMENT HOSPITALITY VENTURES CAPITAL BRANDS PARTNERS SERVICES TRADING EXCHANGE CREAM '+
  'NY NYC USA AVE BLVD STREET ST SQ RD DRIVE LANE BROADWAY HUDSON UNION BEACH LOWER UPPER FIRST SECOND THIRD FOURTH FIFTH SIXTH SEVENTH EIGHTH NINTH TENTH LITTLE ITALY')
export const GENERIC_NAMES = ['POKE BOWL','TASTE OF CHINA','LUCKY STAR','MR PIZZA','NO 1 CHINESE RESTAURANT','OASIS CAFE',
  'KENNEDY FRIED CHICKEN','COOKIES N CREAM','MARIOS PIZZA','CROWN FRIED CHICKEN','GOLDEN KRUST CARIBBEAN BAKERY AND GRILL',
  'CHINA KING','NEW YORK PIZZA','GREAT WALL','CHINA WOK','CHINA GARDEN','GOLDEN DRAGON','JOES PIZZA','NO NAME','TO BE DETERMINED',
  'KENNEDY CHICKEN','CROWN CHICKEN','LITTLE ITALY PIZZA','LUNA PIZZA','LA ESTRELLA RESTAURANT','EL RANCHERO','PRIVATE ROOM NYC']
const franchises = /^(IHOP|DUNKIN|SUBWAY|MCDONALDS|BURGER KING|POPEYES|WINGSTOP|DOMINOS|PAPA JOHNS|GOLDEN KRUST|APPLEBEES|BUFFALO WILD WINGS|FIVE GUYS|JERSEY MIKES|CRUMBL|DAVES HOT CHICKEN|CARVEL|BASKIN ROBBINS|TIM HORTONS|KRISPY KREME|CHECKERS|WENDYS|KFC|KENTUCKY FRIED CHICKEN|TACO BELL|PIZZA HUT|LITTLE CAESARS|JOLLIBEE|PARIS BAGUETTE|TOUS LES JOURS|7 ELEVEN|7ELEVEN|CHICK FIL A|SMOOTHIE KING|PANDA EXPRESS|AUNTIE ANNES|NATHANS FAMOUS|BUBBLE TEA KUNG FU|KUNG FU TEA|GONG CHA|PLAYA BOWLS|COLD STONE|QUIZNOS|JAMBA|PANERA BREAD|CHURCHS CHICKEN)\b/
const national = /^(CHIPOTLE|STARBUCKS|SHAKE SHACK|SWEETGREEN|CAVA|DIG INN|WHOLE FOODS|RAISING CANES|CHEESECAKE FACTORY|OLIVE GARDEN|BLUE BOTTLE COFFEE|PRET A MANGER|LIFE TIME)\b/
const venue = /\b(AIRPORT|TERMINAL[S\d]*|JFK|LAGUARDIA|LA GUARDIA|LGA|STADIUM|ARENA|CITI FIELD|MADISON SQUARE GARDEN|BARCLAYS|PENN STATION|GRAND CENTRAL|CONCESSIONS?)\b/
const operators = /\b(SSP AMERICA|HMS ?HOST|OTG|DELAWARE NORTH|ARAMARK|LEVY|SODEXO|COMPASS|LEGENDS|SWEET HOSPITALITY GROUP|GREAT PERFORMANCES|RESTAURANT ASSOCIATES|FLIK|UNION SQUARE EVENTS|HUDSON YARDS CATERING|CONSTELLATION CULINARY|PROOF OF THE PUDDING|CENTERPLATE|GUCKENHEIMER|EUREST|BON APPETIT MANAGEMENT)\b/
const institution = /\b(HOSPITAL|MEDICAL CENTER|CANCER CENTER|UNIVERSITY|COLLEGE|SCHOOL|MUSEUM|PLAYHOUSE|CINEMA|GYM|FITNESS|[A-Z]*PICKLE(?:BALL)?|GOLF|BOWLING|TENNIS|COUNTRY CLUB|YACHT CLUB)\b/
export function venueReason(r) {
  const name=legalKey([r.trade_name,r.legal_name].join(' '))
  const operator=name.match(operators)
  if(operator) return 'The name matches '+operator[0]+' on the food service operator list.'
  if(r.src?.startsWith('sla')&&/^(hotel|club|for-profit club|corporate dining)$/i.test(r.kind))
    return 'The state lists the filing as '+r.kind.replace('-',' ')+'.'
  const site=(name+' '+legalKey(r.address)).match(venue)
  if(site) return 'The name or address includes the venue term '+site[0]+'.'
  const term=name.match(institution) || (!/^restaurant$/i.test(r.kind)&&name.match(/\bTHEAT(?:ER|RE)S?\b/))
  if(term) return 'The name includes the institution or venue term '+term[0]+'.'
}
export function words(key) {
  return key.split(' ').filter(w=>!GENERIC_TOKENS.has(w) && !PLACE_WORDS.has(w) && /[A-Z]{3,}/.test(w))
}
// Site history compares each business or company name separately. A shared
// food style, building or street must not turn two tenants into one business.
const siteTerms=tokens('DEKALB SKYVIEW TIMES NOMAD FOREST POCHA NUEVO NUEVA PASTA NATURAL HALL TOWER TOWERS MALL BUILDING HILLS PENN POINT YARDS CENTER CENTRE REST DEL LOS LAS PLACE LIC DUMBO FLATIRON BOWERY GALLERIA COURT CONCOURSE INN')
const singular=w=>w.replace(/([A-Z]{2,}[^SIU])S$/,'$1')
export function siteBrands(names,address,extra) {
  const street=new Set(legalKey(address).split(' '))
  // A second address line or a joint company can identify the landlord.
  for(const name of [...names,legalKey(extra)]) {
    const venue=name.match(/(?:^|\bAT )(.*?)(?: MARKET HALL| FOOD HALL| MALL| SHOPPING CENTER| TOWERS?)\b/)
    if(venue) for(const w of venue[1].split(' AT ').at(-1).split(' ')) street.add(w)
  }
  return names.map(name=>words(name).filter(w=>!street.has(w)&&!siteTerms.has(w)).map(singular)).filter(a=>a.length)
}
export function sameBrand(x,y) {
  const street=new Set(legalKey(x.r.address).split(' ').map(singular))
  return x.brands.some(a=>y.brands.some(raw=>{
    const b=raw.filter(w=>!street.has(w))
    return b.length&&(a.every(w=>b.includes(w))||b.every(w=>a.includes(w)))
  }))
}
export function distinctive(key) {
  if(franchises.test(key)||national.test(key)) return true
  return !GENERIC_NAMES.some(n=>key===n||key.startsWith(n+' ')) && words(key).length>0
}
export const food = s => /^(restaurant|food & beverage business|summer restaurant|(?:summer|winter) food & beverage business|tavern miscellaneous|cabaret|catering establishment|corporate dining|hotel|club|for-profit club)$/i.test(s?.trim())
const endings=tokens('LLC PLLC LTD PC LP LLP CORP INC CO LIC NYC BK BKLYN NY UES UWS DUMBO NOMAD FLATIRON LES FIDI WMB WILLIAMSBURG CHELSEA SOHO NOHO NOLITA TRIBECA GREENPOINT ASTORIA MIDTOWN UPTOWN DOWNTOWN HARLEM BOWERY BRONX QUEENS BROOKLYN MANHATTAN MADISON LEXINGTON BROADWAY COLUMBUS AMSTERDAM FULTON CANAL HUDSON AVE AVENUE ST STREET ROAD RD PARK PLAZA EAST WEST NORTH SOUTH AT')
const weakStem=/^(?:GOOD LUCK|ST JAMES|GOOD TASTE RESTAURANT|LIGHTHOUSE|BISTROT|BREEZE)$/
export function stemName(s,address='') {
  const parts=normalizeName(s).split(' ')
  const street=new Set(legalKey(address).split(' '))
  if(parts.at(-2)==='SQUARE'&&parts.at(-3)==='TIMES') {
    street.add('TIMES')
    street.add('SQUARE')
  }
  while(parts.length>1 && (endings.has(parts.at(-1))||street.has(parts.at(-1))||/^(?:\d+(?:ST|ND|RD|TH)?|I{1,3}|IV|VI{0,3}|IX|X)$/.test(parts.at(-1)))) parts.pop()
  return parts.join(' ')
}
const acronyms=tokens('BBQ NYC NY USA JFK LGA SSP OTG F&B LIC UES UWS INT')
export function accountTitle(record,operator) {
  if(operator) return operator.label
  if(!record.legal_name||record.trade_name!==record.legal_name) return accountName(record.trade_name)
  const stem=stemName(record.legal_name,record.address)
  const filed=new Set(record.legal_name.split(/[^A-Za-z0-9]+/))
  const title=stem.split(' ').map(w=>w.length<=3&&filed.has(w)&&(acronyms.has(w)||/\d/.test(w))?
    w:w.slice(0,1)+w.slice(1).toLowerCase()).join(' ')
  return record.legal_name.includes('&')?title.replace(' And ',record.legal_name.includes(' & ')?' & ':'&'):title
}
export function brandStem(s,address='') {
  const stem=stemName(s,address)
  const distinct=words(stem)
  // Initials followed only by generic terms are weak evidence across brands.
  if(!distinctive(stem)||!distinct.length||weakStem.test(stem)||(!stem.includes(' ')&&stem.length<6)||
    (distinct.length===1&&distinct[0].length<=3)) return ''
  return stem
}
export function classify(signals, existing) {
  const regular=signals.filter(r=>!venueReason(r))
  const venues=signals.length-regular.length
  if(venues && !regular.length) return {class:'concession',class_reason:venueReason(signals[0])}
  const result=classifyRegular(regular,existing)
  if(venues) result.class_reason=venues+' of '+signals.length+' filings '+(venues===1?'sits':'sit')+' at an airport or venue.'
  return result
}
function classifyRegular(signals,existing) {
  const names=signals.map(r=>normalizeName(r.trade_name))
  const companies = new Map()
  for (const r of existing) if(r.legal_name) {
    const key=legalKey(r.legal_name)
    companies.set(key,(companies.get(key)??0)+1)
  }
  if (signals.some(r=>companies.get(legalKey(r.legal_name))>=25))
    return {class:'national_chain',class_reason:'At least 25 active addresses match the licensee.'}
  if (names.some(n=>national.test(n))) return {class:'national_chain',class_reason:'The trade name matches the national chain list.'}
  if (names.some(n=>franchises.test(n))) return {class:'franchise',class_reason:'The trade name matches the franchise list.'}
  return {class:'group',class_reason:'No chain, franchise or concession rule applies.'}
}
