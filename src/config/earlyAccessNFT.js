import { createPublicClient, fallback, http } from 'viem'
import { base } from 'viem/chains'

export const BASE_RPC_URLS = [
  'https://base-rpc.publicnode.com',
  'https://base.meowrpc.com',
  'https://mainnet.base.org',
]

export function createEarlyAccessClient(preferredRpc) {
  const urls = [...new Set([preferredRpc, ...BASE_RPC_URLS].filter(Boolean))]
  return createPublicClient({
    chain: base,
    transport: fallback(urls.map((url) => http(url, { timeout: 4000, retryCount: 0 })), { retryCount: 0 }),
  })
}

export function readEarlyAccessBalance(client, wallet) {
  return client.readContract({
    address: EARLY_ACCESS_CONFIG.CONTRACT_ADDRESS,
    abi: EARLY_ACCESS_ABI,
    functionName: 'balanceOf',
    args: [wallet],
  })
}

// Early Access NFT Contract Configuration
// Update this address after deploying the contract manually

export const EARLY_ACCESS_CONFIG = {
  // Contract address - Deployed on Base Mainnet
  CONTRACT_ADDRESS: '0x2f2b186B666Dd58D80e0b062A65F6EBd43a3CEC1',
  
  // Mint price in ETH
  MINT_PRICE: '0.001', // 0.001 ETH
  
  // Max supply
  MAX_SUPPLY: 5000
}

// Contract ABI for EarlyAccessNFT
export const EARLY_ACCESS_ABI = [
  {
    "inputs": [],
    "name": "mint",
    "outputs": [],
    "stateMutability": "payable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "totalMinted",
    "outputs": [{ "internalType": "uint256", "name": "", "type": "uint256" }],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "uniqueMinters",
    "outputs": [{ "internalType": "uint256", "name": "", "type": "uint256" }],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "MAX_SUPPLY",
    "outputs": [{ "internalType": "uint256", "name": "", "type": "uint256" }],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "MINT_PRICE",
    "outputs": [{ "internalType": "uint256", "name": "", "type": "uint256" }],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "mintingEnabled",
    "outputs": [{ "internalType": "bool", "name": "", "type": "bool" }],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [{ "internalType": "address", "name": "", "type": "address" }],
    "name": "hasMinted",
    "outputs": [{ "internalType": "bool", "name": "", "type": "bool" }],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [{ "internalType": "address", "name": "", "type": "address" }],
    "name": "mintCount",
    "outputs": [{ "internalType": "uint256", "name": "", "type": "uint256" }],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "totalSupply",
    "outputs": [{ "internalType": "uint256", "name": "", "type": "uint256" }],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [{ "internalType": "address", "name": "user", "type": "address" }],
    "name": "getMintCount",
    "outputs": [{ "internalType": "uint256", "name": "", "type": "uint256" }],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [{ "internalType": "address", "name": "owner", "type": "address" }],
    "name": "balanceOf",
    "outputs": [{ "internalType": "uint256", "name": "", "type": "uint256" }],
    "stateMutability": "view",
    "type": "function"
  }
]
