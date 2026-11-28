# Diagramme de classes général

![Relations principales de MediAssist](03-classes-generales.png)

[Image PNG](03-classes-generales.png) · [Image SVG](03-classes-generales.svg) · [Modifier dans draw.io](03-classes-generales.drawio) · [Code PlantUML](03-classes-generales.puml)

Le schéma montre les relations principales sans colonnes d'attributs. Les étiquettes des liens indiquent les multiplicités dans l'ordre des deux boîtes reliées : `1` signifie un élément, `0..1` un élément facultatif et `0..*` plusieurs éléments possibles. Le code PlantUML place aussi chaque multiplicité à l'extrémité correspondante. `Appointment` couvre le rendez-vous et la consultation ; aucune classe `Consultation` séparée n'existe dans le code.

Les tables `appointment_medicament` et `appointment_analyse` apparaissent comme « Ligne de prescription » et « Demande d’analyse ». Elles contiennent respectivement `ordonnance_no` et `analyse_no`, ce qui permet plusieurs ordonnances ou demandes pour un même rendez-vous. `StockItem` et `ResearchCase` sont volontairement sans trait : aucune relation avec les dossiers patients n'est définie dans le schéma examiné.

Précision : `Appointment.caseDescription()` utilise `hasOne`, mais la migration ne garantit pas l'unicité de `case_descriptions.ID_RV`. Le dessin indique donc `0..*` au niveau des données et signale le `hasOne` dans l'étiquette. De même, `Analysis.appointments()` référence un autre nom de pivot que `Appointment.analyses()` ; le dessin suit la migration `appointment_analyse`.

Le code se trouve dans [03-classes-generales.puml](03-classes-generales.puml) et commence par `@startuml`, comme dans votre exemple. Le fichier [.drawio](03-classes-generales.drawio) s'ouvre dans diagrams.net ou l'extension draw.io de VS Code.
