"""Tests du parseur Tesseract sur des sorties d'OCR dégradées.

Les textes ci-dessous sont FICTIFS. Ils reproduisent fidèlement les
défauts observés sur deux cartes réelles — année de naissance seule,
libellés massacrés, translittérations de l'arabe prises pour des noms,
chiffres parasites collés aux mots — mais avec une identité inventée :
le texte brut d'une vraie carte n'a pas sa place dans un dépôt de code.

Aucun de ces tests n'appelle Tesseract : ils portent sur ``_parse_fields``,
c'est-à-dire sur l'interprétation du texte, qui était la cause de tous les
champs faux constatés.
"""
from django.test import SimpleTestCase

from extraction.services.tesseract_ocr import _parse_fields

# Carte récente, bien lisible, mais qui n'imprime que l'ANNÉE de naissance.
# Le libellé « Né le » est rendu « Me », et la seule date complète du texte
# est celle de l'expiration, tout en bas.
CARTE_ANNEE_SEULE = """ébiaimenumanoc fe  Ae,20) 2e.)
CARTE NATIONALE D'IDENTITÉ ù ÿ û nil Ajile sit ASllastt
(5°
mé - __ BENNANI
3 M EL FASSI
: É Me 1961 &a A4 da ja
3 É 41AIT MELLOUL AGADIR
Ë É y, mn 8
F és :
‘ _. gps —halll 3e S
N°  B512347 à, Valable jusqu'au 16.02.2032 is ,,} dal
"""

# Carte usée : « Valable jusqu'au » devient « varabie :uaqu'au », donc
# aucun mot-clé ne permet de reconnaître la ligne d'expiration.
CARTE_USEE = """:YAUME DU MAROC dy) eo { Les J
+ T RATONALE D IDENTITE Aypeail &gilegl ,
+ © .
BENNANI * AT _
7, «2 Tr
nus ACC
= EL FASSI 4 |
Ne'e 1961 , = pe Lys ,
à AIT MELLOUL AGADIR cr
varabie :uaqu'au 17.07.2022 ac °Jt à
09} co pla ail . B512347 ë à
se . “ D
"""

# Carte imprimant une date de naissance complète : le cas nominal ne doit
# pas avoir été cassé par la bascule sur l'ordre chronologique.
CARTE_DATE_COMPLETE = """ROYAUME DU MAROC
CARTE NATIONALE D'IDENTITÉ
BENNANI
EL FASSI
Né le 05.12.1983
à AIT MELLOUL AGADIR
N° B512347  Valable jusqu'au 16.02.2032
"""


class ParseFieldsTests(SimpleTestCase):
    def test_annee_seule_nest_pas_confondue_avec_la_date_dexpiration(self):
        """Le défaut d'origine : l'expiration devenait la date de naissance.

        Faute d'ancre, le parseur retombait sur « la première ligne portant
        une date », qui est la ligne d'expiration — d'où une naissance en
        2032 et, de proche en proche, des noms pris dans le bruit juste
        au-dessus de cette ligne.
        """
        data = _parse_fields(CARTE_ANNEE_SEULE)

        self.assertEqual(data["birth_year"], "1961")
        self.assertEqual(data["expiry_date"], "2032-02-16")
        # Surtout pas une date fabriquée au 1er janvier.
        self.assertEqual(data["date_of_birth"], "")

    def test_annee_seule_extrait_noms_lieu_et_numero(self):
        data = _parse_fields(CARTE_ANNEE_SEULE)

        self.assertEqual(data["cin_number"], "B512347")
        self.assertEqual(data["place_of_birth"], "Ait Melloul Agadir")
        self.assertEqual(
            {data["first_name"], data["last_name"]}, {"El Fassi", "Bennani"}
        )

    def test_carte_usee_sans_libelle_dexpiration_lisible(self):
        """Ni « Né le » ni « Valable jusqu'au » ne sont reconnaissables.

        Seul l'ordre chronologique permet de trancher : une carte ne peut
        pas expirer avant la naissance de son titulaire.
        """
        data = _parse_fields(CARTE_USEE)

        self.assertEqual(data["birth_year"], "1961")
        self.assertEqual(data["expiry_date"], "2022-07-17")
        self.assertEqual(data["cin_number"], "B512347")

    def test_carte_usee_ignore_les_residus_den_tete(self):
        """« :YAUME DU MAROC » laisse « YAUME DU » en capitales.

        Sans la fenêtre de recherche limitée aux lignes précédant la
        naissance, ce résidu passerait pour un nom.
        """
        data = _parse_fields(CARTE_USEE)

        self.assertNotIn("Yaume", data["full_name"])
        self.assertNotIn("Ratonale", data["full_name"])
        # Les miettes trop courtes ne doivent pas non plus passer.
        self.assertNotIn("Acc", data["full_name"])

    def test_le_lieu_ne_garde_pas_les_residus_minuscules(self):
        data = _parse_fields(CARTE_USEE)

        self.assertEqual(data["place_of_birth"], "Ait Melloul Agadir")

    def test_date_complete_toujours_correctement_lue(self):
        data = _parse_fields(CARTE_DATE_COMPLETE)

        self.assertEqual(data["date_of_birth"], "1983-12-05")
        self.assertEqual(data["birth_year"], "")
        self.assertEqual(data["expiry_date"], "2032-02-16")
        self.assertEqual(data["cin_number"], "B512347")
