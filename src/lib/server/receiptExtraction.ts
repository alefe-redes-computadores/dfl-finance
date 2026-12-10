import {normalizeAiText,normalizeCivilDate,normalizeReceiptCategory} from './aiSafety'
import type {ReceiptOcrData,ReceiptOcrItem} from '../receiptOcrDraft'

export const MAX_RECEIPT_ITEMS=120
function decimal(value:unknown,max:number):number|null {
 if(typeof value!=='number' && typeof value!=='string')return null
 const raw=typeof value==='string'?value.trim():String(value)
 if(!/^\d+(?:[.,]\d{1,4})?$/.test(raw))return null
 const number=Number(raw.replace(',','.'))
 return Number.isFinite(number)&&number>=0&&number<=max?number:null
}
function money(value:unknown):number|null {
 const n=decimal(value,100000000)
 return n===null?null:Math.round(n*100)/100
}
function text(value:unknown,max:number):string {
 return normalizeAiText(value,max).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim()
}
function folded(value:string):string {
 return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g,' ').trim()
}
/** A numeric CNPJ checksum is not proof of a company's identity. No external registry is queried. */
export function receiptCnpj(value:unknown):string|null {
 if(typeof value!=='string'||! /^[\d./\-\s]+$/.test(value))return null
 const digits=value.replace(/\D/g,'')
 if(digits.length!==14||/^(\d)\1{13}$/.test(digits))return null
 const check=(base:string)=>{const weights=base.length===12?[5,4,3,2,9,8,7,6,5,4,3,2]:[6,5,4,3,2,9,8,7,6,5,4,3,2];const rem=base.split('').reduce((sum,c,i)=>sum+Number(c)*weights[i],0)%11;return rem<2?0:11-rem}
 if(check(digits.slice(0,12))!==Number(digits[12])||check(digits.slice(0,13))!==Number(digits[13]))return null
 return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5')
}
export function normalizeReceiptMerchant(value:unknown):string|null {
 const raw=text(value,200)
 if(!raw)return null
 const stripped=raw.replace(/\s*[,.-]?\s+(?:LTDA\.?|LIMITADA|S\.?\s*A\.?|EIRELI|EPP|ME)\s*$/i,'').trim()
 const key=folded(stripped)
 // Only explicit merchant-name evidence. Do not guess a chain from a CNPJ or a product.
 if(/^(?:mart minas|martminas)(?: (?:distribuicao|atacado|varejo|atacarejo|comercio|atacado e varejo))*$/.test(key))return 'Mart Minas'
 if(/^(?:atacadao|atacadao comercio de generos alimenticios|atacadao distribuidora)$/.test(key))return 'Atacadão'
 if(/^(?:carrefour|carrefour comercio e industria|carrefour hipermercado|hipermercado carrefour)$/.test(key))return 'Carrefour'
 if(!stripped)return null
 if(stripped===stripped.toLocaleUpperCase('pt-BR'))return stripped.toLocaleLowerCase('pt-BR').replace(new RegExp('(^|\\s)(\\p{L})','gu'),(_,space,letter)=>space+letter.toLocaleUpperCase('pt-BR')).slice(0,160)
 return stripped.slice(0,160)
}
export function normalizeReceiptExtraction(value:unknown):ReceiptOcrData {
 const row=value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{}
 const rawItems=Array.isArray(row.items)?row.items:[]
 const items:ReceiptOcrItem[]=[]
 let incomplete=row.items_incomplete===true||rawItems.length>MAX_RECEIPT_ITEMS
 for(const raw of rawItems.slice(0,MAX_RECEIPT_ITEMS)){
   if(!raw||typeof raw!=='object'||Array.isArray(raw)){incomplete=true;continue}
   const item=raw as Record<string,unknown>,name=text(item.name,140)
   if(!name){incomplete=true;continue}
   const quantity=decimal(item.quantity,1000000)
   const unit=text(item.unit,12)
   const discount=money(item.discount)
   items.push({name,quantity:quantity&&quantity>0?quantity:null,unit:new RegExp('^[\\p{L}\\d./-]{1,12}$','u').test(unit)?unit:null,total:money(item.total),...(discount===null?{}:{discount})})
 }
 const amount=money(row.amount)
 return {amount:amount&&amount>0?amount:0,date:normalizeCivilDate(row.date),description:normalizeReceiptMerchant(row.merchant_name)||normalizeReceiptMerchant(row.description)||normalizeReceiptMerchant(row.merchant_legal_name),suggested_category:typeof row.suggested_category==='string'&&row.suggested_category.trim()?normalizeReceiptCategory(row.suggested_category):null,merchant_cnpj:receiptCnpj(row.merchant_cnpj),merchant_legal_name:text(row.merchant_legal_name,200)||null,discount_total:money(row.discount_total),items,items_incomplete:incomplete}
}
