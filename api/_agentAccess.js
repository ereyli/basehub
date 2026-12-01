import { createClient } from '@supabase/supabase-js'
import { createEarlyAccessClient, EARLY_ACCESS_CONFIG, readEarlyAccessBalance } from '../src/config/earlyAccessNFT.js'

export const AGENT_ACCESS_TABLE = 'agent_subscriptions'
export const EARLY_ACCESS_CONTRACT = EARLY_ACCESS_CONFIG.CONTRACT_ADDRESS
export const AGENT_ACCESS_PRICE_USDC = '15'
export const AGENT_ACCESS_PASS_PRICE_USDC = '10.5'

export function normalizeAddress(address) {
  const value = String(address || '').trim().toLowerCase()
  return /^0x[a-f0-9]{40}$/.test(value) ? value : ''
}

export function getServerSupabase() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_KEY
  if (!url || !key) return null
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

export function getAgentAccessPrice(isPassHolder = false) {
  return isPassHolder ? AGENT_ACCESS_PASS_PRICE_USDC : AGENT_ACCESS_PRICE_USDC
}

export async function isEarlyAccessPassHolder(walletAddress, { throwOnFailure = false } = {}) {
  const owner = normalizeAddress(walletAddress)
  if (!owner) return false

  const rpcUrl =
    process.env.BASE_RPC_URL ||
    process.env.VITE_AGENT_MODE_RPC_URL ||
    process.env.VITE_BASE_RPC_URL

  try {
    const balance = await readEarlyAccessBalance(createEarlyAccessClient(rpcUrl), owner)
    return balance > 0n
  } catch (error) {
    if (throwOnFailure) throw error
    console.warn('[Agent Access] Early Access Pass check failed:', error?.message || error)
    return false
  }
}

export async function getAgentAccess(walletAddress) {
  const payer = normalizeAddress(walletAddress)
  const passHolder = await isEarlyAccessPassHolder(payer)
  const priceUsdc = getAgentAccessPrice(passHolder)
  const supabase = getServerSupabase()

  if (!payer) {
    return {
      configured: Boolean(supabase),
      hasAccess: false,
      isPassHolder: passHolder,
      priceUsdc,
      subscription: null,
      setupError: null,
    }
  }

  if (!supabase) {
    return {
      configured: false,
      hasAccess: false,
      isPassHolder: passHolder,
      priceUsdc,
      subscription: null,
      setupError: 'Agent access storage is not configured.',
    }
  }

  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from(AGENT_ACCESS_TABLE)
    .select('*')
    .eq('payer_wallet_address', payer)
    .eq('entitlement', 'agent_mode_access')
    .or(`expires_at.is.null,expires_at.gt.${now}`)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw new Error(error.message)

  return {
    configured: true,
    hasAccess: Boolean(data),
    isPassHolder: passHolder,
    priceUsdc,
    subscription: data || null,
    setupError: null,
  }
}

export async function grantAgentAccess({
  walletAddress,
  agentWalletAddress = null,
  priceLabel,
  network = 'base',
  paymentTxHash = null,
  discountReason = null,
}) {
  const payer = normalizeAddress(walletAddress)
  const agent = normalizeAddress(agentWalletAddress) || null
  const supabase = getServerSupabase()

  if (!payer) throw new Error('Valid walletAddress is required.')
  if (!supabase) throw new Error('Agent access storage is not configured.')

  const payload = {
    payer_wallet_address: payer,
    agent_wallet_address: agent,
    price_label: priceLabel,
    network,
    entitlement: 'agent_mode_access',
    payment_tx_hash: paymentTxHash,
    discount_reason: discountReason,
    access_type: 'one_time',
    updated_at: new Date().toISOString(),
  }

  let { data, error } = await supabase
    .from(AGENT_ACCESS_TABLE)
    .insert(payload)
    .select('*')
    .single()

  if (error && /discount_reason|access_type|updated_at/i.test(error.message || '')) {
    const legacyPayload = {
      payer_wallet_address: payer,
      agent_wallet_address: agent,
      price_label: priceLabel,
      network,
      entitlement: 'agent_mode_access',
      payment_tx_hash: paymentTxHash,
    }
    const legacyResult = await supabase
      .from(AGENT_ACCESS_TABLE)
      .insert(legacyPayload)
      .select('*')
      .single()
    data = legacyResult.data
    error = legacyResult.error
  }

  if (error) throw new Error(error.message)
  return data
}
