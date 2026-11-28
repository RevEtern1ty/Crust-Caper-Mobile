package com.crustcaper.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@ActiveProfiles("local")
@Transactional
class LocalCatalogRecipeIntegrationTest {
    @Autowired JdbcClient jdbc;
    @Autowired LocalCatalog seed;

    @Test
    void upgradeOnlyTheOriginalUnapprovedLocalFixturesAndInvalidateTheCatalogOnce() {
        assertThat(skusWithIngredients()).hasSize(8).doesNotContain("soft-drink");
        jdbc.sql("UPDATE stores SET version = 'local-1' WHERE id = 'kigali'").update();
        jdbc.sql("""
            UPDATE menu_products SET product = jsonb_set(product, '{ingredients}', '[]')
            WHERE store_id = 'kigali' AND sku IN ('double-smash', 'fries', 'lunch-smash')
            """).update();
        jdbc.sql("""
            UPDATE menu_products SET recipe_version = 'signed-1', allergen_version = 'signed-1'
            WHERE store_id = 'kigali' AND sku = 'fries'
            """).update();
        jdbc.sql("""
            UPDATE menu_products SET product = jsonb_set(product, '{name,en}', '"Custom lunch"')
            WHERE store_id = 'kigali' AND sku = 'lunch-smash'
            """).update();
        seed.run();
        assertThat(skusWithIngredients()).contains("double-smash").doesNotContain("fries", "lunch-smash", "soft-drink");
        assertThat(jdbc.sql("SELECT version FROM stores WHERE id = 'kigali'").query(String.class).single()).isEqualTo("local-2");
        OffsetDateTime updated = updatedAt();
        seed.run();
        assertThat(updatedAt()).isEqualTo(updated);
    }

    @Test
    void retainUnspecifiedRecipesInImportedCatalogs() {
        jdbc.sql("UPDATE stores SET version = 'import-7' WHERE id = 'kigali'").update();
        jdbc.sql("""
            UPDATE menu_products SET product = jsonb_set(product, '{ingredients}', '[]')
            WHERE store_id = 'kigali' AND sku = 'double-smash'
            """).update();
        OffsetDateTime updated = updatedAt();
        seed.run();
        assertThat(skusWithIngredients()).doesNotContain("double-smash");
        assertThat(updatedAt()).isEqualTo(updated);
    }

    @Test
    void preserveAnOutstandingRecipeApprovalAndItsStoreRevision() {
        jdbc.sql("UPDATE stores SET version = 'local-1' WHERE id = 'kigali'").update();
        jdbc.sql("""
            UPDATE menu_products SET product = jsonb_set(product, '{ingredients}', '[]')
            WHERE store_id = 'kigali' AND sku = 'double-smash'
            """).update();
        jdbc.sql("""
            INSERT INTO catalog_recipe_approvals (store_id, expected_version, expected_updated_at, catalog_version, sku, facts, operator_id)
            SELECT 'kigali', 'local-1', s.updated_at, 'incoming', 'fries',
                   '{"ingredients": [], "allergens": [], "recipeVersion": "r1", "allergenVersion": "a1"}',
                   o.id FROM stores s CROSS JOIN operator_accounts o WHERE s.id = 'kigali' LIMIT 1
            """).update();
        OffsetDateTime updated = updatedAt();
        seed.run();
        assertThat(skusWithIngredients()).doesNotContain("double-smash");
        assertThat(updatedAt()).isEqualTo(updated);
    }

    private List<String> skusWithIngredients() {
        return jdbc.sql("""
            SELECT sku FROM menu_products WHERE store_id = 'kigali' AND jsonb_array_length(product->'ingredients') > 0
            """).query(String.class).list();
    }

    private OffsetDateTime updatedAt() {
        return jdbc.sql("SELECT updated_at FROM stores WHERE id = 'kigali'").query(OffsetDateTime.class).single();
    }
}
