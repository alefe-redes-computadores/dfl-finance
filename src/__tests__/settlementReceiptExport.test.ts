import { downloadSettlementReceipt } from '@/lib/settlementReceipt'

const mockWrite = jest.fn(async (_options: unknown) => ({uri: 'file:///cache/receipt.txt'}))
const mockShare = jest.fn(async (_options: unknown) => ({}))
jest.mock('@capacitor/core', () => ({Capacitor:{isNativePlatform:()=>true}}))
jest.mock('@capacitor/filesystem', () => ({
  Filesystem:{writeFile: (options: unknown) => mockWrite(options as never)},
  Directory:{Cache:'CACHE'},
  Encoding:{UTF8:'utf8'},
}))
jest.mock('@capacitor/share', () => ({Share:{share:(options: unknown) => mockShare(options as never)}}))

it('exports the persisted receipt through the Android chooser instead of the unreliable WebView blob', async () => {
  await downloadSettlementReceipt({id:'stable-id',amount:42.50,date:'2026-12-20',paid_date:'2026-12-27',context:'dfl',type:'expense'})
  expect(mockWrite).toHaveBeenCalledWith(expect.objectContaining({
    path:'comprovante-baixa-stable-id.txt',directory:'CACHE',encoding:'utf8',
    data:expect.stringContaining('Data de baixa registrada: 2026-12-27'),
  }))
  expect(mockShare).toHaveBeenCalledWith(expect.objectContaining({files:['file:///cache/receipt.txt']}))
})
