import React, { useState, useEffect, Suspense, lazy } from 'react'
import { BrowserRouter as Router, Navigate, Routes, Route, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { WagmiProvider } from 'wagmi'
import { HelmetProvider } from 'react-helmet-async' 
import { RainbowKitProvider, darkTheme } from '@rainbow-me/rainbowkit'
import '@rainbow-me/rainbowkit/styles.css'
import { FarcasterProvider, useFarcaster } from './contexts/FarcasterContext'
import { config } from './config/wagmi'
import { AIRDROP_HUB_PATH, AIRDROP_SIMULATOR_PATH } from './config/products'
import { rainbowkitConfig, shouldUseRainbowKit, isLocalDevHostname } from './config/rainbowkit'
import FarcasterBottomNav from './components/FarcasterBottomNav'
import HomeScrollManager from './components/HomeScrollManager'
import ScrollToTop from './components/ScrollToTop'
import ResponsiveHeader from './components/ResponsiveHeader'
import WalletConnect from './components/WalletConnect'
import WebBottomNav from './components/WebBottomNav'
import Footer from './components/Footer'
import AssistantLauncher from './components/AssistantLauncher'
import GlobalAppNotices from './components/GlobalAppNotices'
import { OpenInAppProvider } from './contexts/OpenInAppContext'
import SkeletonLoader from './components/SkeletonLoader'
import { useNetworkInterceptor } from './hooks/useNetworkInterceptor'
import { RainbowKitChainInterceptor } from './components/RainbowKitChainInterceptor'
import { FastDeployProvider } from './contexts/FastDeployContext'
import FastDeployModal from './components/FastDeployModal'
import Home from './pages/Home'

const rainbowBaseTheme = darkTheme({
  accentColor: '#5f8fff',
  accentColorForeground: '#ffffff',
  borderRadius: 'medium',
  fontStack: 'system',
  overlayBlur: 'small',
})

const baseHubRainbowTheme = {
  ...rainbowBaseTheme,
  colors: {
    ...rainbowBaseTheme.colors,
    accentColor: '#5f8fff',
    accentColorForeground: '#ffffff',
    actionButtonBorder: 'rgba(132, 162, 215, 0.14)',
    actionButtonSecondaryBackground: 'rgba(95, 143, 255, 0.10)',
    closeButton: '#9cabc1',
    closeButtonBackground: 'rgba(255, 255, 255, 0.045)',
    connectButtonBackground: '#0b1423',
    connectButtonInnerBackground: '#0b1423',
    connectButtonText: '#edf3fc',
    generalBorder: 'rgba(132, 162, 215, 0.14)',
    generalBorderDim: 'rgba(132, 162, 215, 0.08)',
    menuItemBackground: 'rgba(95, 143, 255, 0.10)',
    modalBackdrop: 'rgba(2, 6, 13, 0.72)',
    modalBackground: '#080f1b',
    modalBorder: 'rgba(132, 162, 215, 0.16)',
    modalText: '#edf3fc',
    modalTextDim: '#76869e',
    modalTextSecondary: '#9cabc1',
    profileAction: 'rgba(95, 143, 255, 0.10)',
    profileActionHover: 'rgba(95, 143, 255, 0.16)',
    profileForeground: '#0b1423',
    selectedOptionBorder: 'rgba(95, 143, 255, 0.55)',
  },
  shadows: {
    ...rainbowBaseTheme.shadows,
    dialog: '0 32px 90px rgba(0, 0, 0, 0.58), 0 0 0 1px rgba(132, 162, 215, 0.08)',
  },
}

const GMGame = lazy(() => import('./pages/GMGame'))
const GNGame = lazy(() => import('./pages/GNGame'))
const FlipGame = lazy(() => import('./pages/FlipGame'))
const LuckyNumberGame = lazy(() => import('./pages/LuckyNumberGame'))
const DiceRollGame = lazy(() => import('./pages/DiceRollGame'))
const SlotGame = lazy(() => import('./pages/SlotGame'))
const Leaderboard = lazy(() => import('./pages/Leaderboard'))
const DeployToken = lazy(() => import('./pages/DeployToken'))
const DeployNFT = lazy(() => import('./pages/DeployNFT'))
const DeployERC721 = lazy(() => import('./pages/DeployERC721'))
const DeployERC1155 = lazy(() => import('./pages/DeployERC1155'))
const DeployERC8004 = lazy(() => import('./pages/DeployERC8004'))
const AgentDirectory = lazy(() => import('./pages/AgentDirectory'))
const DeployB20 = lazy(() => import('./pages/DeployB20'))
const AINFTLaunchpad = lazy(() => import('./pages/AINFTLaunchpad'))
const NFTLaunchpad = lazy(() => import('./pages/NFTLaunchpad'))
const NFTMintPage = lazy(() => import('./pages/NFTMintPage'))
const SharePage = lazy(() => import('./pages/SharePage'))
const WalletAnalysis = lazy(() => import('./pages/WalletAnalysis'))
const ContractSecurity = lazy(() => import('./pages/ContractSecurity'))
const AllowanceCleaner = lazy(() => import('./pages/AllowanceCleaner'))
const SwapHub = lazy(() => import('./pages/SwapHub'))
const Profile = lazy(() => import('./pages/Profile'))
const EarlyAccessNFT = lazy(() => import('./pages/EarlyAccessNFT'))
const NFTWheelGame = lazy(() => import('./pages/NFTWheelGame'))
const NFTPlinkoGame = lazy(() => import('./pages/NFTPlinkoGame'))
const BaseArcade = lazy(() => import('./pages/BaseArcade'))
const PumpHub = lazy(() => import('./pages/PumpHub'))
const FrameLanding = lazy(() => import('./pages/FrameLanding'))
const BaseGuildCompanion = lazy(() => import('./pages/BaseGuildCompanion'))
const AirdropHub = lazy(() => import('./pages/AirdropHub'))
const BaseAirdropCheck = lazy(() => import('./pages/BaseAirdropCheck'))
const AgentMode = lazy(() => import('./pages/AgentMode'))
const AdminNotifications = lazy(() => import('./pages/AdminNotifications'))
const NetworkLanding = lazy(() => import('./pages/NetworkLanding'))
const TrustCenter = lazy(() => import('./pages/TrustCenter'))

function AirdropSimulatorRedirect() {
  const { search, hash } = useLocation()
  return <Navigate replace to={{ pathname: AIRDROP_SIMULATOR_PATH, search, hash }} />
}

function AgentModeGate() {
  return <AgentMode />
}
// Lazy load PrivacyPolicy and TermsOfService to avoid ad blocker issues
const PrivacyPolicy = lazy(() => 
  import('./pages/PrivacyPolicy').catch(() => ({
    default: () => (
      <div style={{ padding: '40px', textAlign: 'center', color: '#fff' }}>
        <h2>Privacy Policy</h2>
        <p>This page could not be loaded. Please disable ad blockers and try again.</p>
      </div>
    )
  }))
)

const TermsOfService = lazy(() => 
  import('./pages/TermsOfService').catch(() => ({
    default: () => (
      <div style={{ padding: '40px', textAlign: 'center', color: '#fff' }}>
        <h2>Terms of Service</h2>
        <p>This page could not be loaded. Please disable ad blockers and try again.</p>
      </div>
    )
  }))
)
import './styles/index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Disable automatic refetching on window focus to reduce unnecessary requests
      refetchOnWindowFocus: false,
      // Disable automatic refetching on reconnect
      refetchOnReconnect: false,
      // Reduce retry attempts
      retry: 1,
      // Increase stale time to reduce refetching
      staleTime: 5 * 60 * 1000, // 5 minutes
    },
    mutations: {
      // Reduce retry attempts for mutations
      retry: 1,
    },
  },
})

