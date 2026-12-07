// ════════════════════════════════════════════════════════════════
// FILE: src/hooks/useWallet.ts
// Hook إدارة حالة محفظة Ethereum (MetaMask / EIP-6963)
// للتعديل: ابحث عن connect / switchToNetwork / disconnect
// القيم المُعادة:
//   address      — عنوان المحفظة المتصلة
//   isConnected  — هل المحفظة مربوطة؟
//   isTargetNetwork — هل المحفظة على الشبكة المحددة في إعدادات المشروع؟
//   connect      — ربط window.ethereum (MetaMask)
//   connectWith  — ربط مزوّد محدد (EIP-6963)
//   disconnect   — قطع الاتصال
//   switchToNetwork — تبديل المحفظة إلى الشبكة المحددة في إعدادات المشروع
// ════════════════════════════════════════════════════════════════
import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { BLOCKCHAIN } from '../config/blockchain.config'
import { setActiveProvider } from '../lib/blockchain'

interface WalletState {
  address:      string | null
  chainId:      number | null
  isConnecting: boolean
  error:        string | null
  provider:     any
}

function withTimeout<T>(request: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: number | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error(message)), timeoutMs)
  })
  return Promise.race([request, timeout]).finally(() => window.clearTimeout(timer))
}

const APPROVAL_TIMEOUT = 'انتهت مهلة الربط. افتح إضافة المحفظة وتحقّق من طلب الربط، ثم حاول مجدداً.'
const NETWORK_TIMEOUT = 'تعذّر التحقق من شبكة المحفظة. افتح المحفظة وتحقّق من الشبكة، ثم حاول مجدداً.'
const SWITCH_TIMEOUT = 'انتهت مهلة تبديل الشبكة. افتح المحفظة وراجع طلب التبديل.'

