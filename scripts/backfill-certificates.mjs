import { createClient } from '@supabase/supabase-js'
import { Contract, JsonRpcProvider, getAddress } from 'ethers'

const apply = process.argv.includes('--apply')
const {
  VITE_CONTRACT_ADDRESS,
  VITE_SUPABASE_URL,
  VITE_SUPABASE_SERVICE_ROLE_KEY,
  SEPOLIA_RPC_URL = 'https://sepolia.gateway.tenderly.co',
} = process.env

if (!VITE_CONTRACT_ADDRESS || !VITE_SUPABASE_URL || !VITE_SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Load .env.local before running the backfill')
}

const address = getAddress(VITE_CONTRACT_ADDRESS)
const db = createClient(VITE_SUPABASE_URL, VITE_SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const provider = new JsonRpcProvider(SEPOLIA_RPC_URL, 11155111, { staticNetwork: true, batchMaxCount: 1 })
const contract = new Contract(address, [
  'function totalCertificates() view returns (uint256)',
  'function getCertificate(uint256) view returns (address owner, bytes32 documentHash, uint8 ipType, string title, string description, string holderName, uint256 registeredAt, bool isValid)',
  'event IPRegistered(uint256 indexed certId, address indexed owner, bytes32 documentHash, uint8 ipType, string title, uint256 timestamp)',
], provider)

function checked({ data, error }) {
  if (error) throw new Error(error.message)
  return data
}

async function blockAtOrAfter(timestamp, high) {
  let low = 0
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    const block = await provider.getBlock(mid)
    if (!block) throw new Error(`Block ${mid} is unavailable`)
    if (block.timestamp < timestamp) low = mid + 1
    else high = mid
  }
  return low
}

async function registrationLogs(from, to) {
  try {
    return await contract.queryFilter(contract.filters.IPRegistered(), from, to)
  } catch (error) {
    if (from >= to || !/limit|range|too many|response size/i.test(error.message)) throw error
    const mid = Math.floor((from + to) / 2)
    return [...await registrationLogs(from, mid), ...await registrationLogs(mid + 1, to)]
  }
}

async function run() {
  const chainId = await provider.send('eth_chainId', [])
  if (BigInt(chainId) !== 11155111n) throw new Error('Expected Sepolia')
  const blockTag = await provider.getBlockNumber()
  const total = await contract.totalCertificates({ blockTag })
  console.log(`Sepolia block ${blockTag}: ${total} certificate(s)`)
  const pending = []
  let existing = 0
  let unlinked = 0

  for (let id = 1n; id <= total; id++) {
    const certId = String(id)
    const cert = await contract.getCertificate(id, { blockTag })
    const current = checked(await db.from('Rights').select('document_hash').eq('cert_id', certId).maybeSingle())
    if (current) {
      if (current.document_hash.toLowerCase() !== cert.documentHash.toLowerCase()) {
        throw new Error(`Certificate ID collision in Supabase: ${certId}`)
      }
      existing++
      continue
    }
    if (!cert.isValid) continue

    const profiles = checked(await db.from('profiles')
      .select('id, auth_user_id, full_name, email')
      .ilike('wallet_address', cert.owner.toLowerCase())
      .not('auth_user_id', 'is', null)
      .limit(2))
    const profile = profiles.length === 1 ? profiles[0] : null
    if (!profile) unlinked++

    pending.push({
      cert_id: certId,
      wallet_address: cert.owner,
      user_id: profile?.id ?? null,
      auth_user_id: profile?.auth_user_id ?? null,
      title: cert.title,
      ip_type: Number(cert.ipType),
      right_type: String(cert.ipType),
      description: cert.description,
      holder_name: profile?.full_name || cert.holderName,
      holder_email: profile?.email ?? null,
      document_hash: cert.documentHash,
      created_at: new Date(Number(cert.registeredAt) * 1000).toISOString(),
    })
  }

  console.log(`Existing: ${existing}. Missing: ${pending.length}. Without a unique account match: ${unlinked}.`)
  if (!pending.length) return

  const earliest = Math.min(...pending.map(row => Date.parse(row.created_at) / 1000))
  const latest = Math.max(...pending.map(row => Date.parse(row.created_at) / 1000))
  const [from, to] = await Promise.all([blockAtOrAfter(earliest, blockTag), blockAtOrAfter(latest, blockTag)])
  const logs = await registrationLogs(from, to)
  const byId = new Map(logs.map(log => [String(log.args.certId), log]))
  for (const row of pending) {
    const log = byId.get(row.cert_id)
    if (!log || log.args.documentHash.toLowerCase() !== row.document_hash.toLowerCase()) {
      throw new Error(`Registration event not verified for certificate ${row.cert_id}`)
    }
    row.tx_hash = log.transactionHash
    row.block_number = log.blockNumber
  }
  if (!apply) return
  if (unlinked) throw new Error('Rights requires a numeric user ID. Resolve the unmatched wallets before applying.')

  for (const row of pending) {
    const current = checked(await db.from('Rights').select('document_hash').eq('cert_id', row.cert_id).maybeSingle())
    if (current) {
      if (current.document_hash.toLowerCase() !== row.document_hash.toLowerCase()) {
        throw new Error(`Certificate ID collision in Supabase: ${row.cert_id}`)
      }
      continue
    }
    const propertyFields = {
      title: row.title,
      type: String(row.ip_type),
      description: row.description,
      registration_date: row.created_at.slice(0, 10),
      status: 'pending',
    }
    const candidates = checked(await db.from('Intellectual_Properties').select('id')
      .match(propertyFields).is('owner_id', null).order('id'))
    let ipId
    for (const candidate of candidates) {
      const referenced = checked(await db.from('Rights').select('id').eq('ip_id', candidate.id).limit(1))
      if (!referenced.length) {
        ipId = candidate.id
        break
      }
    }
    if (ipId === undefined) {
      const property = checked(await db.from('Intellectual_Properties').insert(propertyFields).select('id').single())
      ipId = property.id
    }
    const saved = checked(await db.from('Rights').insert({ ...row, ip_id: ipId })
      .select('cert_id, auth_user_id').single())
    console.log(`Imported #${saved.cert_id} (${saved.auth_user_id ? 'linked to account' : 'public registry only'})`)
  }
}

try {
  await run()
} catch (error) {
  console.error(error.info?.error?.message ?? error.error?.message ?? error.shortMessage ?? error.message)
  process.exitCode = 1
} finally {
  provider.destroy()
}