// Global error handler component
function GlobalErrorHandler() {
  useEffect(() => {
    const originalConsole = {
      log: console.log,
      info: console.info,
      debug: console.debug,
    }
    if (import.meta.env.PROD) {
      console.log = () => {}
      console.info = () => {}
      console.debug = () => {}
    }

    // Suppress KeyRing locked errors (Coinbase Wallet extension)
    const originalError = console.error
    console.error = (...args) => {
      const errorMessage = args[0]?.toString() || ''
      const fullMessage = args.join(' ')
      const errorString = String(args[0] || '')
      
      // Ignore common wallet extension errors and 405 errors from basehub.fun/h
      if (errorMessage.includes('KeyRing is locked') || 
          errorMessage.includes('keyring') ||
          errorMessage.includes('ERR_BLOCKED_BY_CLIENT') ||
          errorMessage.includes('405') ||
          errorMessage.includes('Method Not Allowed') ||
          fullMessage.includes('injectedScript.bundle.js') ||
          fullMessage.includes('KeyRing is locked') ||
          fullMessage.includes('basehub.fun/h') ||
          errorString.includes('KeyRing is locked') ||
          errorString.includes('injectedScript.bundle.js') ||
          errorString.includes('basehub.fun/h')) {
        // Silently ignore these common extension-related errors and 405 errors
        return
      }
      originalError.apply(console, args)
    }

    // Handle unhandled promise rejections
    const handleRejection = (event) => {
      const errorMessage = event.reason?.message || event.reason?.toString() || ''
      const errorStack = event.reason?.stack || ''
      const errorString = String(event.reason || '')
      
      // Ignore wallet extension errors and 405 errors from basehub.fun/h
      if (errorMessage.includes('KeyRing is locked') || 
          errorMessage.includes('keyring') ||
          errorMessage.includes('ERR_BLOCKED_BY_CLIENT') ||
          errorMessage.includes('405') ||
          errorMessage.includes('Method Not Allowed') ||
          errorStack.includes('injectedScript.bundle.js') ||
          errorStack.includes('basehub.fun/h') ||
          errorString.includes('KeyRing is locked') ||
          errorString.includes('injectedScript.bundle.js') ||
          errorString.includes('basehub.fun/h')) {
        event.preventDefault() // Prevent error from showing in console
        return
      }
    }
    window.addEventListener('unhandledrejection', handleRejection)

    // Handle general errors
    const handleError = (event) => {
      const errorMessage = event.message || ''
      if (errorMessage.includes('KeyRing is locked') || 
          errorMessage.includes('ERR_BLOCKED_BY_CLIENT') ||
          errorMessage.includes('injectedScript.bundle.js')) {
        event.preventDefault()
        return
      }
    }
    window.addEventListener('error', handleError)

    return () => {
      console.log = originalConsole.log
      console.info = originalConsole.info
      console.debug = originalConsole.debug
      console.error = originalError
      window.removeEventListener('unhandledrejection', handleRejection)
      window.removeEventListener('error', handleError)
    }
  }, [])
  
  return null
}

