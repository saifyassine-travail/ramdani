# MediAssist — Cabinet interactif 2.5D (Ligne Claire)

Une vitrine illustrée et interactive pour la plateforme de gestion de cabinet médical
**MediAssist**. Le site présente **un cabinet dessiné en style Ligne Claire**, parcouru par
une caméra 2D virtuelle : l'accueil à gauche, le couloir vitré au centre, l'espace médecin à
droite. L'ordinateur du médecin est l'interaction signature : il ouvre la véritable
présentation produit MediAssist.

> Projet front-end **isolé**. Il n'utilise ni ne modifie l'application MediAssist
> (Backend Laravel / Frontend Next.js) : ni base de données, ni authentification, ni route API.

---

## ✨ Ce que fait l'expérience

- **Un monde horizontal continu** de 2400 × 1200 unités, dessiné **entièrement en SVG**
  (aucune image matricielle de décor).
- **Un rig caméra 2D** : panoramique + zoom pilotés par GSAP vers des cibles nommées
  (`overview`, `accueil`, `medecin`, `monitor`).
- **Parallaxe réelle** : chaque plan est un groupe SVG indépendant avec sa propre
  transformation (voir `ASSETS.md` pour ce qui est — et n'est pas — animé).
- **Écrans vivants en DOM** : le moniteur du médecin et celui de l'accueil affichent une
  interface MediAssist réelle, pas un morceau d'illustration flou.
- **8 points d'intérêt** (rendez-vous, enregistrement, planning, consultation, dossiers,
  ordonnances, OCR CIN, IA) qui ouvrent un panneau contextuel animé.
- **Entrée dans l'ordinateur** : zoom précis sur l'écran puis fondu enchaîné vers la
  présentation produit, avec retour fiable et répétable.
- **Accessibilité** : boutons sémantiques, `aria-label`, focus visibles, `Échap` pour fermer,
  flèches ← / → pour changer de zone, `prefers-reduced-motion`.

---

## 🚀 Démarrage

Pré-requis : **Node.js 18+**.

```bash
cd mediassist-showcase
npm install

npm run dev                 # développement
npm run build && npm run start   # production
npm run lint
```

> **Windows / PowerShell** — si `npm` est bloqué (`npm.ps1 … l'exécution de scripts est
> désactivée`), utilisez `npm.cmd run build`, ou autorisez les scripts une fois :
> `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`.
>
> Le port 3000 est occupé par la stack Docker MediAssist :
> `npm.cmd run start -- -p 3001`.

---

## 🧱 Stack

| Rôle | Technologie |
| --- | --- |
| Framework | Next.js 15 (App Router) · React 19 · TypeScript |
| Décor | **SVG** écrit à la main (aucun WebGL, aucun Three.js) |
| Caméra & transitions | GSAP |
| Animations d'interface | Framer Motion |
| État | Zustand |
| Styles | Tailwind CSS · icônes lucide-react |
| Typographie | Manrope (titres) · Inter (texte) |

Three.js, React Three Fiber et le postprocessing ont été **retirés** (61 paquets) : plus
aucun code ne s'en servait.

---

## 🗂️ Architecture

```
mediassist-showcase/
├── app/                          # layout, page, error boundary, styles
│
├── components/clinic/            # L'EXPÉRIENCE 2.5D
│   ├── ClinicExperience.tsx      # orchestrateur : phases, caméra, transitions
│   ├── ClinicStage.tsx           # rig caméra + composition des plans + parallaxe
│   ├── ClinicNav.tsx             # navbar, flèches de zone, fil d'Ariane, indicateur
│   ├── Hotspot2D.tsx             # point d'intérêt ancré en unités scène
│   ├── FeaturePanel.tsx          # panneau contextuel (agenda, OCR, IA, …)
│   ├── palette.ts                # couleurs + styles d'encre Ligne Claire
│   ├── scene/                    # LES PLANS ILLUSTRÉS (SVG)
│   │   ├── Backdrop.tsx          # murs, sol, plafond, fenêtres (+ bleed)
│   │   ├── Midground.tsx         # couloir vitré, cloison bois, décor mural
│   │   ├── Reception.tsx         # banque d'accueil + infirmière
│   │   ├── DoctorOffice.tsx      # bureau, médecin, sièges, rangements
│   │   ├── Foreground.tsx        # feuillages de premier plan + lumière
│   │   └── props.tsx             # moniteur, clavier, plantes, stéthoscope…
│   └── screens/                  # ÉCRANS EN DOM
│       ├── DoctorScreen.tsx      # tableau de bord MediAssist
│       └── ReceptionScreen.tsx   # liste des rendez-vous
│
├── components/showcase/          # LA PRÉSENTATION PRODUIT (inchangée)
├── lib/
│   ├── stage.ts                  # unités scène, cibles caméra, maths, parallaxe
│   ├── store.ts                  # phases, zone, hotspot (Zustand)
│   └── features.ts               # contenu FR des modules
└── public/captures/              # captures réelles (jeu de démonstration)
```

### Le rig caméra

`lib/stage.ts` résout un état caméra `{x, y, zoom}` en transformations CSS :

- **grand écran** → `contain` : tout le cabinet est lisible d'un coup d'œil ;
- **portrait / mobile** → `cover` avec un **cadrage dédié** centré sur le bureau du médecin
  (un panorama réduit à la largeur d'un téléphone serait illisible) ;
- `ResizeObserver` recalcule à chaque changement de taille et d'orientation ;
- les points d'intérêt et les écrans vivent dans les **mêmes unités scène**, donc ils ne
  peuvent pas se décaler de l'illustration, quel que soit le zoom.

---

## ✅ Vérifications effectuées

Testé dans Chrome headless (puppeteer-core), captures comparées à chaque itération :

| Test | Résultat |
| --- | --- |
| Rendu 1920×1080 / 1440×900 / 1366×768 / 390×844 | ✅ |
| overview → accueil → espace médecin | ✅ |
| Sélection directe d'une zone (fil d'Ariane) | ✅ |
| Point d'intérêt → panneau contextuel → `Échap` | ✅ |
| Clic sur l'ordinateur → présentation produit | ✅ |
| Retour au cabinet | ✅ |
| **Cycle complet répété deux fois**, puis navigation de zone | ✅ |
| Erreurs console / page | **aucune** |
| `npm run build` · `npm run lint` | ✅ |

### Limites assumées

- **Pas de parallaxe par personnage.** L'infirmière et le médecin sont dessinés sur le plan
  du mobilier et ne sont pas animés membre par membre. Les plans décor, mobilier, lumière et
  premier plan bougent bien indépendamment (voir `ASSETS.md`).
- Les images de référence fournies ne sont **pas** utilisées comme assets : elles sont
  flattened et contiennent l'interface en dur. Le décor est redessiné en SVG. Le détail et la
  densité d'un rendu illustré à la main restent donc inférieurs à la référence.
- Deux fichiers de référence annoncés (`02_…`, `03_…`) étaient absents du dossier.
- Les captures produit proviennent d'un **jeu de démonstration** : aucune donnée réelle.
