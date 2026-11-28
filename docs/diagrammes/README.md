# Diagrammes de MediAssist

Ces diagrammes sont fondés sur les routes, modèles et contrôleurs du dépôt. Les fichiers Markdown contiennent des diagrammes Mermaid, affichables dans un lecteur compatible (par exemple l'aperçu Markdown avec prise en charge Mermaid). Le diagramme UML de cas d'utilisation est fourni en PlantUML ; une vue fonctionnelle Mermaid est aussi disponible.

| Livrable | Fichier |
| --- | --- |
| Gantt proposé sur 8 semaines | [01-gantt.md](01-gantt.md) |
| Gantt : images | [PNG](01-gantt.png) · [SVG](01-gantt.svg) |
| Cas d'utilisation : vue fonctionnelle | [02-cas-utilisation.md](02-cas-utilisation.md) |
| Cas d'utilisation : UML | [02-cas-utilisation.puml](02-cas-utilisation.puml) |
| Cas d'utilisation : graphique vectoriel | [02-cas-utilisation.svg](02-cas-utilisation.svg) |
| Cas d'utilisation : image PNG | [02-cas-utilisation.png](02-cas-utilisation.png) |
| Classes générales de l'application | [03-classes-generales.md](03-classes-generales.md) |
| Classes de la partie médicaments | [05-classes-medicaments.md](05-classes-medicaments.md) |
| Images des classes générales | [PNG](03-classes-generales.png) · [SVG](03-classes-generales.svg) |
| Images de la partie médicaments | [PNG](05-classes-medicaments.png) · [SVG](05-classes-medicaments.svg) |
| Classes générales modifiables | [draw.io](03-classes-generales.drawio) · [PlantUML](03-classes-generales.puml) |
| Médicaments modifiables | [draw.io](05-classes-medicaments.drawio) · [PlantUML](05-classes-medicaments.puml) |
| Huit diagrammes de séquence avec images SVG et PNG | [04-sequences.md](04-sequences.md) · Sources Mermaid et détails |
| **Analyse détaillée des classes (texte du rapport, inventaires, matrice des relations)** | [06-analyse-classes.md](06-analyse-classes.md) |
| **Classes générales avec attributs et méthodes** | [06-classes-generales-detaille.puml](06-classes-generales-detaille.puml) |
| **Classes du module Médicaments avec attributs et méthodes** | [07-classes-medicaments-detaille.puml](07-classes-medicaments-detaille.puml) |

## Périmètre et hypothèses

- Application web Next.js, API Laravel, PostgreSQL, application mobile et services Python.
- Les acteurs représentent le médecin (également administrateur), le personnel infirmier et la réception. L'énumération `User.role` ne comporte que les valeurs `admin` et `nurse` (migration `0001_01_01_000000_create_users_table.php`) ; le diagramme suit ici l'organisation métier précisée par le demandeur.
- Le diagramme de cas d'utilisation représente une généralisation des acteurs : le médecin administrateur hérite de l'infirmier, qui hérite du réceptionniste. Les associations directes indiquent les fonctions propres à chaque niveau ; les fonctions du parent sont héritées.
- Les cas d'utilisation décrivent une répartition fonctionnelle indicative : les permissions sont configurables et toutes les routes métier ne sont pas protégées côté serveur. Les associations acteur/fonction ne constituent donc pas une matrice d'autorisation vérifiée.
- Le patient reçoit les rappels ; aucun portail patient n'est supposé.
- Le Gantt est une proposition sur 8 semaines, sans dates historiques inventées. Les semaines S1 à S8 sont relatives au début du projet à confirmer.
- Le diagramme de classes se concentre sur le cœur métier. Les pivots sont des classes d'association conceptuelles, pas des modèles PHP supplémentaires. Les champs représentés sont une sélection.
- `Appointment.caseDescription()` exprime une relation 0..1, mais cette cardinalité doit être distinguée d'une contrainte UNIQUE effective dans la base.
- La relation inverse `Analysis.appointments()` utilise `appointment_analysis`, alors que la migration, le contrôleur et `Appointment.analyses()` utilisent `appointment_analyse`. Le diagramme retient ce dernier nom et ne prétend pas que l'incohérence est corrigée.
- Les séquences décrivent les chemins identifiés, pas une garantie que toutes les variantes d'API appliquent les mêmes règles.

## Sources locales

- [Architecture et démarrage](../../README.md).
- [Routes de l'API](../../Backend/MediAssist/routes/api.php).
- [Modèles métier](../../Backend/MediAssist/app/Models).
- [Migrations](../../Backend/MediAssist/database/migrations).
- [Contrôleurs Laravel](../../Backend/MediAssist/app/Http/Controllers).
- [Extraction CIN](../../Backend/extraction-service/extraction/views.py).
- [Résumé patient](../../Backend/patient-summary-service/summary/views.py).
- [Service de rappels](../../Backend/whatsapp-reminder-service/README.md).
- [Rapport existant, utilisé en complément du code](../rapport/rapport_pfa_mediassist.tex).

Aucun fichier applicatif ni rapport existant n'a été modifié.