// AppContent component for Farcaster users only
function FarcasterAppContent() {
  const { isInitialized, isReady } = useFarcaster()
  const [loadingProgress, setLoadingProgress] = useState(0)
  const [loadingText, setLoadingText] = useState('Initializing BaseHub...')
  
  // Network interceptor - checks network on every render
  useNetworkInterceptor()

  // Log current URL path for debugging Universal Links
  useEffect(() => {
    console.log('🔗 Current URL:', window.location.href)
    console.log('🔗 Current pathname:', window.location.pathname)
    console.log('🔗 Current search:', window.location.search)
    console.log('🔗 Current hash:', window.location.hash)
  }, [])

  // Progress bar animation and ready() call
  useEffect(() => {
    if (!isInitialized || !isReady) {
      const progressInterval = setInterval(() => {
        setLoadingProgress(prev => {
          if (prev >= 100) {
            clearInterval(progressInterval)
            return 100
          }
          
          // Update loading text based on progress
          if (prev < 20) {
            setLoadingText('Initializing BaseHub...')
          } else if (prev < 40) {
            setLoadingText('Connecting to Base network...')
          } else if (prev < 60) {
            setLoadingText('Loading games...')
          } else if (prev < 80) {
            setLoadingText('Preparing NFT tools...')
          } else if (prev < 95) {
            setLoadingText('Almost ready...')
          } else {
            setLoadingText('Welcome to BaseHub!')
          }
          
          return prev + Math.random() * 8 + 3 // Random increment between 3-11
        })
      }, 300)
      
      return () => clearInterval(progressInterval)
    }
  }, [isInitialized, isReady])

  // Farcaster app - always render Router, show loading overlay
  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <GlobalErrorHandler />
      <GlobalAppNotices />
      <HomeScrollManager />
      <div className="App farcaster-app">
        {/* Loading overlay - show only, do not block Router */}
        {(!isInitialized || !isReady) && (
          <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'linear-gradient(135deg, #3b82f6 0%, #1e40af 50%, #1d4ed8 100%)',
            color: 'white',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            textAlign: 'center',
            padding: '20px'
          }}>
            {/* Logo (same asset as fc:miniapp splashImageUrl) */}
            <img
              src="/basehub-icon.png?v=1"
              alt="BaseHub"
              decoding="async"
              fetchPriority="high"
              style={{
                width: 'auto',
                height: 'min(38vh, 200px)',
                maxWidth: 'min(72vw, 280px)',
                objectFit: 'contain',
                marginBottom: '24px',
                animation: 'pulse 2s infinite'
              }}
            />

            {/* Loading Text */}
            <p style={{ 
              fontSize: '16px', 
              opacity: 0.9, 
              margin: '0 0 30px 0',
              fontWeight: '500'
            }}>
              {loadingText}
            </p>

            {/* Progress Bar Container */}
            <div style={{
              width: '280px',
              height: '8px',
              background: 'rgba(255, 255, 255, 0.2)',
              borderRadius: '10px',
              overflow: 'hidden',
              marginBottom: '15px',
              border: '1px solid rgba(255, 255, 255, 0.1)'
            }}>
              {/* Progress Bar Fill */}
              <div style={{
                width: `${loadingProgress}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #ffffff 0%, #e0e7ff 100%)',
                borderRadius: '10px',
                transition: 'width 0.3s ease',
                boxShadow: '0 0 10px rgba(255, 255, 255, 0.5)',
                position: 'relative'
              }}>
                {/* Shimmer effect */}
                <div style={{
                  position: 'absolute',
                  top: 0,
                  left: '-100%',
                  width: '100%',
                  height: '100%',
                  background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent)',
                  animation: 'shimmer 2s infinite'
                }}></div>
              </div>
            </div>

            {/* Progress Percentage */}
            <p style={{ 
              fontSize: '14px', 
              opacity: 0.7, 
              margin: 0,
              fontWeight: '500'
            }}>
              {Math.round(loadingProgress)}%
            </p>
            <style>{`
              @keyframes pulse {
                0%, 100% { transform: scale(1); opacity: 1; }
                50% { transform: scale(1.05); opacity: 0.8; }
              }
              @keyframes shimmer {
                0% { left: -100%; }
                100% { left: 100%; }
              }
            `}</style>
          </div>
        )}
        
        <ResponsiveHeader forceMobile customWallet={<WalletConnect />} />
        <OpenInAppProvider>
        <main className="container farcaster-main" style={{ paddingBottom: '100px', paddingTop: '60px' }}>
          <Suspense fallback={<SkeletonLoader />}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/gm" element={<GMGame />} />
              <Route path="/gn" element={<GNGame />} />
              <Route path="/flip" element={<FlipGame />} />
              <Route path="/lucky" element={<LuckyNumberGame />} />
              <Route path="/dice" element={<DiceRollGame />} />
              <Route path="/slot" element={<SlotGame />} />
              <Route path="/leaderboard" element={<Leaderboard />} />
              <Route path="/deploy" element={<DeployToken />} />
              <Route path="/deploy-nft" element={<DeployNFT />} />
              <Route path="/deploy-erc721" element={<DeployERC721 />} />
              <Route path="/deploy-erc1155" element={<DeployERC1155 />} />
              <Route path="/deploy-erc8004" element={<DeployERC8004 />} />
              <Route path="/agents" element={<AgentDirectory />} />
              <Route path="/deploy-b20" element={<DeployB20 />} />
              <Route path="/ai-nft" element={<AINFTLaunchpad />} />
              <Route path="/nft" element={<NFTLaunchpad />} />
              <Route path="/nft-launchpad" element={<NFTLaunchpad />} />
              <Route path="/mint/:slug" element={<NFTMintPage />} />
              <Route path="/share" element={<SharePage />} />
              <Route path="/wallet-analysis" element={<WalletAnalysis />} />
              <Route path="/contract-security" element={<ContractSecurity />} />
              <Route path="/allowance-cleaner" element={<AllowanceCleaner />} />
              <Route path="/swap" element={<SwapHub />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/early-access" element={<EarlyAccessNFT />} />
              <Route path="/nft-wheel" element={<NFTWheelGame />} />
              <Route path="/nft-plinko" element={<NFTPlinkoGame />} />
              <Route path="/base-pinball" element={<BaseArcade mode="pinball" />} />
              <Route path="/base-puzzle-rush" element={<BaseArcade mode="puzzle" />} />
              <Route path="/friend-duel" element={<BaseArcade mode="duel" />} />
              <Route path="/pumphub" element={<PumpHub />} />
              <Route path={AIRDROP_HUB_PATH} element={<AirdropHub />} />
              <Route path={AIRDROP_SIMULATOR_PATH} element={<BaseAirdropCheck />} />
              <Route path={`${AIRDROP_HUB_PATH}/base-simulator`} element={<AirdropSimulatorRedirect />} />
              <Route path="/base-airdrop-check" element={<AirdropSimulatorRedirect />} />
              <Route path="/agent" element={<AgentModeGate />} />
              <Route path="/admin" element={<AdminNotifications />} />
              <Route path="/base-guild" element={<BaseGuildCompanion />} />
              <Route path="/arbitrum" element={<NetworkLanding networkKey="arbitrum" />} />
              <Route path="/optimism" element={<NetworkLanding networkKey="optimism" />} />
              <Route path="/monad" element={<NetworkLanding networkKey="monad" />} />
              <Route path="/trust" element={<TrustCenter />} />
              <Route path="/frames/:frameType" element={<FrameLanding />} />
              <Route path="/privacy" element={<PrivacyPolicy />} />
              <Route path="/terms" element={<TermsOfService />} />
            </Routes>
          </Suspense>
        </main>
        <AssistantLauncher />
        <FarcasterBottomNav />
        <Footer />
        </OpenInAppProvider>
      </div>
    </Router>
  )
}

// AppContent component for Web users only
function WebAppContent() {
  useNetworkInterceptor()
  const [isMobile, setIsMobile] = useState(false)
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth <= 768)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  const mainStyle = isMobile
    ? { paddingLeft: 0, paddingBottom: '100px', paddingTop: '60px' }
    : { paddingLeft: '80px', paddingBottom: '40px' }

  return (
    <>
      {/* RainbowKit chain interceptor - handles automatic network addition (only for web) */}
      <RainbowKitChainInterceptor />
      <FastDeployProvider>
        <FastDeployModal />
        <OpenInAppProvider>
        <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <GlobalErrorHandler />
          <GlobalAppNotices />
          <HomeScrollManager />
          <ScrollToTop />
          <div className={`App web-app ${isMobile ? 'farcaster-app' : ''}`}>
            <ResponsiveHeader />
            <main className="container" style={mainStyle}>
          <Suspense fallback={<SkeletonLoader />}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/gm" element={<GMGame />} />
              <Route path="/gn" element={<GNGame />} />
              <Route path="/flip" element={<FlipGame />} />
              <Route path="/lucky" element={<LuckyNumberGame />} />
              <Route path="/dice" element={<DiceRollGame />} />
              <Route path="/slot" element={<SlotGame />} />
              <Route path="/leaderboard" element={<Leaderboard />} />
              <Route path="/deploy" element={<DeployToken />} />
              <Route path="/deploy-nft" element={<DeployNFT />} />
              <Route path="/deploy-erc721" element={<DeployERC721 />} />
              <Route path="/deploy-erc1155" element={<DeployERC1155 />} />
              <Route path="/deploy-erc8004" element={<DeployERC8004 />} />
              <Route path="/agents" element={<AgentDirectory />} />
              <Route path="/deploy-b20" element={<DeployB20 />} />
              <Route path="/ai-nft" element={<AINFTLaunchpad />} />
              <Route path="/nft" element={<NFTLaunchpad />} />
              <Route path="/nft-launchpad" element={<NFTLaunchpad />} />
              <Route path="/mint/:slug" element={<NFTMintPage />} />
              <Route path="/share" element={<SharePage />} />
              <Route path="/wallet-analysis" element={<WalletAnalysis />} />
              <Route path="/contract-security" element={<ContractSecurity />} />
              <Route path="/allowance-cleaner" element={<AllowanceCleaner />} />
              <Route path="/swap" element={<SwapHub />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/early-access" element={<EarlyAccessNFT />} />
              <Route path="/nft-wheel" element={<NFTWheelGame />} />
              <Route path="/nft-plinko" element={<NFTPlinkoGame />} />
              <Route path="/base-pinball" element={<BaseArcade mode="pinball" />} />
              <Route path="/base-puzzle-rush" element={<BaseArcade mode="puzzle" />} />
              <Route path="/friend-duel" element={<BaseArcade mode="duel" />} />
<Route path="/pumphub" element={<PumpHub />} />
            <Route path={AIRDROP_HUB_PATH} element={<AirdropHub />} />
            <Route path={AIRDROP_SIMULATOR_PATH} element={<BaseAirdropCheck />} />
            <Route path={`${AIRDROP_HUB_PATH}/base-simulator`} element={<AirdropSimulatorRedirect />} />
            <Route path="/base-airdrop-check" element={<AirdropSimulatorRedirect />} />
            <Route path="/agent" element={<AgentModeGate />} />
            <Route path="/admin" element={<AdminNotifications />} />
            <Route path="/base-guild" element={<BaseGuildCompanion />} />
            <Route path="/arbitrum" element={<NetworkLanding networkKey="arbitrum" />} />
            <Route path="/optimism" element={<NetworkLanding networkKey="optimism" />} />
            <Route path="/monad" element={<NetworkLanding networkKey="monad" />} />
            <Route path="/trust" element={<TrustCenter />} />
            <Route path="/frames/:frameType" element={<FrameLanding />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<TermsOfService />} />
          </Routes>
          </Suspense>
        </main>
        <AssistantLauncher />
        {isMobile ? <FarcasterBottomNav /> : <WebBottomNav />}
        <Footer />
      </div>
    </Router>
        </OpenInAppProvider>
      </FastDeployProvider>
    </>
  )
}

// Miniapp layout = sadece Farcaster/Warpcast. Base App artık standart web wallet akışını kullanır.
function getUseMiniappLayout() {
  if (typeof window === 'undefined') return false
  if (isLocalDevHostname()) return false
  return (
    window.location !== window.parent.location ||
    window.parent !== window ||
    window.location.href.includes('farcaster.xyz') ||
    window.location.href.includes('warpcast.com')
  )
}

// Main App component with providers
function App() {
  const useMiniapp = getUseMiniappLayout()
  const isWeb = shouldUseRainbowKit() && !useMiniapp
  
  console.log('🔍 App Environment Check:', { useMiniappLayout: useMiniapp, isWeb })
  
  if (isWeb) {
    // Web (desktop) users get RainbowKit + FarcasterProvider.
    console.log('🌐 Using RainbowKit for web users')
    return (
      <HelmetProvider>
        <WagmiProvider config={rainbowkitConfig}>
          <QueryClientProvider client={queryClient}>
            <RainbowKitProvider theme={baseHubRainbowTheme} modalSize="compact">
              <FarcasterProvider>
              <WebAppContent />
              </FarcasterProvider>
            </RainbowKitProvider>
          </QueryClientProvider>
        </WagmiProvider>
      </HelmetProvider>
    )
  }
  
  // Miniapp (Farcaster + Base app) – same UI for both
  console.log('🎭 Using miniapp setup (Farcaster/Base)')
  return (
    <HelmetProvider>
      <WagmiProvider config={config}>
        <QueryClientProvider client={queryClient}>
          <FarcasterProvider>
            <FarcasterAppContent />
          </FarcasterProvider>
        </QueryClientProvider>
      </WagmiProvider>
    </HelmetProvider>
  )
}

export default App
