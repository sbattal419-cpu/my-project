import type { ReactNode } from 'react'
import { useWalletState, WalletContext } from '../hooks/useWallet'

export default function WalletProvider({ children }: { children: ReactNode }) {
  const wallet = useWalletState()
  return <WalletContext.Provider value={wallet}>{children}</WalletContext.Provider>
}
