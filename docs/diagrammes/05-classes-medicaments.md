# Diagramme de classes des médicaments

![Relations de la partie médicaments](05-classes-medicaments.png)

[Image PNG](05-classes-medicaments.png) · [Image SVG](05-classes-medicaments.svg) · [Modifier dans draw.io](05-classes-medicaments.drawio) · [Code PlantUML](05-classes-medicaments.puml)

Le parcours va de `Patient` à `Rendez-vous`, puis à la ligne d'ordonnance et au médicament du catalogue local. Le médicament local peut pointer vers un médicament du référentiel national par `ref_id`. Les données de laboratoire, classe thérapeutique, composition, substance et remboursement appartiennent au schéma SQL `med_ref` ; elles ne sont pas des modèles Eloquent.

Les liens en pointillés représentent des rapprochements logiques : `ref_id` est facultatif et le remboursement est recherché sur `(régime, EAN13)` dans les requêtes SQL. Ils ne sont pas présentés comme des clés étrangères physiques. `StockItem` est séparé car `stock_items` ne contient aucun `medicament_id`. Les équivalents sont calculés depuis des vues du référentiel : aucune classe persistante `Equivalent` n'a été trouvée.

Le code se trouve dans [05-classes-medicaments.puml](05-classes-medicaments.puml), avec `@startuml` et `@enduml`. Le fichier [.drawio](05-classes-medicaments.drawio) permet de déplacer les boîtes et les liens dans diagrams.net ou VS Code.
