"use client"

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { apiClient, resolveDocumentBackgroundUrl } from "@/lib/api"
import { useToast } from "@/hooks/use-toast"
import { Loader2, Users, Settings as SettingsIcon, Save, Plus, Trash2, Edit, Cloud, Download, Lock, RefreshCw, AlertCircle, CheckCircle2, FileText, Stethoscope, History, Bell, Wallet, CalendarClock, Activity, Monitor, Shield, Receipt, Building2, ScrollText } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import OrdonnanceLayoutEditor from "@/components/ordonnance-layout-editor"
import FactureLayoutEditor from "@/components/facture-layout-editor"
import CertificateLayoutEditor from "@/components/certificate-layout-editor"
import ActivityLogPanel from "@/components/activity-log-panel"
import ClosedDaysManager from "@/components/closed-days-manager"
import { CERTIFICATE_VARIABLES, DEFAULT_CERTIFICATE_TEMPLATE } from "@/lib/certificate-template"
import { useAuth } from "@/hooks/use-auth"

// Les sauvegardes Drive renvoyées par BackupController::listBackups portent
// les clés name / created_at / size / drive_file_id (voir
// GoogleDriveService::listBackups). Le tableau lisait file_name et
// created_time, d'où une colonne Fichier vide et un « Invalid Date »
// produit par new Date(undefined).
interface DriveBackup {
  drive_file_id: string
  name?: string
  size?: string | number
  created_at?: string
  log_status?: string
}

// createdTime est une date RFC 3339 renvoyée par l'API Drive. Une valeur
// absente ou illisible doit donner un tiret, jamais « Invalid Date ».
const formatBackupDate = (value?: string): string => {
  if (!value) return "—"
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })
}

// Drive renvoie la taille en octets, sous forme de chaîne.
const formatBackupSize = (value?: string | number): string => {
  const bytes = typeof value === "number" ? value : parseInt(value ?? "", 10)
  if (!Number.isFinite(bytes)) return "—"
  return (bytes / 1024 / 1024).toFixed(2) + " Mo"
}

// Colonne « Terminé » du tableau de bord : les trois ordres proposés et les
// deux degrés de vert correspondants. Les couleurs reprennent COMPLETED_TIER
// de app/page.tsx — l'aperçu doit montrer ce que le tableau affiche vraiment.
const TIER_STRONG = { accent: "#166534", fg: "#14532d", bg: "#eafaf0", border: "#86efac" }
const TIER_LIGHT = { accent: "#22c55e", fg: "#15803d", bg: "#ffffff", border: "#d6f5e0" }
const TIER_FLAT = { accent: "#16a34a", fg: "#15803d", bg: "#ffffff", border: "#bbf7d0" }
const CTRL = "Contrôle"
const CONS = "Consultation"

const COMPLETED_ORDER_OPTIONS: {
  value: "control_first" | "consultation_first" | "queue"
  label: string
  hint: string
  preview: { label: string; accent: string; fg: string; bg: string; border: string }[]
}[] = [
  {
    value: "control_first",
    label: "Contrôles d'abord",
    hint: "Les contrôles en tête, en vert soutenu ; les consultations en dessous, en vert clair.",
    preview: [
      { label: CTRL, ...TIER_STRONG },
      { label: CTRL, ...TIER_STRONG },
      { label: CONS, ...TIER_LIGHT },
    ],
  },
  {
    value: "consultation_first",
    label: "Consultations d'abord",
    hint: "L'inverse : les consultations en tête et en vert soutenu.",
    preview: [
      { label: CONS, ...TIER_STRONG },
      { label: CONS, ...TIER_STRONG },
      { label: CTRL, ...TIER_LIGHT },
    ],
  },
  {
    value: "queue",
    label: "Aucun regroupement",
    hint: "Ordre de passage seul, une seule nuance de vert comme avant.",
    preview: [
      { label: CONS, ...TIER_FLAT },
      { label: CTRL, ...TIER_FLAT },
      { label: CONS, ...TIER_FLAT },
    ],
  },
]

