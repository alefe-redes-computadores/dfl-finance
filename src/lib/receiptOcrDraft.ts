/** OCR produces suggestions only. Never calculates the transaction from line items. */
export type ReceiptOcrItem = { name:string; quantity:number|null; unit:string|null; total:number|null }
export type ReceiptOcrData = {
 amount?:number|null; date?:string|null; description?:string|null; suggested_category?:string|null
 merchant_cnpj?:string|null; items?:ReceiptOcrItem[]; items_incomplete?:boolean
}
const brMoney = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'})
const brQuantity = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:4})
export function formatReceiptItem(item:ReceiptOcrItem):string {
 const quantity=item.quantity===null?'':brQuantity.format(item.quantity)+(item.unit?' '+item.unit:'')+' × '
 return '• '+quantity+item.name+(item.total===null?'':' — '+brMoney.format(item.total))
}
export function receiptItemNotes(data:ReceiptOcrData):string {
 const lines=(data.items||[]).map(formatReceiptItem)
 if(!lines.length&&!data.merchant_cnpj&&!data.items_incomplete)return ''
 return ['Cupom fiscal'+(data.description?' · '+data.description:''),...(data.merchant_cnpj?['CNPJ informado no cupom: '+data.merchant_cnpj]:[]),...(lines.length?['Itens identificados:',...lines]:[]),...(data.items_incomplete?['Leitura parcial dos itens. Confira o comprovante original.']:[])].join('\n')
}
export function appendReceiptNotes(existing:string, extracted:string):string {
 if(!extracted || existing.includes(extracted))return existing
 return existing.trim()?existing+'\n\n'+extracted:extracted
}