export function useWalletState() {
  const connectionAttempt = useRef(0)
  const pendingRequests = useRef(new WeakMap<object, Promise<string[]>>())
  const [recoveryProvider, setRecoveryProvider] = useState<any>(null)
  const [state, setState] = useState<WalletState>({
    address: null, chainId: null, isConnecting: false, error: null, provider: null,
  })

  // disconnect — يُصفّر كل حالة المحفظة ويحذف المزوّد النشط من blockchain.ts
  const disconnect = useCallback(() => {
    connectionAttempt.current += 1
    setRecoveryProvider(null)
    setActiveProvider(null)                                                          // امسح المزوّد من lib/blockchain.ts أيضاً
    setState({ address: null, chainId: null, isConnecting: false, error: null, provider: null })
  }, [])

  // ── connectWith — ربط مزوّد محدد (EIP-6963 أو window.ethereum) ──────────────
  const connectWith = useCallback(async (rawProvider: any, authorizedAccounts?: string[]) => {
    const attempt = ++connectionAttempt.current
    setRecoveryProvider(null)
    setState(s => ({ ...s, isConnecting: true, error: null }))                      // أظهر حالة التحميل فوراً
    try {
      let accounts = authorizedAccounts ?? await withTimeout(
        rawProvider.request({ method: 'eth_accounts' }) as Promise<string[]>,
        10_000,
        APPROVAL_TIMEOUT,
      )
      if (attempt !== connectionAttempt.current) return
      if (!accounts[0]) {
        const requests = pendingRequests.current
        let request = requests.get(rawProvider)
        if (!request) {
          request = (rawProvider.request({ method: 'eth_requestAccounts' }) as Promise<string[]>)
            .finally(() => requests.delete(rawProvider))
          requests.set(rawProvider, request)
        }
        accounts = await withTimeout(request, 60_000, APPROVAL_TIMEOUT)
      }
      if (attempt !== connectionAttempt.current) return
      if (!accounts[0]) throw new Error('No authorized wallet account')
      const chainId = await withTimeout(
        rawProvider.request({ method: 'eth_chainId' }) as Promise<string>,
        10_000,
        NETWORK_TIMEOUT,
      ).catch(() => null)
      if (attempt !== connectionAttempt.current) return
      setActiveProvider(rawProvider)                                                 // احفظ المزوّد ليستخدمه blockchain.ts لاحقاً
      setState({ address: accounts[0], chainId: chainId === null ? null : Number(chainId), isConnecting: false, error: chainId === null ? NETWORK_TIMEOUT : null, provider: rawProvider })
    } catch (err) {
      if (attempt !== connectionAttempt.current) return
      const { code, message } = (err ?? {}) as { code?: number; message?: string }
      let error = 'فشل الاتصال بالمحفظة. افتح الإضافة وتأكّد أنها غير مقفلة، ثم حاول مجدداً.'
      if (code === 4001) error = 'تم رفض طلب الاتصال'
      if (code === -32002) error = 'في طلب ربط معلّق. افتح إضافة المحفظة ووافق عليه أو ارفضه قبل إعادة المحاولة.'
      if (message === APPROVAL_TIMEOUT || message === NETWORK_TIMEOUT) error = message
      if (code === -32002 || message === APPROVAL_TIMEOUT) setRecoveryProvider(rawProvider)
      setState(s => ({
        ...s,
        isConnecting: false,
        error,
      }))
    }
  }, [])

  useEffect(() => {
    if (!recoveryProvider) return
    const attempt = connectionAttempt.current
    let active = true
    let checking = false
    const checkAccounts = async () => {
      if (!active || checking || attempt !== connectionAttempt.current) return
      checking = true
      try {
        const accounts = await withTimeout(
          recoveryProvider.request({ method: 'eth_accounts' }) as Promise<string[]>,
          10_000,
          APPROVAL_TIMEOUT,
        )
        if (active && attempt === connectionAttempt.current && accounts[0]) {
          void connectWith(recoveryProvider, accounts)
        }
      } catch {
        // The wallet may still be locked.
      } finally {
        checking = false
      }
    }
    recoveryProvider.on?.('accountsChanged', checkAccounts)
    window.addEventListener('focus', checkAccounts)
    void checkAccounts()
    return () => {
      active = false
      recoveryProvider.removeListener?.('accountsChanged', checkAccounts)
      window.removeEventListener('focus', checkAccounts)
    }
  }, [recoveryProvider, connectWith])

  // ── connect — ربط MetaMask الافتراضي (window.ethereum) ──────────────────────
  const connect = useCallback(async () => {
    if (!window.ethereum) {
      setState(s => ({ ...s, error: 'يرجى تثبيت محفظة بلوكتشين أولاً' }))        // لا توجد محفظة مثبّتة في المتصفح
      return
    }
    await connectWith(window.ethereum)                                               // يُعيد استخدام connectWith لتوحيد المنطق
  }, [connectWith])

  const switchToNetwork = useCallback(async () => {
    const provider = state.provider
    if (!provider || state.isConnecting) return

    const attempt = ++connectionAttempt.current
    const chainId = '0x' + BLOCKCHAIN.CHAIN_ID.toString(16)
    const switchChain = () => withTimeout(
      provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] }),
      60_000,
      SWITCH_TIMEOUT,
    )
    setState(s => ({ ...s, isConnecting: true, error: null }))

    try {
      try {
        await switchChain()
      } catch (err) {
        const failure = err as { code?: number; data?: { originalError?: { code?: number } } } | null
        if (failure?.code !== 4902 && failure?.data?.originalError?.code !== 4902) throw err
        if (attempt !== connectionAttempt.current) return
        await withTimeout(provider.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId,
            chainName: BLOCKCHAIN.NETWORK_NAME,
            nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
            rpcUrls: [BLOCKCHAIN.PUBLIC_RPC],
            blockExplorerUrls: [BLOCKCHAIN.EXPLORER],
          }],
        }), 60_000, SWITCH_TIMEOUT)
        if (attempt !== connectionAttempt.current) return
        const addedChain = Number(await withTimeout(provider.request({ method: 'eth_chainId' }), 10_000, NETWORK_TIMEOUT))
        if (addedChain !== BLOCKCHAIN.CHAIN_ID && attempt === connectionAttempt.current) await switchChain()
      }

      if (attempt !== connectionAttempt.current) return
      const selectedChain = Number(await withTimeout(provider.request({ method: 'eth_chainId' }), 10_000, NETWORK_TIMEOUT))
      if (selectedChain !== BLOCKCHAIN.CHAIN_ID) throw new Error(NETWORK_TIMEOUT)
      if (attempt === connectionAttempt.current) {
        setState(s => ({ ...s, chainId: selectedChain, isConnecting: false, error: null }))
      }
    } catch (err) {
      if (attempt !== connectionAttempt.current) return
      const { code, message } = (err ?? {}) as { code?: number; message?: string }
      let error = 'فشل تبديل الشبكة. تأكّد من اتصال المحفظة بالشبكة وحاول مرة تانية.'
      if (code === 4001) error = 'تم رفض تبديل الشبكة.'
      if (code === -32002) error = 'في طلب تبديل معلّق. افتح المحفظة وراجعه.'
      if (message === SWITCH_TIMEOUT || message === NETWORK_TIMEOUT) error = message
      setState(s => ({ ...s, isConnecting: false, error }))
    }
  }, [state.provider, state.isConnecting])

  // ── Event listeners — يعيد الربط عند تغيير المزوّد النشط ────────────────────
  useEffect(() => {
    const p = state.provider
    if (!p) return

    // onAccounts — يُطلَق عند تغيير الحساب أو قطع الاتصال من داخل المحفظة
    const onAccounts = (accs: unknown) => {
      const accounts = accs as string[]
      // قائمة فارغة = المستخدم قطع الاتصال يدوياً → disconnect كاملاً
      // وإلا: حدّث العنوان بالحساب الأول في القائمة
      accounts.length === 0 ? disconnect() : setState(s => ({ ...s, address: accounts[0] }))
    }

    // onChain — يُطلَق عند تغيير الشبكة من داخل المحفظة
    const onChain = (chainId: unknown) => {
      // chainId يصل كـ hex string (مثل "0xaa36a7") → parseInt(x, 16) لتحويله لرقم صحيح
      setState(s => ({ ...s, chainId: parseInt(chainId as string, 16) }))
    }

    p.on?.('accountsChanged', onAccounts)   // اشترك في حدث تغيير الحساب
    p.on?.('chainChanged',    onChain)       // اشترك في حدث تغيير الشبكة
    return () => {
      // إلغاء الاشتراك عند إعادة التركيب أو تغيير المزوّد (تجنّب memory leak)
      p.removeListener?.('accountsChanged', onAccounts)
      p.removeListener?.('chainChanged',    onChain)
    }
  }, [state.provider, disconnect])

  // ── Auto-reconnect — إعادة الاتصال التلقائي عند تحميل الصفحة ────────────────
  // eth_accounts (بلا popup) يُرجع الحسابات المصرّح بها مسبقاً فقط
  // يختلف عن eth_requestAccounts الذي يُظهر popup طلب الإذن في كل مرة
  useEffect(() => {
    const provider = window.ethereum
    if (!provider) return
    const attempt = connectionAttempt.current
    let active = true
    provider.request({ method: 'eth_accounts' }).then(async (accs: unknown) => {
      const accounts = accs as string[]
      if (accounts.length > 0) {                                                    // إذا كان المستخدم وصّل المحفظة في جلسة سابقة
        const chainId = await provider.request({ method: 'eth_chainId' }) as string
        if (!active || attempt !== connectionAttempt.current) return
        setActiveProvider(provider)
        setState({ address: accounts[0], chainId: Number(chainId), isConnecting: false, error: null, provider })
      }
    }).catch(() => {
      // The user can retry with the connect button.
    })
    return () => { active = false }
  }, [])

  return {
    ...state,
    hasWallet:   !!window.ethereum,
    isConnected: !!state.address,
    isTargetNetwork:   state.chainId === BLOCKCHAIN.CHAIN_ID,
    connect,
    connectWith,
    disconnect,
    switchToNetwork,
  }
}

export const WalletContext = createContext<ReturnType<typeof useWalletState> | null>(null)

export function useWallet() {
  const wallet = useContext(WalletContext)
  if (!wallet) throw new Error('useWallet requires a WalletProvider')
  return wallet
}