export default function SettingsPage() {
  const { toast } = useToast()
  const { user } = useAuth()
  const isAdmin = user?.role === "admin"

  // Onglet piloté plutôt que defaultValue : le retour du callback Google
  // (?google_linked=…) doit rouvrir « Sauvegarde », sinon le médecin
  // retombe sur Préférences et ne voit pas le résultat de la liaison.
  const [activeTab, setActiveTab] = useState("preferences")

  // Shared style for the segmented tab buttons (brand-coloured active pill).
  const tabTriggerClass =
    "gap-2 rounded-lg px-4 py-2.5 text-sm font-medium text-gray-500 transition-all hover:text-gray-800 data-[state=active]:bg-[#007090] data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:shadow-cyan-900/20"

  // Role → French label + badge/avatar colours for the Users tab.
  const ROLE_META: Record<string, { label: string; badge: string; avatar: string }> = {
    admin: { label: "Administrateur", badge: "bg-purple-100 text-purple-700", avatar: "bg-gradient-to-br from-purple-500 to-purple-600" },
    nurse: { label: "Infirmière", badge: "bg-emerald-100 text-emerald-700", avatar: "bg-gradient-to-br from-emerald-500 to-emerald-600" },
  }
  const roleMeta = (role?: string) =>
    ROLE_META[role || ""] || { label: role || "—", badge: "bg-gray-100 text-gray-600", avatar: "bg-gradient-to-br from-gray-400 to-gray-500" }
  const userInitials = (name?: string) =>
    (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?"
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [settings, setSettings] = useState<any>(null)
  const [activeCertModel, setActiveCertModel] = useState(0)
  const [users, setUsers] = useState<any[]>([])
  const [showUserDialog, setShowUserDialog] = useState(false)
  const [showPermissionsDialog, setShowPermissionsDialog] = useState(false)
  const [selectedUser, setSelectedUser] = useState<any>(null)
  const [editingUser, setEditingUser] = useState<any>(null)
  const [newUser, setNewUser] = useState({
    name: "",
    email: "",
    password: "",
    role: "nurse"
  })

  // Medical Acts State
  const [newAct, setNewAct] = useState({ name: "", price: "" })

  // Custom Measures State
  const [newMeasure, setNewMeasure] = useState({
    name: "",
    short: "",
    min_value: "",
    max_value: "",
    choices: "",
    color: "red"
  })
  const [measureType, setMeasureType] = useState<"standard" | "choice">("standard")
  const [currentChoice, setCurrentChoice] = useState("")
  const [choicesList, setChoicesList] = useState<string[]>([])

  // Backup & Sync State
  const [currentUserId, setCurrentUserId] = useState<number | null>(null)

  const [backups, setBackups] = useState<DriveBackup[]>([])
  const [isGoogleLinked, setIsGoogleLinked] = useState<boolean | null>(null)
  const [backupLoading, setBackupLoading] = useState(false)
  const [backupPassword, setBackupPassword] = useState("")
  const [showBackupDialog, setShowBackupDialog] = useState(false)
  const [showRestoreDialog, setShowRestoreDialog] = useState(false)
  const [selectedBackupId, setSelectedBackupId] = useState("")

  useEffect(() => {
    fetchSettings()
    fetchUsers()
    fetchUserProfile()

    // Feedback when returning from the Google OAuth callback
    const params = new URLSearchParams(window.location.search)
    if (params.get("google_linked") === "success") {
      toast({ title: "Succès", description: "Google Drive connecté avec succès" })
      setActiveTab("backup")
      window.history.replaceState({}, "", window.location.pathname)
    } else if (params.get("error")) {
      toast({
        title: "Erreur",
        description: "Échec de la connexion à Google Drive. Veuillez réessayer.",
        variant: "destructive",
      })
      setActiveTab("backup")
      window.history.replaceState({}, "", window.location.pathname)
    }
  }, [])

  const fetchUserProfile = async () => {
    try {
      const response = await apiClient.getProfile()
      if (response.success && response.data) {
        setCurrentUserId(response.data.id)
      }
    } catch (error) {
      console.error("Error fetching profile:", error)
    }
  }

  const fetchSettings = async () => {
    try {
      const response = await apiClient.getUserSettings()
      if (response.success) {
        // response.data can sometimes be nested depending on backend wrapping. Fix double-nesting:
        let parsedData = response.data.data ? { ...response.data.data } : { ...response.data }

        // Ensure custom_measures is always an array in local state
        if (typeof parsedData.custom_measures === 'string') {
          try {
            parsedData.custom_measures = JSON.parse(parsedData.custom_measures)
          } catch (e) {
            parsedData.custom_measures = []
          }
        }
        if (!Array.isArray(parsedData.custom_measures)) {
          parsedData.custom_measures = []
        }

        // Ensure medical_acts is always an array
        if (typeof parsedData.medical_acts === 'string') {
          try { parsedData.medical_acts = JSON.parse(parsedData.medical_acts) } catch { parsedData.medical_acts = [] }
        }
        if (!Array.isArray(parsedData.medical_acts)) parsedData.medical_acts = []

        // Parse ordonnance_layout if it's a string
        if (typeof parsedData.ordonnance_layout === 'string') {
          try {
            parsedData.ordonnance_layout = JSON.parse(parsedData.ordonnance_layout)
          } catch (e) {
            parsedData.ordonnance_layout = null
          }
        }

        // Parse facture_layout if it's a string
        if (typeof parsedData.facture_layout === 'string') {
          try {
            parsedData.facture_layout = JSON.parse(parsedData.facture_layout)
          } catch (e) {
            parsedData.facture_layout = null
          }
        }

        // Parse certificate_layout if it's a string
        if (typeof parsedData.certificate_layout === 'string') {
          try {
            parsedData.certificate_layout = JSON.parse(parsedData.certificate_layout)
          } catch (e) {
            parsedData.certificate_layout = null
          }
        }

        // Parse analyse_layout if it's a string
        if (typeof parsedData.analyse_layout === 'string') {
          try {
            parsedData.analyse_layout = JSON.parse(parsedData.analyse_layout)
          } catch (e) {
            parsedData.analyse_layout = null
          }
        }

        // Parse certificate_models if it's a string
        if (typeof parsedData.certificate_models === 'string') {
          try {
            parsedData.certificate_models = JSON.parse(parsedData.certificate_models)
          } catch (e) {
            parsedData.certificate_models = null
          }
        }

        // Resolve background image URLs to the configured backend host so they load
        // on every device (not just the server machine). See resolveDocumentBackgroundUrl.
        parsedData.ordonnance_background = resolveDocumentBackgroundUrl(parsedData.ordonnance_background)
        parsedData.facture_background = resolveDocumentBackgroundUrl(parsedData.facture_background)
        parsedData.certificate_background = resolveDocumentBackgroundUrl(parsedData.certificate_background)
        parsedData.analyse_background = resolveDocumentBackgroundUrl(parsedData.analyse_background)

        localStorage.setItem("app_settings", JSON.stringify(parsedData))
        setSettings(parsedData)
      }
    } catch (error) {
      console.error("Error fetching settings:", error)
    } finally {
      setLoading(false)
    }
  }

  const fetchUsers = async () => {
    try {
      const response = await apiClient.getUsers()
      if (response.success && response.data) {
        // Handle nested data structure
        setUsers(Array.isArray(response.data) ? response.data : response.data.data || [])
      }
    } catch (error) {
      console.error("Error fetching users:", error)
    }
  }

  const fetchBackups = async () => {
    try {
      setBackupLoading(true)
      const response = await apiClient.listBackups()
      if (response.success && response.data) {
        setIsGoogleLinked(true)
        setBackups(response.data.backups || [])
      } else {
        setIsGoogleLinked(false)
      }
    } catch (error) {
      console.error("Error fetching backups:", error)
      setIsGoogleLinked(false)
    } finally {
      setBackupLoading(false)
    }
  }

  // fetchBackups() est le seul endroit qui résout isGoogleLinked, et rien
  // ne l'appelait au premier affichage : l'onglet Sauvegarde restait bloqué
  // sur son spinner indéfiniment (isGoogleLinked === null). Personne ne
  // l'avait remarqué puisque l'onglet lui-même n'était pas atteignable.
  // Déclenché à la première ouverture de l'onglet, pas au montage : la
  // route /api/backup/list est réservée aux admins et inutile tant que
  // l'écran n'est pas ouvert.
  useEffect(() => {
    if (activeTab === "backup" && isAdmin && isGoogleLinked === null && !backupLoading) {
      fetchBackups()
    }
    // fetchBackups n'est pas mémoïsé : on dépend de l'état qu'il résout,
    // et la garde isGoogleLinked === null empêche toute boucle.
  }, [activeTab, isAdmin, isGoogleLinked, backupLoading])

  const handleLinkGoogle = async () => {
    let userId = currentUserId;
    if (!userId) {
      toast({ title: "Information", description: "Vérification de l'identité en cours..." })
      try {
        const response = await apiClient.getProfile()
        if (response.success && response.data) {
          userId = response.data.id
          setCurrentUserId(userId)
        }
      } catch (error) {
        console.error("Error fetching profile on click", error)
      }
    }

    if (!userId) {
      toast({ title: "Erreur", description: "Veuillez vous reconnecter pour lier votre compte Google.", variant: "destructive" })
      return
    }
    window.location.href = apiClient.getGoogleOAuthUrl(userId)
  }

  const handleCreateBackup = async () => {
    // Doit rester aligné sur BackupController::createBackup, qui exige
    // Password::min(12)->uncompromised(). Le seuil est plus haut que pour
    // un mot de passe de compte : ce mot de passe dérive la clé AES de
    // l'export complet de la base, attaquable hors ligne par quiconque
    // obtient le fichier. La restauration, elle, reste à 6 caractères
    // pour ne pas rendre illisibles les sauvegardes déjà créées.
    if (!backupPassword || backupPassword.length < 12) {
      toast({
        title: "Mot de passe trop court",
        description: "Il doit contenir au moins 12 caractères : il protège l'export complet du dossier patients.",
        variant: "destructive",
      })
      return
    }
    try {
      setBackupLoading(true)
      const response = await apiClient.createBackup(backupPassword)
      if (response.success) {
        toast({ title: "Succès", description: "Sauvegarde créée avec succès" })
        setShowBackupDialog(false)
        setBackupPassword("")
        fetchBackups()
      } else {
        toast({ title: "Erreur", description: response.message || "Erreur de création", variant: "destructive" })
      }
    } catch (error) {
      toast({ title: "Erreur", description: "Une erreur est survenue", variant: "destructive" })
    } finally {
      setBackupLoading(false)
    }
  }

  const handleRestoreBackup = async () => {
    if (!backupPassword || backupPassword.length < 6) {
      toast({ title: "Erreur", description: "Mot de passe requis", variant: "destructive" })
      return
    }
    if (!selectedBackupId) return

    if (!confirm("Attention: Cette action écrasera vos données locales par les données de la sauvegarde (les données les plus récentes seront conservées). Continuer ?")) {
      return
    }

    try {
      setBackupLoading(true)
      const response = await apiClient.restoreBackup(selectedBackupId, backupPassword)
      if (response.success) {
        toast({ title: "Succès", description: "Données restaurées avec succès. Veuillez rafraîchir la page." })
        setShowRestoreDialog(false)
        setBackupPassword("")
      } else {
        toast({ title: "Erreur", description: response.message || "Mot de passe incorrect ou erreur réseau", variant: "destructive" })
      }
    } catch (error) {
      toast({ title: "Erreur", description: "Une erreur est survenue", variant: "destructive" })
    } finally {
      setBackupLoading(false)
    }
  }

  // Helper: extract only the DB columns we care about, stripping any API wrapper fields
  const sanitizeSettings = (s: any) => {
    if (!s) return {}
    const { success, message, data, ...flat } = s
    // If the old state was { success, data: { real settings } }, flatten properly
    const base = data && typeof data === 'object' && !Array.isArray(data)
      ? { ...data, ...flat }
      : flat

    return base
  }

  const handleSaveSettings = async () => {
    setSaving(true)
    try {
      const payload = sanitizeSettings(settings)
      const response = await apiClient.updateUserSettings(payload)
      if (response.success) {
        // After save, refresh settings from backend to keep state in sync
        await fetchSettings()
        toast({
          title: "Succès",
          description: "Paramètres enregistrés avec succès",
        })
      } else {
        toast({
          title: "Erreur",
          description: response.message || "Erreur lors de l'enregistrement",
          variant: "destructive",
        })
      }
    } catch (error) {
      toast({
        title: "Erreur",
        description: "Erreur lors de l'enregistrement des paramètres",
        variant: "destructive",
      })
    } finally {
      setSaving(false)
    }
  }

  const handleCreateUser = async () => {
    try {
      const response = await apiClient.createUser(newUser)
      if (response.success) {
        toast({
          title: "Succès",
          description: "Utilisateur créé avec succès",
        })
        setShowUserDialog(false)
        setNewUser({ name: "", email: "", password: "", role: "nurse" })
        fetchUsers()
      } else {
        toast({
          title: "Erreur de validation",
          description: response.errors
            ? Object.values(response.errors).flat().join("\n")
            : (response.message || "Erreur lors de la création"),
          variant: "destructive",
        })
      }
    } catch (error: any) {
      console.error("Failed to create user:", error)
      toast({
        title: "Erreur",
        description: "Erreur lors de la création de l'utilisateur",
        variant: "destructive",
      })
    }
  }

  const handleDeleteUser = async (id: number) => {
    if (!confirm("Êtes-vous sûr de vouloir supprimer cet utilisateur ?")) return

    try {
      const response = await apiClient.deleteUser(id)
      if (response.success) {
        toast({
          title: "Succès",
          description: "Utilisateur supprimé avec succès",
        })
        fetchUsers()
      }
    } catch (error) {
      toast({
        title: "Erreur",
        description: "Erreur lors de la suppression",
        variant: "destructive",
      })
    }
  }

  const handleUserClick = (user: any) => {
    setSelectedUser(user)
    setShowPermissionsDialog(true)
  }

  const availableRoutes = [
    { id: "dashboard", label: "Tableau de Bord" },
    { id: "medecin", label: "Espace Médecin" },
    { id: "patients", label: "Patients" },
    { id: "medicaments", label: "Médicaments" },
    { id: "stock", label: "Stock" },
    { id: "analyses", label: "Analyses" },
    // « Actualités » (permission "research") et « Lettres » sont masqués pour
    // cette livraison, comme « Radiologie IA » : on ne propose donc plus la
    // case correspondante ici. Les droits déjà accordés restent en base.
    { id: "statistics", label: "Statistiques" },
    { id: "settings", label: "Paramètres" },
  ]

  const togglePermission = (routeId: string) => {
    if (!selectedUser) return

    const currentPermissions = selectedUser.permissions ? JSON.parse(selectedUser.permissions) : []
    const newPermissions = currentPermissions.includes(routeId)
      ? currentPermissions.filter((p: string) => p !== routeId)
      : [...currentPermissions, routeId]

    setSelectedUser({
      ...selectedUser,
      permissions: JSON.stringify(newPermissions)
    })
  }

  const handleSavePermissions = async () => {
    if (!selectedUser) return

    try {
      const permissions = selectedUser.permissions ? JSON.parse(selectedUser.permissions) : []
      const response = await apiClient.updateUserPermissions(selectedUser.id, permissions)

      if (response.success) {
        toast({
          title: "Succès",
          description: "Permissions mises à jour avec succès",
        })
        setShowPermissionsDialog(false)
        fetchUsers()
      }
    } catch (error) {
      toast({
        title: "Erreur",
        description: "Erreur lors de la mise à jour des permissions",
        variant: "destructive",
      })
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-3 text-gray-500">
          <Loader2 className="w-8 h-8 animate-spin text-[#007090]" />
          <p className="text-sm">Chargement des paramètres…</p>
        </div>
      </div>
    )
  }

  return (
    <div className="p-6 md:p-8 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="mb-8 flex items-center gap-4">
        <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#007090] to-[#005570] text-white shadow-lg shadow-cyan-900/20">
          <SettingsIcon className="h-7 w-7" />
        </div>
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-gray-900">Paramètres</h1>
          <p className="text-gray-500 mt-1">Gérez vos préférences, votre équipe et vos sauvegardes</p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <div className="overflow-x-auto pb-2 -mx-1 px-1">
          <TabsList className="h-auto w-max inline-flex gap-1 rounded-xl border border-gray-100 bg-white p-1.5 shadow-sm">
            <TabsTrigger value="preferences" className={tabTriggerClass}>
              <SettingsIcon className="w-4 h-4" />
              Préférences
            </TabsTrigger>
            {isAdmin && (
              <TabsTrigger value="users" className={tabTriggerClass}>
                <Users className="w-4 h-4" />
                Utilisateurs
              </TabsTrigger>
            )}
            <TabsTrigger value="documents" className={tabTriggerClass}>
              <FileText className="w-4 h-4" />
              Documents
            </TabsTrigger>
            {isAdmin && (
              <TabsTrigger value="backup" className={tabTriggerClass}>
                <Cloud className="w-4 h-4" />
                Sauvegarde
              </TabsTrigger>
            )}
            {isAdmin && (
              <TabsTrigger value="activity" className={tabTriggerClass}>
                <History className="w-4 h-4" />
                Journal
              </TabsTrigger>
            )}
          </TabsList>
        </div>

        {/* Preferences Tab */}
        <TabsContent value="preferences" className="space-y-6">
          {/* Congés et absences — réservé au compte médecin */}
          {isAdmin && <ClosedDaysManager />}

          {/* Case Description Configuration */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Activity className="h-5 w-5 text-purple-600" />
                Mesures Personnalisées
              </CardTitle>
              <CardDescription>Ajoutez d'autres métriques à la consultation avec le code couleur (min/max)</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Custom Measures Section */}
              </div>

              {/* Custom Measures Section */}
              <div className="pt-2">

                <div className="space-y-3">
                  {(Array.isArray(settings?.custom_measures) ? settings.custom_measures : []).map((measure: any, idx: number) => (
                    <div key={idx} className="flex items-center justify-between p-3 border rounded-lg bg-white border border-gray-100">
                      <div className="flex items-center gap-3">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs
                          ${measure.color === 'red' ? 'bg-red-100 text-red-600' :
                            measure.color === 'blue' ? 'bg-blue-100 text-blue-600' :
                              measure.color === 'orange' ? 'bg-orange-100 text-orange-600' :
                                measure.color === 'purple' ? 'bg-purple-100 text-purple-600' :
                                  'bg-gray-100 text-gray-600'}`}
                        >
                          {measure.short}
                        </div>
                        <div>
                          <Label className="font-medium block">{measure.name}</Label>
                          <span className="text-xs text-gray-500">
                            {measure.choices ? `Choix: ${measure.choices}` : `Min: ${measure.min_value} | Max: ${measure.max_value}`}
                          </span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={async () => {
                          const current = Array.isArray(settings?.custom_measures) ? [...settings.custom_measures] : [];
                          current.splice(idx, 1);
                          const newSettings = { ...settings, custom_measures: current };
                          setSettings(newSettings);
                          try {
                            await apiClient.updateUserSettings(sanitizeSettings(newSettings));
                            await fetchSettings();
                          } catch (e) {
                            console.error("Failed to auto-save settings", e);
                          }
                        }}
                        className="text-red-500 hover:text-red-700 hover:bg-red-50 h-8 w-8 p-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}

                  <div className="grid grid-cols-12 gap-2 mt-4 items-start bg-gray-50 p-3 rounded-lg border border-gray-200 border-dashed">
                    <Tabs value={measureType} onValueChange={(val: any) => setMeasureType(val)} className="col-span-12 w-full mb-2">
                      <TabsList className="grid w-full grid-cols-2">
                        <TabsTrigger value="standard">Standard (Min/Max)</TabsTrigger>
                        <TabsTrigger value="choice">Choix Multiples</TabsTrigger>
                      </TabsList>
                    </Tabs>

                    <div className="col-span-12 grid grid-cols-12 gap-2 items-end">
                      <div className={measureType === "choice" ? "col-span-4 space-y-1" : "col-span-3 space-y-1"}>
                        <Label className="text-xs">Nom complet</Label>
                        <Input
                          placeholder="Ex: SpO2"
                          className="h-8 text-sm"
                          value={newMeasure.name}
                          onChange={(e) => setNewMeasure({ ...newMeasure, name: e.target.value })}
                        />
                      </div>
                      <div className={measureType === "choice" ? "col-span-4 space-y-1" : "col-span-2 space-y-1"}>
                        <Label className="text-xs">Sigle</Label>
                        <Input
                          placeholder="Ex: O2"
                          maxLength={3}
                          className="h-8 text-sm"
                          value={newMeasure.short}
                          onChange={(e) => setNewMeasure({ ...newMeasure, short: e.target.value })}
                        />
                      </div>

                      {measureType === "standard" && (
                        <>
                          <div className="col-span-2 space-y-1">
                            <Label className="text-xs">Min</Label>
                            <Input
                              type="text"
                              placeholder="Ex: 95"
                              className="h-8 text-sm"
                              value={newMeasure.min_value}
                              onChange={(e) => setNewMeasure({ ...newMeasure, min_value: e.target.value })}
                            />
                          </div>
                          <div className="col-span-2 space-y-1">
                            <Label className="text-xs">Max</Label>
                            <Input
                              type="text"
                              placeholder="Ex: 100"
                              className="h-8 text-sm"
                              value={newMeasure.max_value}
                              onChange={(e) => setNewMeasure({ ...newMeasure, max_value: e.target.value })}
                            />
                          </div>
                        </>
                      )}

                      <div className={measureType === "choice" ? "col-span-4 space-y-1" : "col-span-2 space-y-1"}>
                        <Label className="text-xs">Couleur</Label>
                        <Select value={newMeasure.color} onValueChange={(val) => setNewMeasure({ ...newMeasure, color: val })}>
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="red">Rouge</SelectItem>
                            <SelectItem value="blue">Bleu</SelectItem>
                            <SelectItem value="orange">Orange</SelectItem>
                            <SelectItem value="purple">Violet</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {measureType === "standard" && (
                        <div className="col-span-1">
                          <Button
                            type="button"
                            className="h-8 w-full bg-blue-600 hover:bg-blue-700 p-0 flex items-center justify-center"
                            onClick={async () => {
                              if (!newMeasure.name) {
                                toast({ title: "Erreur", description: "Le nom de la mesure est requis", variant: "destructive" });
                                return;
                              }
                              const current = Array.isArray(settings?.custom_measures) ? [...settings.custom_measures] : [];
                              current.push(newMeasure);
                              const newSettings = { ...settings, custom_measures: current };
                              setSettings(newSettings);
                              setNewMeasure({ name: "", short: "", min_value: "", max_value: "", choices: "", color: "red" });
                              try {
                                const res = await apiClient.updateUserSettings(sanitizeSettings(newSettings));
                                if (!res.success) {
                                  toast({ title: "Erreur API", description: res.message, variant: "destructive" });
                                } else {
                                  toast({ title: "Succès", description: "Mesure ajoutée." });
                                }
                                await fetchSettings();
                              } catch (e) {
                                console.error("Failed to auto-save settings", e);
                                toast({ title: "Erreur Inattendue", description: String(e), variant: "destructive" });
                              }
                            }}
                          >
                            <Plus className="w-4 h-4" />
                          </Button>
                        </div>
                      )}
                    </div>

                    {measureType === "choice" && (
                      <div className="col-span-12 mt-4 space-y-3 p-3 bg-white rounded border border-gray-200">
                        <Label className="text-xs font-semibold">Options de la liste déroulante</Label>
                        <div className="flex gap-2">
                          <Input
                            type="text"
                            placeholder="Ex: ++"
                            className="h-8 text-sm flex-1"
                            value={currentChoice}
                            onChange={(e) => setCurrentChoice(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                if (currentChoice.trim() && !choicesList.includes(currentChoice.trim())) {
                                  setChoicesList([...choicesList, currentChoice.trim()]);
                                  setCurrentChoice("");
                                }
                              }
                            }}
                          />
                          <Button
                            type="button"
                            className="h-8 bg-gray-800 hover:bg-gray-900 text-xs"
                            onClick={() => {
                              if (currentChoice.trim() && !choicesList.includes(currentChoice.trim())) {
                                setChoicesList([...choicesList, currentChoice.trim()]);
                                setCurrentChoice("");
                              }
                            }}
                          >
                            Ajouter ce choix
                          </Button>
                        </div>

                        {choicesList.length > 0 && (
                          <div className="flex flex-wrap gap-2 mt-2" style={{ minHeight: '32px' }}>
                            {choicesList.map((choice, i) => (
                              <span key={i} className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 border border-blue-200 px-2 py-1 rounded text-xs font-semibold">
                                {choice}
                                <button
                                  type="button"
                                  className="text-blue-400 hover:text-red-500 rounded-full"
                                  onClick={() => setChoicesList(choicesList.filter((_, index) => index !== i))}
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        <Button
                          type="button"
                          className="h-8 w-full bg-blue-600 hover:bg-blue-700 mt-2"
                          onClick={async () => {
                            if (!newMeasure.name) {
                              toast({ title: "Erreur", description: "Le nom de la mesure est requis", variant: "destructive" });
                              return;
                            }
                            if (choicesList.length === 0) {
                              toast({ title: "Erreur", description: "Veuillez ajouter au moins un choix", variant: "destructive" });
                              return;
                            }
                            const finalMeasure = { ...newMeasure, choices: choicesList.join(',') };

                            const current = Array.isArray(settings?.custom_measures) ? [...settings.custom_measures] : [];
                            current.push(finalMeasure);
                            const newSettings = { ...settings, custom_measures: current };
                            setSettings(newSettings);

                            setNewMeasure({ name: "", short: "", min_value: "", max_value: "", choices: "", color: "red" });
                            setMeasureType("standard");
                            setChoicesList([]);
                            setCurrentChoice("");

                            try {
                              const res = await apiClient.updateUserSettings(sanitizeSettings(newSettings));
                              if (!res.success) {
                                toast({ title: "Erreur API", description: res.message, variant: "destructive" });
                              } else {
                                toast({ title: "Succès", description: "Mesure (Choix) ajoutée." });
                              }
                              await fetchSettings();
                            } catch (e) {
                              console.error("Failed to auto-save settings", e);
                              toast({ title: "Erreur Inattendue", description: String(e), variant: "destructive" });
                            }
                          }}
                        >
                          Enregistrer la mesure ({choicesList.length} choix)
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Default Prices */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Wallet className="h-5 w-5 text-emerald-600" />
                Prix par défaut
              </CardTitle>
              <CardDescription>Définissez les tarifs de base pour les actes de consultation et de contrôle</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="consultation_price">Prix Consultation (DH)</Label>
                  <Input
                    id="consultation_price"
                    type="number"
                    min="0"
                    step="1"
                    placeholder="250"
                    value={settings?.default_consultation_price ?? 250}
                    onChange={(e) => setSettings({ ...settings, default_consultation_price: Number(e.target.value) })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="control_price">Prix Contrôle (DH)</Label>
                  <Input
                    id="control_price"
                    type="number"
                    min="0"
                    step="1"
                    placeholder="0"
                    value={settings?.default_control_price ?? 0}
                    onChange={(e) => setSettings({ ...settings, default_control_price: Number(e.target.value) })}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Control Appointment Defaults */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="h-5 w-5 text-amber-600" />
                Rendez-vous de contrôle
              </CardTitle>
              <CardDescription>Nombre de jours proposé par défaut lors de l'ajout d'un contrôle</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="control_days">Nombre de jours par défaut</Label>
                  <Input
                    id="control_days"
                    type="number"
                    min="1"
                    step="1"
                    placeholder="90"
                    value={settings?.default_control_days ?? 90}
                    onChange={(e) => setSettings({ ...settings, default_control_days: Number(e.target.value) })}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Medical Acts */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Stethoscope className="h-5 w-5 text-blue-600" />
                Actes Médicaux
              </CardTitle>
              <CardDescription>Personnalisez la liste des actes et leurs tarifs affichés lors des consultations</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {/* List */}
              <div className="space-y-2">
                {(Array.isArray(settings?.medical_acts) ? settings.medical_acts : []).map((act: any, idx: number) => (
                  <div key={idx} className="flex items-center gap-3 p-3 border rounded-lg bg-white">
                    <span className="flex-1 text-sm font-medium text-gray-800">{act.name}</span>
                    <Input
                      type="number"
                      min="0"
                      step="1"
                      value={act.price}
                      onChange={(e) => {
                        const updated = [...(settings?.medical_acts ?? [])]
                        updated[idx] = { ...act, price: Number(e.target.value) }
                        setSettings({ ...settings, medical_acts: updated })
                      }}
                      className="w-28 h-8 text-sm text-right"
                    />
                    <span className="text-xs text-gray-400 w-6">DH</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 w-8 p-0 text-red-400 hover:text-red-600 hover:bg-red-50"
                      onClick={async () => {
                        const updated = [...(settings?.medical_acts ?? [])]
                        updated.splice(idx, 1)
                        const next = { ...settings, medical_acts: updated }
                        setSettings(next)
                        try {
                          await apiClient.updateUserSettings(sanitizeSettings(next))
                          await fetchSettings()
                          toast({ title: "Succès", description: "Acte supprimé" })
                        } catch { toast({ title: "Erreur", description: "Impossible de supprimer", variant: "destructive" }) }
                      }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
              </div>

              {/* Add new act */}
              <div className="flex gap-2 items-end pt-2 border-t">
                <div className="flex-1 space-y-1">
                  <Label className="text-xs">Nom de l'acte</Label>
                  <Input
                    placeholder="Ex: Biopsie"
                    className="h-8 text-sm"
                    value={newAct.name}
                    onChange={(e) => setNewAct({ ...newAct, name: e.target.value })}
                  />
                </div>
                <div className="w-28 space-y-1">
                  <Label className="text-xs">Prix (DH)</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder="0"
                    className="h-8 text-sm"
                    value={newAct.price}
                    onChange={(e) => setNewAct({ ...newAct, price: e.target.value })}
                  />
                </div>
                <Button
                  className="h-8 bg-blue-600 hover:bg-blue-700 shrink-0"
                  disabled={!newAct.name.trim()}
                  onClick={async () => {
                    if (!newAct.name.trim()) return
                    const updated = [...(settings?.medical_acts ?? []), { name: newAct.name.trim(), price: Number(newAct.price) || 0 }]
                    const next = { ...settings, medical_acts: updated }
                    setSettings(next)
                    setNewAct({ name: "", price: "" })
                    try {
                      await apiClient.updateUserSettings(sanitizeSettings(next))
                      await fetchSettings()
                      toast({ title: "Succès", description: "Acte ajouté" })
                    } catch { toast({ title: "Erreur", description: "Impossible d'ajouter", variant: "destructive" }) }
                  }}
                >
                  <Plus className="w-4 h-4 mr-1" />
                  Ajouter
                </Button>
              </div>

              {/* Save prices button */}
              <div className="flex justify-end pt-1">
                <Button
                  size="sm"
                  className="bg-green-600 hover:bg-green-700"
                  onClick={async () => {
                    try {
                      await apiClient.updateUserSettings(sanitizeSettings(settings))
                      await fetchSettings()
                      toast({ title: "Succès", description: "Tarifs des actes enregistrés" })
                    } catch { toast({ title: "Erreur", description: "Enregistrement échoué", variant: "destructive" }) }
                  }}
                >
                  <Save className="w-3 h-3 mr-1" />
                  Enregistrer les tarifs
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Notification Settings */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-rose-600" />
                Notifications
              </CardTitle>
              <CardDescription>Gérez vos préférences de notification</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between p-4 rounded-xl border border-gray-100 bg-gray-50/60 hover:bg-gray-50 transition-colors">
                <div>
                  <Label>Notifications par email</Label>
                  <p className="text-sm text-gray-500">Recevoir des emails pour les nouveaux rendez-vous</p>
                </div>
                <Switch
                  checked={settings?.email_notifications ?? true}
                  onCheckedChange={(checked) => setSettings({ ...settings, email_notifications: checked })}
                />
              </div>

              <div className="flex items-center justify-between p-4 rounded-xl border border-gray-100 bg-gray-50/60 hover:bg-gray-50 transition-colors">
                <div>
                  <Label>Rappels SMS aux patients</Label>
                  <p className="text-sm text-gray-500">Envoyer des rappels automatiques</p>
                </div>
                <Switch
                  checked={settings?.sms_reminders ?? true}
                  onCheckedChange={(checked) => setSettings({ ...settings, sms_reminders: checked })}
                />
              </div>

              <div className="space-y-2">
                <Label>Timing des rappels</Label>
                <Select
                  value={settings?.reminder_timing || "1_day"}
                  onValueChange={(value) => setSettings({ ...settings, reminder_timing: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="2_hours">2 heures avant</SelectItem>
                    <SelectItem value="1_day">1 jour avant</SelectItem>
                    <SelectItem value="2_days">2 jours avant</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Heure d'envoi du rappel WhatsApp (veille du rendez-vous)</Label>
                <Select
                  value={String(settings?.whatsapp_reminder_hour ?? 11)}
                  onValueChange={(value) => setSettings({ ...settings, whatsapp_reminder_hour: Number(value) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 24 }, (_, hour) => (
                      <SelectItem key={hour} value={String(hour)}>
                        {String(hour).padStart(2, "0")}:00
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-sm text-gray-500">
                  Les patients dont le rendez-vous est le lendemain reçoivent un rappel WhatsApp à cette heure.
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Display Settings */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Monitor className="h-5 w-5 text-cyan-600" />
                Affichage
              </CardTitle>
              <CardDescription>Personnalisez l'interface</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between p-4 rounded-xl border border-gray-100 bg-gray-50/60 hover:bg-gray-50 transition-colors">
                <div>
                  <Label>Afficher le champ DDR</Label>
                  <p className="text-sm text-gray-500">Afficher la Date des Dernières Règles dans les détails du rendez-vous</p>
                </div>
                <Switch
                  checked={settings?.show_ddr ?? true}
                  onCheckedChange={(checked) => setSettings({ ...settings, show_ddr: checked })}
                />
              </div>

              <div className="flex items-center justify-between p-4 rounded-xl border border-gray-100 bg-gray-50/60 hover:bg-gray-50 transition-colors">
                <div>
                  <Label>Séparer le dosage du nom de marque</Label>
                  <p className="text-sm text-gray-500">
                    Afficher « AMOXIL » et « 1 G » dans deux colonnes distinctes plutôt que
                    « AMOXIL 1 G » sur une seule ligne
                  </p>
                </div>
                <Switch
                  checked={settings?.separate_dosage ?? false}
                  onCheckedChange={(checked) => setSettings({ ...settings, separate_dosage: checked })}
                />
              </div>

              <div className="flex items-center justify-between p-4 rounded-xl border border-gray-100 bg-gray-50/60 hover:bg-gray-50 transition-colors">
                <div>
                  <Label>Afficher le remboursement CNSS / CNOPS</Label>
                  <p className="text-sm text-gray-500">
                    Montrer la prise en charge et la base de remboursement dans la liste des médicaments
                  </p>
                </div>
                <Switch
                  checked={settings?.show_reimbursement ?? true}
                  onCheckedChange={(checked) => setSettings({ ...settings, show_reimbursement: checked })}
                />
              </div>

              <div className="flex items-center justify-between p-4 rounded-xl border border-gray-100 bg-gray-50/60 hover:bg-gray-50 transition-colors">
                <div>
                  <Label>Suggestions automatiques (Description du cas)</Label>
                  <p className="text-sm text-gray-500">
                    Proposer une complétion en gris pendant la saisie ; appuyez sur Tab pour l'accepter
                  </p>
                </div>
                <Switch
                  checked={settings?.case_autosuggest ?? true}
                  onCheckedChange={(checked) => setSettings({ ...settings, case_autosuggest: checked })}
                />
              </div>

              {/* Colonne « Terminé » du tableau de bord : regroupement par type */}
              <div className="p-4 rounded-xl border border-gray-100 bg-gray-50/60">
                <Label className="block mb-1">Colonne « Terminé » — ordre et couleurs</Label>
                <p className="text-sm text-gray-500 mb-4">
                  Choisissez l'ordre des cartes terminées sur le tableau de bord. Les deux types
                  reçoivent alors deux degrés de vert : soutenu pour le premier groupe, clair pour
                  le second. L'ordre de passage (numéro d'ordre) est conservé à l'intérieur de
                  chaque groupe.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {COMPLETED_ORDER_OPTIONS.map((opt) => {
                    const active = (settings?.completed_group_order ?? "control_first") === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setSettings({ ...settings, completed_group_order: opt.value })}
                        className={`text-left rounded-xl border-2 p-4 transition-all ${
                          active
                            ? "border-[#007090] bg-[#007090]/5 ring-2 ring-[#007090]/15"
                            : "border-gray-200 bg-white hover:border-gray-300"
                        }`}
                      >
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-sm font-semibold text-gray-800">{opt.label}</span>
                          <span
                            className={`flex h-4 w-4 flex-none items-center justify-center rounded-full border-2 ${
                              active ? "border-[#007090]" : "border-gray-300"
                            }`}
                          >
                            {active && <span className="h-2 w-2 rounded-full bg-[#007090]" />}
                          </span>
                        </div>
                        <div className="space-y-1.5 rounded-lg border p-2"
                          style={{ background: "#f0fdf4", borderColor: "#bbf7d0" }}>
                          {opt.preview.map((row, i) => (
                            <div
                              key={i}
                              className="flex items-center gap-1.5 rounded border px-1.5 py-1"
                              style={{ background: row.bg, borderColor: row.border }}
                            >
                              <span className="h-2.5 w-[3px] flex-none rounded-full" style={{ background: row.accent }} />
                              <span className="text-[8px] font-semibold" style={{ color: row.fg }}>
                                {row.label}
                              </span>
                              <span className="ml-auto h-1 w-6 rounded" style={{ background: row.border }} />
                            </div>
                          ))}
                        </div>
                        <p className="mt-3 text-xs text-gray-500">{opt.hint}</p>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="p-4 rounded-xl border border-gray-100 bg-gray-50/60">
                <Label className="block mb-1">Description du cas — mode d'affichage</Label>
                <p className="text-sm text-gray-500 mb-4">
                  Choisissez comment la description du cas se comporte pendant les consultations.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Standard */}
                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, case_description_cumulative: false })}
                    className={`text-left rounded-xl border-2 p-4 transition-all ${
                      !settings?.case_description_cumulative
                        ? "border-[#007090] bg-[#007090]/5 ring-2 ring-[#007090]/15"
                        : "border-gray-200 bg-white hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="flex items-center gap-2 text-sm font-semibold text-gray-800">
                        <FileText className="w-4 h-4 text-gray-500" />
                        Standard
                      </span>
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                          !settings?.case_description_cumulative ? "border-[#007090]" : "border-gray-300"
                        }`}
                      >
                        {!settings?.case_description_cumulative && (
                          <span className="h-2 w-2 rounded-full bg-[#007090]" />
                        )}
                      </span>
                    </div>
                    <div className="relative h-[92px] rounded-lg border border-gray-200 bg-white p-2.5">
                      {/* Old note discarded behind */}
                      <div className="absolute right-3 top-3 h-[58px] w-[70%] -rotate-3 rounded bg-gray-100 border border-gray-200 opacity-70" />
                      {/* Current note replaces it */}
                      <div className="relative rounded bg-blue-50 border border-blue-200 p-2 space-y-1.5 shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="text-[8px] font-semibold text-blue-500">Visite actuelle</span>
                          <RefreshCw className="w-3 h-3 text-blue-400" />
                        </div>
                        <div className="h-1.5 w-full rounded bg-blue-200" />
                        <div className="h-1.5 w-2/3 rounded bg-blue-200" />
                      </div>
                    </div>
                    <p className="mt-3 text-xs text-gray-500">
                      Un seul champ. La description remplace la précédente à chaque visite.
                    </p>
                  </button>

                  {/* Cumulatif */}
                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, case_description_cumulative: true })}
                    className={`text-left rounded-xl border-2 p-4 transition-all ${
                      settings?.case_description_cumulative
                        ? "border-[#007090] bg-[#007090]/5 ring-2 ring-[#007090]/15"
                        : "border-gray-200 bg-white hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="flex items-center gap-2 text-sm font-semibold text-gray-800">
                        <ScrollText className="w-4 h-4 text-indigo-500" />
                        Journal cumulatif
                      </span>
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                          settings?.case_description_cumulative ? "border-[#007090]" : "border-gray-300"
                        }`}
                      >
                        {settings?.case_description_cumulative && (
                          <span className="h-2 w-2 rounded-full bg-[#007090]" />
                        )}
                      </span>
                    </div>
                    <div className="h-[92px] overflow-hidden rounded-lg border border-gray-200 bg-white p-2.5 space-y-1.5">
                      {[
                        { d: "15/05", w: "w-full", isNew: false },
                        { d: "30/05", w: "w-5/6", isNew: false },
                        { d: "20/07", w: "w-3/4", isNew: true },
                      ].map((row) => (
                        <div key={row.d} className="flex items-center gap-1.5">
                          <span className="w-8 shrink-0 text-[8px] font-semibold text-indigo-500">{row.d}</span>
                          <div className={`h-2 rounded border border-indigo-100 bg-indigo-50 ${row.w}`} />
                          {row.isNew && (
                            <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-green-100">
                              <Plus className="h-2.5 w-2.5 text-green-600" />
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                    <p className="mt-3 text-xs text-gray-500">
                      Journal daté : chaque visite ajoute une entrée sous sa date, tout l'historique reste visible.
                    </p>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>Langue</Label>
                  <Select
                    value={settings?.language || "fr"}
                    onValueChange={(value) => setSettings({ ...settings, language: value })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="fr">Français</SelectItem>
                      <SelectItem value="en">English</SelectItem>
                      <SelectItem value="ar">العربية</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Format de date</Label>
                  <Select
                    value={settings?.date_format || "DD/MM/YYYY"}
                    onValueChange={(value) => setSettings({ ...settings, date_format: value })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="DD/MM/YYYY">DD/MM/YYYY</SelectItem>
                      <SelectItem value="MM/DD/YYYY">MM/DD/YYYY</SelectItem>
                      <SelectItem value="YYYY-MM-DD">YYYY-MM-DD</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Format d'heure</Label>
                  <Select
                    value={settings?.time_format || "24h"}
                    onValueChange={(value) => setSettings({ ...settings, time_format: value })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="24h">24 heures</SelectItem>
                      <SelectItem value="12h">12 heures (AM/PM)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="sticky bottom-4 z-10 flex justify-end">
            <Button
              onClick={handleSaveSettings}
              disabled={saving}
              size="lg"
              className="bg-[#007090] hover:bg-[#005570] shadow-lg shadow-cyan-900/20"
            >
              {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
              Enregistrer les paramètres
            </Button>
          </div>
        </TabsContent>


        {/* Users Tab */}
        <TabsContent value="users" className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Users className="h-5 w-5 text-[#007090]" />
                    Gestion des Utilisateurs
                  </CardTitle>
                  <CardDescription>Ajoutez et gérez les infirmières et le personnel</CardDescription>
                </div>
                <Dialog open={showUserDialog} onOpenChange={setShowUserDialog}>
                  <DialogTrigger asChild>
                    <Button className="bg-green-600 hover:bg-green-700">
                      <Plus className="w-4 h-4 mr-2" />
                      Nouvel utilisateur
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Créer un nouvel utilisateur</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 pt-4">
                      <div className="space-y-2">
                        <Label>Nom complet</Label>
                        <Input
                          value={newUser.name}
                          onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                          placeholder="Jean Dupont"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Email</Label>
                        <Input
                          type="email"
                          value={newUser.email}
                          onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                          placeholder="jean@example.com"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Mot de passe</Label>
                        <Input
                          type="password"
                          value={newUser.password}
                          onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                          placeholder="••••••••"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Rôle</Label>
                        <Select value={newUser.role} onValueChange={(value) => setNewUser({ ...newUser, role: value })}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="nurse">Infirmière</SelectItem>
                            <SelectItem value="admin">Administrateur</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <Button onClick={handleCreateUser} className="w-full bg-blue-600 hover:bg-blue-700">
                        Créer l'utilisateur
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {users && users.length > 0 ? (
                  users.map((user) => {
                    const userPermissions = user.permissions ? JSON.parse(user.permissions) : []
                    const meta = roleMeta(user.role)
                    const isAdminUser = user.role === "admin"
                    return (
                      <div
                        key={user.id}
                        className="group relative flex items-center justify-between gap-3 p-4 border border-gray-100 rounded-xl bg-white hover:border-[#007090]/30 hover:shadow-md cursor-pointer transition-all"
                        onClick={() => handleUserClick(user)}
                        title="Modifier les permissions"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className={`relative h-11 w-11 flex-shrink-0 rounded-full ${meta.avatar} flex items-center justify-center text-white font-semibold text-sm shadow-sm`}>
                            {userInitials(user.name)}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-800 truncate">{user.name}</p>
                            <p className="text-sm text-gray-500 truncate">{user.email}</p>
                            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                              <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full ${meta.badge}`}>
                                {isAdminUser && <Shield className="w-3 h-3" />}
                                {meta.label}
                              </span>
                              {isAdminUser ? (
                                <span className="text-[11px] text-gray-400">Accès complet</span>
                              ) : userPermissions.length > 0 ? (
                                <span className="inline-flex items-center gap-1 text-[11px] text-gray-500">
                                  <Lock className="w-3 h-3" />
                                  {userPermissions.length} accès
                                </span>
                              ) : (
                                <span className="text-[11px] text-gray-400">Aucun accès</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleUserClick(user)
                            }}
                            className="h-8 w-8 p-0 text-gray-400 hover:text-[#007090] hover:bg-cyan-50 opacity-0 group-hover:opacity-100 transition-opacity"
                            title="Permissions"
                          >
                            <Lock className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleDeleteUser(user.id)
                            }}
                            className="h-8 w-8 p-0 text-gray-400 hover:text-red-600 hover:bg-red-50"
                            title="Supprimer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="col-span-full text-center py-12 text-gray-400 border-2 border-dashed border-gray-200 rounded-xl">
                    <Users className="w-12 h-12 mx-auto mb-2 opacity-40" />
                    <p className="text-sm">Aucun utilisateur trouvé</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Permissions Dialog */}
          <Dialog open={showPermissionsDialog} onOpenChange={setShowPermissionsDialog}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>Gérer les permissions - {selectedUser?.name}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 pt-4">
                <p className="text-sm text-gray-600">Sélectionnez les routes auxquelles cet utilisateur peut accéder:</p>
                <div className="space-y-2">
                  {availableRoutes.map((route) => {
                    const currentPermissions = selectedUser?.permissions ? JSON.parse(selectedUser.permissions) : []
                    const isChecked = currentPermissions.includes(route.id)

                    return (
                      <label
                        key={route.id}
                        className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg cursor-pointer hover:bg-gray-100 transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => togglePermission(route.id)}
                          className="w-4 h-4 text-blue-600 border-2 border-blue-300 rounded focus:ring-2 focus:ring-blue-500"
                        />
                        <span className="text-sm font-medium text-gray-700">{route.label}</span>
                      </label>
                    )
                  })}
                </div>
                <div className="flex gap-2 pt-4">
                  <Button
                    onClick={handleSavePermissions}
                    className="flex-1 bg-blue-600 hover:bg-blue-700"
                  >
                    Enregistrer
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setShowPermissionsDialog(false)}
                    className="flex-1"
                  >
                    Annuler
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </TabsContent>

        {/* Documents Tab — all personalized document settings in one place */}
        <TabsContent value="documents" key={settings ? "docs-loaded" : "docs-loading"} className="space-y-6">
          {/* Practice / Cabinet Information */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-teal-600" />
                Informations du cabinet
              </CardTitle>
              <CardDescription>
                Utilisées dans l'en-tête des documents et dans le certificat médical (nom, ville, coordonnées).
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label className="text-xs">Nom du cabinet / médecin</Label>
                <Input
                  className="h-9"
                  value={settings?.practice_name || ""}
                  onChange={(e) => setSettings({ ...settings, practice_name: e.target.value })}
                  placeholder="Dr. ..."
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Spécialité</Label>
                <Input
                  className="h-9"
                  value={settings?.specialization || ""}
                  onChange={(e) => setSettings({ ...settings, specialization: e.target.value })}
                  placeholder="Ex: Gynécologie"
                />
              </div>
              <div className="space-y-1 md:col-span-2">
                <Label className="text-xs">Adresse</Label>
                <Input
                  className="h-9"
                  value={settings?.address || ""}
                  onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                  placeholder="Adresse du cabinet"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Ville</Label>
                <Input
                  className="h-9"
                  value={settings?.practice_city || ""}
                  onChange={(e) => setSettings({ ...settings, practice_city: e.target.value })}
                  placeholder="Ex: Oujda"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Téléphone</Label>
                <Input
                  className="h-9"
                  value={settings?.phone || ""}
                  onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                  placeholder="Téléphone"
                />
              </div>
              <div className="space-y-1 md:col-span-2">
                <Label className="text-xs">Email</Label>
                <Input
                  className="h-9"
                  value={settings?.practice_email || ""}
                  onChange={(e) => setSettings({ ...settings, practice_email: e.target.value })}
                  placeholder="email@cabinet.ma"
                />
              </div>
              <div className="md:col-span-2 flex justify-end">
                <Button size="sm" className="bg-green-600 hover:bg-green-700" onClick={handleSaveSettings} disabled={saving}>
                  <Save className="w-3 h-3 mr-1" />
                  Enregistrer
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Ordonnance */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-indigo-600" />
                Configuration de l'Ordonnance
              </CardTitle>
              <CardDescription>
                Personnalisez l'emplacement des éléments sur votre papier d'ordonnance.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <OrdonnanceLayoutEditor
                initialBackground={settings?.ordonnance_background}
                initialLayout={settings?.ordonnance_layout}
                onSave={async (background, layout) => {
                  setSaving(true)
                  try {
                    const newSettings = {
                      ...settings,
                      ordonnance_background: background,
                      ordonnance_layout: layout
                    }
                    const response = await apiClient.updateUserSettings(sanitizeSettings(newSettings))
                    if (response.success) {
                      await fetchSettings()
                      toast({ title: "Succès", description: "Configuration de l'ordonnance enregistrée" })
                    } else {
                      toast({ title: "Erreur", description: response.message || "Échec de l'enregistrement", variant: "destructive" })
                    }
                  } catch (error: any) {
                    toast({ title: "Erreur", description: error?.message || "Échec de l'enregistrement", variant: "destructive" })
                  } finally {
                    setSaving(false)
                  }
                }}
              />
            </CardContent>
          </Card>

          {/* Analyses */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-indigo-600" />
                Configuration de l'Analyse
              </CardTitle>
              <CardDescription>
                Personnalisez l'emplacement des éléments sur votre papier de demande d'analyses.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <OrdonnanceLayoutEditor
                initialBackground={settings?.analyse_background}
                initialLayout={settings?.analyse_layout}
                uploadBackground={(fd) => apiClient.uploadAnalyseBackground(fd)}
                listLabel="Liste des Analyses"
                page2Label="Analyses (page 2)"
                sampleItems={["• Analyse Exemple 1", "• Analyse Exemple 2"]}
                onSave={async (background, layout) => {
                  setSaving(true)
                  try {
                    const newSettings = {
                      ...settings,
                      analyse_background: background,
                      analyse_layout: layout
                    }
                    const response = await apiClient.updateUserSettings(sanitizeSettings(newSettings))
                    if (response.success) {
                      await fetchSettings()
                      toast({ title: "Succès", description: "Configuration de l'analyse enregistrée" })
                    } else {
                      toast({ title: "Erreur", description: response.message || "Échec de l'enregistrement", variant: "destructive" })
                    }
                  } catch (error: any) {
                    toast({ title: "Erreur", description: error?.message || "Échec de l'enregistrement", variant: "destructive" })
                  } finally {
                    setSaving(false)
                  }
                }}
              />
            </CardContent>
          </Card>

          {/* Facture */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-indigo-600" />
                Configuration de la Facture
              </CardTitle>
              <CardDescription>
                Personnalisez l'emplacement des éléments sur votre papier de facture. Le tableau des actes affichera
                les actes médicaux du rendez-vous.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FactureLayoutEditor
                initialBackground={settings?.facture_background}
                initialLayout={settings?.facture_layout}
                onSave={async (background, layout) => {
                  setSaving(true)
                  try {
                    const newSettings = {
                      ...settings,
                      facture_background: background,
                      facture_layout: layout
                    }
                    const response = await apiClient.updateUserSettings(sanitizeSettings(newSettings))
                    if (response.success) {
                      await fetchSettings()
                      toast({ title: "Succès", description: "Configuration de la facture enregistrée" })
                    } else {
                      toast({ title: "Erreur", description: response.message || "Échec de l'enregistrement", variant: "destructive" })
                    }
                  } catch (error: any) {
                    toast({ title: "Erreur", description: error?.message || "Échec de l'enregistrement", variant: "destructive" })
                  } finally {
                    setSaving(false)
                  }
                }}
              />
            </CardContent>
          </Card>

          {/* Certificate Template */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ScrollText className="h-5 w-5 text-indigo-600" />
                Certificat médical — Modèles
              </CardTitle>
              <CardDescription>
                Créez plusieurs modèles de certificat. À l'impression, vous choisirez le modèle à utiliser. Les
                variables ci-dessous sont remplacées automatiquement.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {(() => {
                // Working copy of the models list (falls back to the legacy single template).
                const models: { name: string; template: string }[] =
                  Array.isArray(settings?.certificate_models) && settings.certificate_models.length
                    ? settings.certificate_models
                    : [{ name: "Par défaut", template: settings?.certificate_template || DEFAULT_CERTIFICATE_TEMPLATE }]
                const idx = Math.min(activeCertModel, models.length - 1)
                const writeModels = (next: { name: string; template: string }[]) =>
                  setSettings({ ...settings, certificate_models: next })
                const updateActive = (patch: Partial<{ name: string; template: string }>) =>
                  writeModels(models.map((m, i) => (i === idx ? { ...m, ...patch } : m)))
                return (
                  <>
                    {/* Model tabs */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {models.map((m, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setActiveCertModel(i)}
                          className={`h-8 px-3 rounded-md text-xs font-semibold border transition-colors ${idx === i ? "border-indigo-500 bg-indigo-600 text-white" : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"}`}
                        >
                          {m.name || `Modèle ${i + 1}`}
                        </button>
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs border-dashed"
                        onClick={() => {
                          const next = [...models, { name: `Modèle ${models.length + 1}`, template: DEFAULT_CERTIFICATE_TEMPLATE }]
                          writeModels(next)
                          setActiveCertModel(next.length - 1)
                        }}
                      >
                        <Plus className="w-3 h-3 mr-1" /> Modèle
                      </Button>
                    </div>

                    {/* Active model name + delete */}
                    <div className="flex items-center gap-2">
                      <Input
                        value={models[idx].name}
                        onChange={(e) => updateActive({ name: e.target.value })}
                        placeholder="Nom du modèle"
                        className="h-9 text-sm max-w-xs"
                      />
                      {models.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-red-500 hover:text-red-700 hover:bg-red-50"
                          onClick={() => {
                            const next = models.filter((_, i) => i !== idx)
                            writeModels(next)
                            setActiveCertModel(Math.max(0, idx - 1))
                          }}
                        >
                          <Trash2 className="w-4 h-4 mr-1" /> Supprimer
                        </Button>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {CERTIFICATE_VARIABLES.map((v) => (
                        <span key={v.token} className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-1 text-[11px] text-indigo-700 border border-indigo-100">
                          <code className="font-mono font-semibold">{v.token}</code>
                          <span className="text-indigo-400">— {v.label}</span>
                        </span>
                      ))}
                    </div>
                    <Textarea
                      rows={10}
                      className="font-mono text-sm"
                      value={models[idx].template ?? ""}
                      placeholder={DEFAULT_CERTIFICATE_TEMPLATE}
                      onChange={(e) => updateActive({ template: e.target.value })}
                    />
                    <div className="flex justify-between">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-gray-500"
                        onClick={() => updateActive({ template: DEFAULT_CERTIFICATE_TEMPLATE })}
                      >
                        <RefreshCw className="w-3 h-3 mr-1" />
                        Réinitialiser ce modèle
                      </Button>
                      <Button size="sm" className="bg-green-600 hover:bg-green-700" onClick={handleSaveSettings} disabled={saving}>
                        <Save className="w-3 h-3 mr-1" />
                        Enregistrer
                      </Button>
                    </div>
                  </>
                )
              })()}

              <div className="pt-4 mt-2 border-t">
                <p className="text-sm font-medium text-gray-700 mb-1">Mise en page du certificat</p>
                <p className="text-xs text-gray-500 mb-4">
                  Positionnez le titre, le contenu et la signature sur votre papier à en-tête (comme l'ordonnance et la facture).
                </p>
                <CertificateLayoutEditor
                  initialBackground={settings?.certificate_background}
                  initialLayout={settings?.certificate_layout}
                  onSave={async (background, layout) => {
                    setSaving(true)
                    try {
                      const newSettings = {
                        ...settings,
                        certificate_background: background,
                        certificate_layout: layout,
                      }
                      const response = await apiClient.updateUserSettings(sanitizeSettings(newSettings))
                      if (response.success) {
                        await fetchSettings()
                        toast({ title: "Succès", description: "Mise en page du certificat enregistrée" })
                      } else {
                        toast({ title: "Erreur", description: response.message || "Échec de l'enregistrement", variant: "destructive" })
                      }
                    } catch (error: any) {
                      toast({ title: "Erreur", description: error?.message || "Échec de l'enregistrement", variant: "destructive" })
                    } finally {
                      setSaving(false)
                    }
                  }}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Backup & Sync Tab */}
        <TabsContent value="backup" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Cloud className="w-5 h-5 text-blue-600" />
                Sauvegarde Cloud Automatique
              </CardTitle>
              <CardDescription>
                Synchronisez et sauvegardez vos données de manière sécurisée (chiffrement de bout en bout) sur Google Drive.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isGoogleLinked === null ? (
                <div className="flex items-center justify-center p-8">
                  <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                </div>
              ) : !isGoogleLinked ? (
                <div className="text-center p-8 border-2 border-dashed rounded-lg bg-gray-50">
                  <Cloud className="w-12 h-12 mx-auto text-gray-400 mb-4" />
                  <h3 className="text-lg font-semibold text-gray-900 mb-2">Connecter Google Drive</h3>
                  <p className="text-sm text-gray-500 mb-6 max-w-md mx-auto">
                    Afin de protéger vos données, connectez votre compte Google. Vos données médicales seront chiffrées avec votre mot de passe avant d'être envoyées.
                  </p>
                  <Button onClick={handleLinkGoogle} className="bg-blue-600 hover:bg-blue-700">
                    Associer mon compte Google
                  </Button>
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="flex items-center justify-between p-4 bg-green-50 rounded-lg border border-green-200">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
                        <CheckCircle2 className="w-5 h-5 text-green-600" />
                      </div>
                      <div>
                        <p className="font-semibold text-green-900">Google Drive Connecté</p>
                        <p className="text-sm text-green-700">La sauvegarde automatique nocturne est active.</p>
                      </div>
                    </div>
                    <Button variant="outline" onClick={handleLinkGoogle} className="text-sm">
                      Changer de compte
                    </Button>
                  </div>

                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-gray-800">Historique des Sauvegardes</h3>
                    <div className="flex gap-2">
                      <Button variant="outline" onClick={fetchBackups} disabled={backupLoading}>
                        <RefreshCw className={`w-4 h-4 mr-2 ${backupLoading ? 'animate-spin' : ''}`} />
                        Actualiser
                      </Button>
                      <Dialog open={showBackupDialog} onOpenChange={setShowBackupDialog}>
                        <DialogTrigger asChild>
                          <Button className="bg-blue-600 hover:bg-blue-700">
                            <Cloud className="w-4 h-4 mr-2" />
                            Créer une sauvegarde
                          </Button>
                        </DialogTrigger>
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle>Créer une sauvegarde chiffrée</DialogTitle>
                            <DialogDescription>
                              Vos données seront chiffrées avant l'envoi vers Google Drive. Seul ce mot de passe permettra de les restaurer.
                            </DialogDescription>
                          </DialogHeader>
                          <div className="space-y-4 py-4">
                            <div className="space-y-2">
                              <Label>Mot de passe de chiffrement</Label>
                              <p className="text-xs text-gray-500">
                                Au moins 12 caractères, et refusé s'il figure dans une fuite de
                                mots de passe connue. Notez-le : il est le seul moyen de
                                restaurer la sauvegarde, personne ne peut le retrouver.
                              </p>
                              <div className="relative">
                                <Lock className="absolute left-3 top-3 w-4 h-4 text-gray-400" />
                                <Input
                                  type="password"
                                  className="pl-9"
                                  placeholder="Votre mot de passe"
                                  value={backupPassword}
                                  onChange={(e) => setBackupPassword(e.target.value)}
                                />
                              </div>
                            </div>
                          </div>
                          <DialogFooter>
                            <Button variant="outline" onClick={() => setShowBackupDialog(false)}>Annuler</Button>
                            <Button onClick={handleCreateBackup} disabled={backupLoading} className="bg-blue-600 hover:bg-blue-700">
                              {backupLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
                              Sauvegarder
                            </Button>
                          </DialogFooter>
                        </DialogContent>
                      </Dialog>
                    </div>
                  </div>

                  <div className="border rounded-lg overflow-hidden">
                    {backups.length > 0 ? (
                      <table className="w-full text-sm text-left">
                        <thead className="text-xs text-gray-700 uppercase bg-gray-50 border-b">
                          <tr>
                            <th className="px-6 py-3">Fichier</th>
                            <th className="px-6 py-3">Date</th>
                            <th className="px-6 py-3">Taille</th>
                            <th className="px-6 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {backups.map((backup) => (
                            <tr key={backup.drive_file_id} className="bg-white border-b hover:bg-gray-50 transition-colors">
                              <td className="px-6 py-4 font-medium text-gray-900 flex items-center gap-2">
                                <Lock className="w-4 h-4 text-blue-500" />
                                {backup.name || "Sauvegarde chiffrée"}
                              </td>
                              <td className="px-6 py-4 text-gray-600">
                                {formatBackupDate(backup.created_at)}
                              </td>
                              <td className="px-6 py-4 text-gray-600">
                                {formatBackupSize(backup.size)}
                              </td>
                              <td className="px-6 py-4 text-right">
                                <Button
                                  variant="ghost"
                                  className="text-blue-600 hover:text-blue-800 hover:bg-blue-50 h-8 px-3"
                                  onClick={() => {
                                    setSelectedBackupId(backup.drive_file_id)
                                    setShowRestoreDialog(true)
                                  }}
                                >
                                  <Download className="w-4 h-4 mr-2" />
                                  Restaurer
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <div className="text-center py-8 text-gray-500">
                        <AlertCircle className="w-12 h-12 mx-auto mb-2 text-gray-300" />
                        <p>Aucune sauvegarde trouvée sur votre Google Drive</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Restore Dialog */}
          <Dialog open={showRestoreDialog} onOpenChange={setShowRestoreDialog}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Restaurer une sauvegarde</DialogTitle>
                <DialogDescription>
                  Veuillez entrer le mot de passe utilisé lors de la création de cette sauvegarde pour la déchiffrer.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label>Mot de passe de chiffrement</Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3 w-4 h-4 text-gray-400" />
                    <Input
                      type="password"
                      className="pl-9"
                      placeholder="Mot de passe"
                      value={backupPassword}
                      onChange={(e) => setBackupPassword(e.target.value)}
                    />
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setShowRestoreDialog(false)}>Annuler</Button>
                <Button onClick={handleRestoreBackup} disabled={backupLoading} className="bg-red-600 hover:bg-red-700 text-white">
                  {backupLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Download className="w-4 h-4 mr-2" />}
                  Lancer la Restauration
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </TabsContent>

        {/* Activity Log Tab (admin only) */}
        {isAdmin && (
          <TabsContent value="activity" className="space-y-6">
            <ActivityLogPanel />
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
