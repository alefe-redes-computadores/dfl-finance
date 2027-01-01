import {act,render,screen} from '@testing-library/react'
import {ToastProvider,useToast} from '@/contexts/ToastContext'
let mockOwner='a'
jest.mock('@/lib/hooks/useAuth',()=>({useAuth:()=>({user:{id:mockOwner}})}))
jest.mock('@/components/Toast',()=>function MockToast(props:any){return jest.requireActual('react').createElement('div',null,props.message)})
let emit:ReturnType<typeof useToast>['showToast']
function Probe(){emit=useToast().showToast;return null}
test('toasts and late callbacks cannot leak across account switches, including return to same account',()=>{
 const {rerender}=render(<ToastProvider><Probe/></ToastProvider>)
 const oldEmit=emit
 act(()=>oldEmit('synthetic A'))
 expect(screen.getByText('synthetic A')).toBeInTheDocument()
 mockOwner='b';rerender(<ToastProvider><Probe/></ToastProvider>)
 expect(screen.queryByText('synthetic A')).toBeNull()
 act(()=>oldEmit('late A'))
 expect(screen.queryByText('late A')).toBeNull()
 mockOwner='a';rerender(<ToastProvider><Probe/></ToastProvider>)
 expect(screen.queryByText('synthetic A')).toBeNull()
 act(()=>oldEmit('late old session'))
 expect(screen.queryByText('late old session')).toBeNull()
 act(()=>emit('new session'))
 expect(screen.getByText('new session')).toBeInTheDocument()
})
