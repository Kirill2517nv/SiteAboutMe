from django.test import SimpleTestCase

from scripts.check_database_docs import check


class DatabaseDocsTests(SimpleTestCase):
    def test_models_and_relationships_match_django(self):
        diff = check()
        if diff:
            self.fail("Обновите справочник: python -m scripts.check_database_docs --write\n" + diff)
