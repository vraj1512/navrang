package com.navrang.rfidscanner.data

import com.navrang.rfidscanner.network.ApiClient
import com.navrang.rfidscanner.network.StockCreateRequest
import com.squareup.moshi.Moshi
import com.squareup.moshi.Types
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class StockRepositoryTest {
    private lateinit var server: MockWebServer

    @Before fun setup() {
        server = MockWebServer()
        server.start()
    }

    @After fun teardown() = server.shutdown()

    @Test fun loadsSelectableSuppliersWithSavedWastage() = runTest {
        server.enqueue(json("""{"items":[{"id":"supplier-1","name":"Rajkot Gold Works","default_wastage":{"92":4.5}}],"total":1,"page":1,"page_size":100,"total_pages":1}"""))
        val repository = repository()

        val suppliers = repository.loadSuppliers()

        assertEquals("Rajkot Gold Works", suppliers.single().name)
        assertEquals(4.5, suppliers.single().defaultWastage.orEmpty()["92"] ?: 0.0, 0.0)
        assertEquals("/api/suppliers?page=1&page_size=100", server.takeRequest().path)
    }

    @Test fun normalizesNullableSupplierWastageToEmpty() = runTest {
        server.enqueue(json("""{"items":[{"id":"supplier-1","name":"Legacy Supplier","default_wastage":null}],"total":1,"page":1,"page_size":100,"total_pages":1}"""))
        val repository = repository()

        val supplier = repository.loadSuppliers().single()

        assertEquals(emptyMap<String, Double>(), supplier.defaultWastage)
    }

    @Test fun loadsEverySupplierPageAndRemovesDuplicateIds() = runTest {
        server.enqueue(json("""{"items":[{"id":"supplier-1","name":"Alpha","default_wastage":{}}],"total":3,"page":1,"page_size":100,"total_pages":2}"""))
        server.enqueue(json("""{"items":[{"id":"supplier-1","name":"Alpha duplicate","default_wastage":{}},{"id":"supplier-2","name":"Beta","default_wastage":{}}],"total":3,"page":2,"page_size":100,"total_pages":2}"""))
        val repository = repository()

        val suppliers = repository.loadSuppliers()

        assertEquals(listOf("supplier-1", "supplier-2"), suppliers.map { it.id })
        assertEquals("/api/suppliers?page=1&page_size=100", server.takeRequest().path)
        assertEquals("/api/suppliers?page=2&page_size=100", server.takeRequest().path)
    }

    @Test fun loadsEveryTaggedStockPageForFindMyTag() = runTest {
        server.enqueue(json("""{"items":[${stockJson(14001)}],"total":2,"page":1,"page_size":100,"total_pages":2}"""))
        server.enqueue(json("""{"items":[${stockJson(14002)}],"total":2,"page":2,"page_size":100,"total_pages":2}"""))
        val repository = repository()

        val items = repository.loadAllTagged()

        assertEquals(listOf(14001L, 14002L), items.map { it.tagNumber })
        assertEquals(
            "/api/stock?page=1&page_size=100&status=in_stock&tag_workflow=complete",
            server.takeRequest().path,
        )
        assertEquals(
            "/api/stock?page=2&page_size=100&status=in_stock&tag_workflow=complete",
            server.takeRequest().path,
        )
    }

    @Test fun loadsEveryTaggedStockPageForBroadFindMyTagSearch() = runTest {
        server.enqueue(json("""{"items":[${stockJson(14001)}],"total":2,"page":1,"page_size":100,"total_pages":2}"""))
        server.enqueue(json("""{"items":[${stockJson(14002)}],"total":2,"page":2,"page_size":100,"total_pages":2}"""))
        val repository = repository()

        val items = repository.loadAllTagged(search = "ring")

        assertEquals(listOf(14001L, 14002L), items.map { it.tagNumber })
        assertEquals(
            "/api/stock?page=1&page_size=100&status=in_stock&tag_workflow=complete&search=ring",
            server.takeRequest().path,
        )
        assertEquals(
            "/api/stock?page=2&page_size=100&status=in_stock&tag_workflow=complete&search=ring",
            server.takeRequest().path,
        )
    }

    @Test fun uploadsCompressedPhotoThroughExistingMultipartEndpoint() = runTest {
        server.enqueue(json("""{"filename":"ring.jpg","url":"/api/images/ring.jpg"}"""))
        val repository = repository()

        val url = repository.uploadPhoto("compressed-jpeg".encodeToByteArray(), "jewellery.jpg")

        assertEquals("/api/images/ring.jpg", url)
        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/api/upload", request.path)
        assertTrue(request.getHeader("Content-Type").orEmpty().startsWith("multipart/form-data;"))
        val body = request.body.readUtf8()
        assertTrue(body.contains("name=\"file\""))
        assertTrue(body.contains("filename=\"jewellery.jpg\""))
        assertTrue(body.contains("compressed-jpeg"))
    }

    @Test fun serializesSupplierTermsAndPhotoEvidenceWhenCreatingStock() = runTest {
        server.enqueue(json("""{"id":"stock-1","tag_number":101,"item_name":"Ring","category":"Ring","purity":"22K","touch":"916","gross_weight_grams":10.0,"net_weight_grams":10.0,"making_code":"MK","status":"in_stock","location":"showroom"}"""))
        val api = ApiClient(server.url("api/").toString()).api

        api.createStock(
            "operation-1",
            stockRequest(
                supplierId = "supplier-1",
                supplierPurity = 92.0,
                wastagePercent = 4.5,
                imageUrls = listOf("/api/images/ring.jpg"),
                thumbnailUrl = "/api/images/ring.jpg",
                supplierTagImageUrl = "/api/images/tag.jpg",
            ),
        )

        val request = server.takeRequest()
        assertEquals("POST", request.method)
        assertEquals("/api/stock", request.path)
        assertEquals("operation-1", request.getHeader("Idempotency-Key"))
        val mapType = Types.newParameterizedType(Map::class.java, String::class.java, Any::class.java)
        val body = Moshi.Builder().build().adapter<Map<String, Any?>>(mapType)
            .fromJson(request.body.readUtf8())!!
        assertEquals("supplier-1", body["supplier_id"])
        assertEquals(92.0, body["supplier_purity"])
        assertEquals(4.5, body["wastage_percent"])
        assertEquals(listOf("/api/images/ring.jpg"), body["image_urls"])
        assertEquals("/api/images/ring.jpg", body["thumbnail_url"])
        assertEquals("/api/images/tag.jpg", body["supplier_tag_image_url"])
    }

    private fun repository() = StockRepository(ApiClient(server.url("api/").toString()).api)

    private fun stockRequest(
        supplierId: String?,
        supplierPurity: Double?,
        wastagePercent: Double,
        imageUrls: List<String>,
        thumbnailUrl: String?,
        supplierTagImageUrl: String?,
    ) = StockCreateRequest(
        itemName = "Ring",
        category = "Ring",
        subcategory = null,
        purity = "22K",
        touch = "916",
        grossWeightGrams = 10.0,
        lessWeightGrams = 0.0,
        packagingWeightGrams = 0.0,
        meltingGhatGrams = 0.0,
        netWeightGrams = 10.0,
        makingCode = "MK",
        makingCharges = 0.0,
        diamondCharges = 0.0,
        rhodiumCharges = 0.0,
        hallmarkCharges = 0.0,
        otherCharges = 0.0,
        otherChargesDesc = null,
        huid = null,
        hasBisHallmark = false,
        size = null,
        status = "in_stock",
        location = "showroom",
        shelf = null,
        supplierId = supplierId,
        supplierPurity = supplierPurity,
        supplierBatch = null,
        poNumber = null,
        notes = null,
        imageUrls = imageUrls,
        thumbnailUrl = thumbnailUrl,
        supplierTagImageUrl = supplierTagImageUrl,
        wastagePercent = wastagePercent,
    )

    private fun json(body: String) = MockResponse()
        .setHeader("Content-Type", "application/json")
        .setBody(body)

    private fun stockJson(tagNumber: Long) = """{
        "id":"$tagNumber",
        "tag_number":$tagNumber,
        "item_name":"Ring $tagNumber",
        "category":"Ring",
        "purity":"22K",
        "touch":"916",
        "gross_weight_grams":10.0,
        "net_weight_grams":10.0,
        "making_code":"MK",
        "status":"in_stock",
        "location":"showroom",
        "rfid_epc":"4E4A000$tagNumber",
        "rfid_tid":"E2801160600002051C248198"
    }""".trimIndent()
}
