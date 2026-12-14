/** OCR produces suggestions only. Never calculates the transaction from line items. */
export type ReceiptOcrItem = { name:string; quantity:number|null; unit:string|null; total:number|null; discount?:number|null }
export type ReceiptOcrData = {
 amount?:number|null; date?:string|null; description?:string|null; suggested_category?:string|null
 merchant_cnpj?:string|null; merchant_legal_name?:string|null; discount_total?:number|null
 items?:ReceiptOcrItem[]; items_incomplete?:boolean
}
const brMoney = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'})
const brQuantity = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:4})
export function formatReceiptItem(item:ReceiptOcrItem):string {
 const quantity=item.quantity===null?'':brQuantity.format(item.quantity)+(item.unit?' '+item.unit:'')+' × '
 return '• '+quantity+item.name+(item.total===null?'':' — '+brMoney.format(item.total))+(item.discount!=null?' (desconto impresso: '+brMoney.format(item.discount)+')':'')
}
export function receiptItemNotes(data:ReceiptOcrData):string {
 const lines=(data.items||[]).map(formatReceiptItem)
 if(!lines.length&&!data.merchant_cnpj&&!data.merchant_legal_name&&data.discount_total==null&&!data.items_incomplete)return ''
 return ['Cupom fiscal'+(data.description?' · '+data.description:''),...(data.merchant_legal_name?['Razão social impressa: '+data.merchant_legal_name]:[]),...(data.discount_total!=null?['Desconto total impresso: '+brMoney.format(data.discount_total)]:[]),...(data.merchant_cnpj?['CNPJ informado no cupom: '+data.merchant_cnpj]:[]),...(lines.length?['Itens identificados:',...lines]:[]),...(data.items_incomplete?['Leitura parcial dos itens. Confira o comprovante original.']:[])].join('\n')
}
export function appendReceiptNotes(existing:string, extracted:string):string {
 if(!extracted || existing.includes(extracted))return existing
 return existing.trim()?existing+'\n\n'+extracted:extracted
}

/** Only remove intact notes actually inserted by OCR; preserve edited text. */
export function removeReceiptNotes(existing:string, inserted:string):string {
 if(!inserted)return existing
 if(existing===inserted)return ''
 if(existing.endsWith('\n\n'+inserted))return existing.slice(0,-inserted.length-2)
 if(existing.startsWith(inserted+'\n\n'))return existing.slice(inserted.length+2)
 const index=existing.indexOf('\n\n'+inserted+'\n\n')
 return index<0?existing:existing.slice(0,index)+existing.slice(index+inserted.length+2)
}
export type ReceiptAutofill<T>={previous:T;value:T}
export function restoreReceiptSuggestion<T>(current:T,suggestion:ReceiptAutofill<T>|undefined):T {
 return suggestion&&current===suggestion.value?suggestion.previous:current
}
export function receiptNeedsReview(data:ReceiptOcrData):boolean {
 return !!data.items_incomplete||!(typeof data.amount==='number'&&Number.isFinite(data.amount)&&data.amount>0)||!data.date||!data.description
}

/** A→B→A is not the same receipt request epoch. */
export function receiptMatchesScope(boundScope:string|null,boundEpoch:number|null,scope:string,epoch:number):boolean {
 return boundScope===scope&&boundEpoch===epoch
}
