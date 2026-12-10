import { normalizeReceiptExtraction,normalizeReceiptMerchant,receiptCnpj,MAX_RECEIPT_ITEMS } from '@/lib/server/receiptExtraction'
import {appendReceiptNotes,receiptItemNotes} from '@/lib/receiptOcrDraft'
test('supermarket receipt: explicit merchant, printed total, item order and distinct lines',()=>{
 const data=normalizeReceiptExtraction({merchant_name:'MART MINAS DISTRIBUICAO LTDA',amount:17.49,date:'2026-12-10',suggested_category:'Alimentação',items:[{name:'Arroz',quantity:1,unit:'UN',total:10.49},{name:'Banana',quantity:0.7,unit:'KG',total:4},{name:'Banana',quantity:1,unit:'UN',total:3}]})
 expect(data.description).toBe('Mart Minas')
 expect(data.amount).toBe(17.49)
 expect(data.items).toHaveLength(3)
 const notes=receiptItemNotes(data)
 expect(notes).toContain('Arroz')
 expect(notes).toContain('0,7 KG × Banana')
 expect(notes.match(/Banana/g)).toHaveLength(2)
 expect(appendReceiptNotes('Compra para a loja',notes)).toBe('Compra para a loja\n\n'+notes)
 expect(appendReceiptNotes(notes,notes)).toBe(notes)
})
test('unknown merchant, missing total and unreadable lines never create financial facts',()=>{
 const data=normalizeReceiptExtraction({merchant_cnpj:'00000000000000',amount:-27,date:'2026-02-30',items:[{name:'Pão',quantity:'2,5',unit:'KG',total:27},{name:'',total:100}]})
 expect(data).toMatchObject({amount:0,date:null,description:null,merchant_cnpj:null,items_incomplete:true})
 expect(data.items).toEqual([{name:'Pão',quantity:2.5,unit:'KG',total:27}])
 expect(normalizeReceiptExtraction({items:[{name:'Café',total:12}]}).amount).toBe(0)
 expect(normalizeReceiptExtraction({amount:true}).amount).toBe(0)
})
test('generic and independent businesses retain identity; numeric CNPJ is only checksum-validated',()=>{
 expect(normalizeReceiptMerchant('PADARIA DO BAIRRO LTDA')).toBe('Padaria Do Bairro')
 expect(normalizeReceiptMerchant('ATACADÃO DO BAIRRO LTDA')).toBe('Atacadão Do Bairro')
 expect(normalizeReceiptMerchant('CARREFOUR COMERCIO E INDUSTRIA LTDA')).toBe('Carrefour')
 expect(receiptCnpj('12.345.678/0001-95')).toBe('12.345.678/0001-95')
 expect(receiptCnpj('12.345.678/0001-94')).toBeNull()
})
test('bounded extraction signals truncation and preserves non-item receipts',()=>{
 const data=normalizeReceiptExtraction({amount:12.9,description:'Farmácia Azul',items:Array.from({length:MAX_RECEIPT_ITEMS+1},(_,i)=>({name:'Produto '+i,total:1}))})
 expect(data.items).toHaveLength(MAX_RECEIPT_ITEMS)
 expect(data.items_incomplete).toBe(true)
 expect(normalizeReceiptExtraction({amount:45,description:'Oficina Azul'})).toMatchObject({amount:45,description:'Oficina Azul',items:[],items_incomplete:false})
})
