// ════════════════════════════════════════════════════════════════
// FILE: src/config/blockchain.config.ts
// إعدادات البلوكشين والعقد الذكي
// لتغيير عنوان العقد: عدّل VITE_CONTRACT_ADDRESS في ملف .env
// للتعديل: ابحث عن BLOCKCHAIN أو IP_TYPES
// ════════════════════════════════════════════════════════════════
const ethereumSepolia = {
  CONTRACT_ADDRESS: (import.meta.env.VITE_CONTRACT_ADDRESS as string) || '',
  DEFAULT_CONTRACT_ADDRESS: '0xeF183660857114009aD964507B461428DD5a2fBA',
  CHAIN_ID: 11155111,
  NETWORK_NAME: 'Sepolia Testnet',
  EXPLORER: 'https://sepolia.etherscan.io',
  PUBLIC_RPC: 'https://ethereum-sepolia-rpc.publicnode.com',
}

const baseSepolia = {
  CONTRACT_ADDRESS: (import.meta.env.VITE_BASE_SEPOLIA_CONTRACT_ADDRESS as string) || '',
  DEFAULT_CONTRACT_ADDRESS: '',
  CHAIN_ID: 84532,
  NETWORK_NAME: 'Base Sepolia',
  EXPLORER: 'https://sepolia.basescan.org',
  PUBLIC_RPC: 'https://sepolia.base.org',
}

export const BLOCKCHAIN = import.meta.env.VITE_BLOCKCHAIN_NETWORK === 'base-sepolia' ? baseSepolia : ethereumSepolia

export const CONTRACT_ADDRESS_STORAGE_KEY = BLOCKCHAIN.CHAIN_ID === ethereumSepolia.CHAIN_ID
  ? 'ipr_contract_address'
  : `ipr_contract_address_${BLOCKCHAIN.CHAIN_ID}`

// IP_TYPES — أنواع الحقوق الفكرية: value يُستخدم في العقد وDB
// value: 0=حق مؤلف  1=علامة تجارية  2=براءة اختراع
export const IP_TYPES = [
  { value: 0, label: 'حقوق النشر',       labelKey: 'ipt.0', color: '#2563eb', bg: 'rgba(37,99,235,0.1)'  },
  { value: 1, label: 'العلامات التجارية', labelKey: 'ipt.1', color: '#7c3aed', bg: 'rgba(124,58,237,0.1)' },
  { value: 2, label: 'براءات الاختراع',   labelKey: 'ipt.2', color: '#d97706', bg: 'rgba(217,119,6,0.1)'  },
]

export type IPTypeValue = 0 | 1 | 2 | 3
