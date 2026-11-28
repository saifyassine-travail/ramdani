import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  Users,
  CalendarClock,
  Stethoscope,
  ScanLine,
  Sparkles,
  MessageCircle,
  FlaskConical,
  ShieldCheck,
} from "lucide-react";

export type Feature = {
  id: string;
  /** Short French label used in nav + chips */
  label: string;
  /** Section title */
  title: string;
  /** One-line French tagline */
  tagline: string;
  /** Full French description */
  description: string;
  icon: LucideIcon;
  /** Accent color token for the section */
  accent: string;
  /** Real captured screenshots (from the MediAssist app, fictional demo data) */
  shots: { src: string; caption: string }[];
  /** Small highlight bullets in French */
  highlights: string[];
};

const base = "/captures";

export const FEATURES: Feature[] = [
  {
    id: "dashboard",
    label: "Tableau de bord",
    title: "Un poste de pilotage clair, en temps réel",
    tagline: "Toute la journée du cabinet, d'un seul coup d'œil.",
    description:
      "Le tableau de bord organise la journée en colonnes vivantes — programmés, salle d'attente, en préparation, en consultation et terminés. Les cartes se déplacent par glisser-déposer pour suivre l'avancement de chaque patient, avec les constantes essentielles affichées au bon moment.",
    icon: LayoutDashboard,
    accent: "#2b74bd",
    shots: [
      { src: `${base}/accueil.webp`, caption: "Journée en cours — flux des rendez-vous" },
      { src: `${base}/pilotage.webp`, caption: "Pilotage de l'activité" },
      { src: `${base}/statistiques.webp`, caption: "Statistiques et indicateurs" },
    ],
    highlights: [
      "Flux Kanban des rendez-vous du jour",
      "Constantes patient synthétisées",
      "Indicateurs d'activité et statistiques",
    ],
  },
  {
    id: "patients",
    label: "Patients & dossiers",
    title: "Le dossier patient, structuré et complet",
    tagline: "Antécédents, documents et historique réunis.",
    description:
      "Chaque patient dispose d'un dossier médical structuré : informations administratives, antécédents, constantes, consultations passées, documents et prescriptions. La recherche par cas clinique permet de retrouver rapidement des situations comparables.",
    icon: Users,
    accent: "#1f5a9c",
    shots: [
      { src: `${base}/dossier.webp`, caption: "Dossier patient complet" },
      { src: `${base}/dossier-infos.webp`, caption: "Informations et antécédents" },
      { src: `${base}/patients.webp`, caption: "Répertoire des patients" },
      { src: `${base}/recherche-cas.webp`, caption: "Recherche par cas clinique" },
    ],
    highlights: [
      "Dossier médical structuré",
      "Historique des consultations",
      "Recherche par cas clinique",
    ],
  },
  {
    id: "appointments",
    label: "Rendez-vous",
    title: "Une planification souple et fiable",
    tagline: "Créer, déplacer et reporter en quelques gestes.",
    description:
      "La prise de rendez-vous gère les créneaux, les types de consultation et les reports. Les rendez-vous se reprogramment facilement, et l'agenda reflète instantanément les changements de statut sur le tableau de bord.",
    icon: CalendarClock,
    accent: "#2b74bd",
    shots: [
      { src: `${base}/nouveau-rv.webp`, caption: "Nouveau rendez-vous" },
      { src: `${base}/reporter-rv.webp`, caption: "Reporter un rendez-vous" },
      { src: `${base}/nouveau-patient.webp`, caption: "Création d'un patient" },
    ],
    highlights: [
      "Agenda par jour et par créneau",
      "Report et replanification rapides",
      "Statuts synchronisés avec le tableau de bord",
    ],
  },
  {
    id: "consultations",
    label: "Consultations",
    title: "Consultations et documents médicaux",
    tagline: "De l'examen à l'ordonnance, sans rupture.",
    description:
      "La consultation réunit constantes, motif, examen et conduite à tenir. À partir de là, le praticien génère ordonnances, certificats et lettres, prêts à imprimer, et rattache les analyses demandées au dossier du patient.",
    icon: Stethoscope,
    accent: "#1b487d",
    shots: [
      { src: `${base}/consultation.webp`, caption: "Saisie d'une consultation" },
      { src: `${base}/constantes.webp`, caption: "Constantes et mesures" },
      { src: `${base}/certificat.webp`, caption: "Certificat médical" },
      { src: `${base}/impression-ordonnance.webp`, caption: "Ordonnance à imprimer" },
      { src: `${base}/lettres.webp`, caption: "Lettres et courriers" },
    ],
    highlights: [
      "Consultation guidée et constantes",
      "Ordonnances, certificats et lettres",
      "Documents prêts à imprimer",
    ],
  },
  {
    id: "cin-ocr",
    label: "OCR CIN",
    title: "Extraction automatique depuis la CIN",
    tagline: "La carte d'identité devient une fiche patient.",
    description:
      "À la création d'un patient, l'OCR lit la carte d'identité nationale et pré-remplit automatiquement les champs d'état civil. Le praticien vérifie, corrige si besoin, puis valide — la saisie manuelle est réduite au minimum.",
    icon: ScanLine,
    accent: "#0d9488",
    shots: [
      { src: `${base}/nouveau-patient.webp`, caption: "Pré-remplissage à partir de la CIN" },
    ],
    highlights: [
      "Lecture automatique de la CIN",
      "Champs d'état civil pré-remplis",
      "Vérification et validation humaine",
    ],
  },
  {
    id: "ai-summary",
    label: "Résumé IA",
    title: "Résumés de dossier assistés par IA",
    tagline: "L'essentiel du dossier, synthétisé pour gagner du temps.",
    description:
      "Pour un dossier riche, un résumé assisté par IA met en avant les antécédents, traitements en cours et éléments marquants des consultations précédentes. C'est une aide à la lecture rapide, toujours soumise au contrôle du praticien.",
    icon: Sparkles,
    accent: "#14b8a6",
    shots: [
      { src: `${base}/dossier.webp`, caption: "Dossier avec synthèse" },
      { src: `${base}/consultation-analyses.webp`, caption: "Analyses rattachées à la consultation" },
    ],
    highlights: [
      "Synthèse des points clés du dossier",
      "Aide à la lecture rapide",
      "Toujours validée par le praticien",
    ],
  },
  {
    id: "whatsapp",
    label: "Assistant WhatsApp",
    title: "Un assistant de rendez-vous sur WhatsApp",
    tagline: "Rappels et échanges là où sont les patients.",
    description:
      "L'assistant WhatsApp accompagne les rendez-vous : rappels de la veille, confirmations et échanges avec le cabinet. La messagerie et les notifications internes gardent l'équipe informée des demandes entrantes.",
    icon: MessageCircle,
    accent: "#0d9488",
    shots: [
      { src: `${base}/messagerie.webp`, caption: "Messagerie du cabinet" },
      { src: `${base}/notifications.webp`, caption: "Notifications internes" },
    ],
    highlights: [
      "Rappels de rendez-vous automatisés",
      "Confirmations côté patient",
      "Messagerie et notifications internes",
    ],
  },
  {
    id: "catalog",
    label: "Médicaments & analyses",
    title: "Médicaments, analyses et stock",
    tagline: "Un référentiel fiable au service de la prescription.",
    description:
      "MediAssist s'appuie sur une base de médicaments (dont le remboursement) pour sécuriser la prescription, gère les analyses de laboratoire et suit le stock du cabinet avec des seuils d'alerte.",
    icon: FlaskConical,
    accent: "#2b74bd",
    shots: [
      { src: `${base}/medicaments.webp`, caption: "Base de médicaments" },
      { src: `${base}/med-glucophage.webp`, caption: "Fiche médicament" },
      { src: `${base}/analyses.webp`, caption: "Analyses de laboratoire" },
      { src: `${base}/stock.webp`, caption: "Gestion du stock" },
    ],
    highlights: [
      "Base médicaments et remboursement",
      "Analyses de laboratoire",
      "Suivi du stock et seuils d'alerte",
    ],
  },
  {
    id: "security",
    label: "Sécurité & accès",
    title: "Sécurité et rôles différenciés",
    tagline: "Chaque membre de l'équipe voit ce qui le concerne.",
    description:
      "L'accès est contrôlé par rôles : administrateur, médecin et secrétariat disposent de permissions adaptées. Le journal d'activité trace les actions sensibles et la gestion des utilisateurs reste simple et lisible.",
    icon: ShieldCheck,
    accent: "#1b487d",
    shots: [
      { src: `${base}/utilisateurs.webp`, caption: "Gestion des utilisateurs" },
      { src: `${base}/journal.webp`, caption: "Journal d'activité" },
      { src: `${base}/connexion.webp`, caption: "Connexion sécurisée" },
    ],
    highlights: [
      "Accès par rôles (admin, médecin, secrétariat)",
      "Journal d'activité",
      "Gestion des comptes de l'équipe",
    ],
  },
];

export const FACTURE_SHOT = `${base}/facture.webp`;
export const ESPACE_MEDECIN_SHOT = `${base}/espace-medecin.webp`;
export const ACTUALITES_SHOT = `${base}/actualites.webp`;
