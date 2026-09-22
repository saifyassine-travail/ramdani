"use client"

import type React from "react"
import { useAuth } from "@/hooks/use-auth"
import { authApiClient } from "@/lib/auth-api"
import MedicalHeader from "./medical-header"
import MedicalSidebar from "./medical-sidebar"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useRef } from "react"
import { GlobalSyncProvider } from "./global-sync-provider"
import { ChatProvider } from "@/components/chat-provider"
import ChatDrawer from "./chat-drawer"
import { PageTransition } from "./page-transition"
import { getRequiredPermission, hasPermission } from "@/lib/permissions"
import { apiClient } from "@/lib/api"
import { ShieldAlert } from "lucide-react"

export function LayoutWrapper({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, user } = useAuth()
  const pathname = usePathname()
  const router = useRouter()

  const isAuthPage = pathname === "/login" || pathname === "/setup"

  const requiredPermission = isAuthenticated ? getRequiredPermission(pathname) : null
  const isAllowed = !requiredPermission || hasPermission(user, requiredPermission)

  // The page guard below stops the blocked page's own component from ever
  // rendering, so its normal API calls (and the audit trail they'd trigger
  // server-side) never fire either. Report the denial here instead, once
  // per pathname so re-renders don't spam the log.
  const reportedPathRef = useRef<string | null>(null)
  useEffect(() => {
    if (!isAuthenticated || isAllowed || !requiredPermission) return
    if (reportedPathRef.current === pathname) return
    reportedPathRef.current = pathname
    apiClient.reportPageAccessDenied(pathname, requiredPermission).catch(() => {})
  }, [isAuthenticated, isAllowed, requiredPermission, pathname])

  useEffect(() => {
    if (isLoading || isAuthenticated || isAuthPage) return
    authApiClient.getSetupStatus().then(({ needsSetup }) => {
      router.push(needsSetup ? "/setup" : "/login")
    })
  }, [isLoading, isAuthenticated, isAuthPage, router])

  const defaultUser = {
    name: user?.name || "Dr. Sarah Johnson",
    // Least-privilege fallback: never default an unresolved/partial user to
    // "admin" — that would briefly reveal admin-only menu items.
    role: user?.role || "nurse",
    permissions: user?.permissions ? (typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions) : [],
    avatar: "/images/default-medcin.jpg",
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-white">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
          <p className="text-gray-600">Chargement...</p>
        </div>
      </div>
    )
  }

  if (isAuthenticated) {
    // The sidebar only HIDES links a user lacks permission for — typing the
    // URL directly still reaches the page. The backend now enforces this too
    // (403 on the API), but the page itself must also refuse to render,
    // otherwise the user sees a broken/empty screen instead of a clear denial.
    // (isAllowed/requiredPermission computed above, also used by the report effect.)
    return (
      <GlobalSyncProvider>
        <ChatProvider>
          <div className="flex h-screen bg-gray-100">
            <MedicalSidebar currentPage="dashboard" user={defaultUser} />
            <div className="flex-1 flex flex-col pl-64 bg-blue-100">
              <MedicalHeader />
              <main className="flex-1 overflow-auto">
                {isAllowed ? (
                  <PageTransition>{children}</PageTransition>
                ) : (
                  <div className="flex h-full items-center justify-center p-8">
                    <div className="max-w-md text-center">
                      <ShieldAlert className="mx-auto mb-4 h-12 w-12 text-amber-500" />
                      <h1 className="text-xl font-semibold text-gray-900">Accès refusé</h1>
                      <p className="mt-2 text-gray-500">
                        Vous n'avez pas la permission d'accéder à cette page. Contactez un administrateur si vous
                        pensez que c'est une erreur.
                      </p>
                    </div>
                  </div>
                )}
              </main>
            </div>
          </div>
          <ChatDrawer />
        </ChatProvider>
      </GlobalSyncProvider>
    )
  }

  return <PageTransition>{children}</PageTransition>
}
