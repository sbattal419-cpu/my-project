// ════════════════════════════════════════════════════════════════
// FILE: src/App.tsx
// جذر التطبيق — يحتوي التوجيه والسياقات العامة
// للتعديل: ابحث عن Route لإضافة صفحة جديدة
// خريطة الصفحات:
//   /              → HomePage
//   /login         → LoginPage
//   /register      → RegisterPage
//   /register-right → RegisterRightPage  [محمي]
//   /verify        → VerifyPage
//   /certificates  → CertificatesPage
//   /admin         → AdminDashboard      [محمي]
//   /reset-password → ResetPasswordPage
//   /registry      → PublicRegistryPage
//   /privacy | /terms | /accessibility → صفحات قانونية
// ════════════════════════════════════════════════════════════════
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
import { AuthProvider } from './context/AuthContext'
import { playClick, playNav, playHover } from './lib/sounds'
import { LanguageProvider } from './context/LanguageContext'
import HomePage from './pages/HomePage'
import ProtectedRoute from './components/ProtectedRoute'

const LoginPage = lazy(() => import('./pages/LoginPage'))
const RegisterPage = lazy(() => import('./pages/RegisterPage'))
const RegisterRightPage = lazy(() => import('./pages/RegisterRightPage'))
const VerifyPage = lazy(() => import('./pages/VerifyPage'))
const CertificatesPage = lazy(() => import('./pages/CertificatesPage'))
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'))
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'))
const PublicRegistryPage = lazy(() => import('./pages/PublicRegistryPage'))
const PrivacyPage = lazy(() => import('./pages/PrivacyPage'))
const TermsPage = lazy(() => import('./pages/TermsPage'))
const AccessibilityPage = lazy(() => import('./pages/AccessibilityPage'))

// SoundLayer — يُضيف أصوات نقر/hover على كل الأزرار والروابط تلقائياً
// يعمل بـ delegation (مستمع واحد على document) لكفاءة أفضل
function SoundLayer() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest('a, button, [role="button"]')
      if (!el || el.hasAttribute('data-no-sound')) return
      const isNav = el.tagName === 'A' && (el as HTMLAnchorElement).href && !(el as HTMLAnchorElement).href.includes('#')
      isNav ? playNav() : playClick()
    }
    let lastHovered: Element | null = null
    const onHover = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest('a, button, [role="button"]')
      if (!el || el === lastHovered || el.hasAttribute('data-no-sound')) return
      lastHovered = el
      playHover()
    }
    const onLeave = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest('a, button, [role="button"]')
      if (el === lastHovered) lastHovered = null
    }
    document.addEventListener('click', onClick)
    document.addEventListener('mouseover', onHover)
    document.addEventListener('mouseout', onLeave)
    return () => {
      document.removeEventListener('click', onClick)
      document.removeEventListener('mouseover', onHover)
      document.removeEventListener('mouseout', onLeave)
    }
  }, [])
  return null
}

export default function App() {
  return (
    <BrowserRouter>
      <SoundLayer />
      <LanguageProvider>
        <AuthProvider>
          <Suspense fallback={null}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/register-right" element={<ProtectedRoute><RegisterRightPage /></ProtectedRoute>} />
              <Route path="/verify" element={<VerifyPage />} />
              <Route path="/certificates" element={<CertificatesPage />} />
              <Route path="/admin" element={<ProtectedRoute><AdminDashboard /></ProtectedRoute>} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/accessibility" element={<AccessibilityPage />} />
              <Route path="/registry" element={<PublicRegistryPage />} />
            </Routes>
          </Suspense>
        </AuthProvider>
      </LanguageProvider>
    </BrowserRouter>
  )
}
