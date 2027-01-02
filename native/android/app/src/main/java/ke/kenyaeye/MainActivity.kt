package ke.kenyaeye

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.view.View
import android.widget.AdapterView
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Spinner
import ke.kenyaeye.api.ApiClient
import ke.kenyaeye.api.ApiException
import ke.kenyaeye.api.Auth
import ke.kenyaeye.api.MediaUpload
import ke.kenyaeye.auth.SecureStore
import ke.kenyaeye.ui.NativeUi
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URLEncoder
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private lateinit var ui: NativeUi
    private lateinit var api: ApiClient
    private lateinit var secureStore: SecureStore
    private val executor = Executors.newSingleThreadExecutor()
    private val selectedMedia = mutableListOf<MediaUpload>()
    private var mediaPurpose = ""
    private var mediaChanged: (() -> Unit)? = null
    private var countiesCache = JSONArray()
    private var filterScope = "all"
    private var filterCounty: String? = null
    private var filterCountyCode: Int? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        secureStore = SecureStore(this)
        api = ApiClient(this, secureStore)
        ui = NativeUi(this, api, executor)
        ui.onNavigate = { destination -> navigate(destination) }
        navigate("home")
    }

    override fun onDestroy() {
        executor.shutdownNow()
        super.onDestroy()
    }

    private fun navigate(destination: String) {
        when (destination) {
            "home" -> showHome()
            "counties" -> showCounties()
            "debt" -> showDebt()
            "ratings" -> showRatings()
            "voice" -> showVoice()
            "admin" -> showAdmin()
            "account" -> showAccount()
            else -> showHome()
        }
    }

    private fun <T> fetch(
        title: String,
        subtitle: String? = null,
        block: () -> T,
        render: (T) -> Unit,
    ) {
        ui.begin(title, subtitle)
        ui.progress()
        executor.execute {
            try {
                val result = block()
                runOnUiThread {
                    ui.begin(title, subtitle)
                    render(result)
                }
            } catch (error: Exception) {
                runOnUiThread { showError(title, subtitle, error) }
            }
        }
    }

    /** Variant for blocks whose last expression may be null (e.g. a Pair with an optional member). */
    private fun <A, B> fetchPair(
        title: String,
        subtitle: String? = null,
        block: () -> Pair<A, B?>,
        render: (A, B?) -> Unit,
    ) {
        fetch(title, subtitle, block) { (first, second) -> render(first, second) }
    }

    private fun action(title: String, block: () -> String, render: (String) -> Unit) {
        ui.begin(title)
        ui.progress("Working…")
        executor.execute {
            try {
                val message = block()
                runOnUiThread {
                    ui.begin(title)
                    render(message)
                }
            } catch (error: Exception) {
                runOnUiThread { showError(title, null, error) }
            }
        }
    }

    private fun showError(title: String, subtitle: String?, error: Exception) {
        ui.begin(title, subtitle)
        ui.error(error.message ?: "Something went wrong. Please try again.")
        if (error is ApiException && error.status == 401) {
            ui.button("Open Account to sign in") { navigate("account") }
        }
        ui.button("Try again") { navigate("home") }
    }

    private fun showHome() {
        fetch(
            "Kenya-Eye",
            "Native citizen oversight for Kenya's 47 counties · source-cited · data gaps shown, never estimated",
        block = {
            api.getObject("/public-stats")
        }) { stats ->
            ui.section("Public statistics")
            ui.json(stats)
            ui.button("Browse all counties") { navigate("counties") }
            ui.button("National public debt") { navigate("debt") }
            ui.button("Ratings & reviews") { navigate("ratings") }
            ui.button("Citizen Voice") { navigate("voice") }
            ui.section("How to read this app")
            ui.text("Official OAG, CoB, CoG, KNBS, Parliament, and Treasury records are separate from citizen-submitted proofs, complaints, reviews, comments, and chat.")
            ui.text("Missing published values remain N/A. National debt is not county exposure, and stock records are not borrowing flows.")
        }
    }

    private fun showCounties() {
        fetch("Counties", "All county records come from the existing Kenya-Eye API", block = {
            api.getArray("/counties")
        }) { rows ->
            countiesCache = rows
            ui.text("${rows.length()} counties · select a county for its published oversight records")
            for (index in 0 until rows.length()) {
                val county = rows.optJSONObject(index) ?: continue
                val code = county.optInt("code")
                val card = ui.card()
                ui.text("County ${code.toString().padStart(3, '0')} · ${county.optString("name")}", card, bold = true, size = 20)
                ui.text("${county.optString("region")} · seat: ${county.optString("county_seat").ifEmpty { "N/A" }}", card)
                ui.text("Population (2019): ${county.optLong("population_2019")} · area: ${county.optDouble("land_area_sq_km")} km²", card)
                ui.button("Open ${county.optString("name")}", card) { showCounty(code) }
            }
        }
    }

    private fun showCounty(code: Int) {
        fetch("County $code", "Published county and finance records", block = {
            val county = api.getObject("/counties/$code")
            val name = county.optString("name")
            val finance = try {
                api.getObject("/finance", mapOf("county" to name))
            } catch (_: Exception) {
                null
            }
            Pair(county, finance)
        }) { (county, finance) ->
            val name = county.optString("name")
            ui.text(name, size = 24, bold = true)
            ui.section("County record")
            ui.json(county)
            val financeRows = finance?.optJSONArray("counties")
            if (financeRows != null) {
                ui.section("Finance snapshots")
                if (financeRows.length() == 0) ui.text("No published finance snapshot for this county — N/A, not estimated.")
                for (index in 0 until financeRows.length()) ui.json(financeRows.opt(index))
            }
            ui.button("Ratings & reviews for $name") {
                filterScope = "county"
                filterCounty = name
                filterCountyCode = code
                showRatings()
            }
            ui.button("Citizen Voice for $name") {
                filterScope = "county"
                filterCounty = name
                filterCountyCode = code
                showVoice()
            }
        }
    }

    private fun showDebt() {
        fetch(
            "Public debt",
            "National Treasury stock records · national context, not county exposure or borrowing flows",
        block = {
            api.getArray("/public-debt", mapOf("kind" to "stock"))
        }) { rows ->
            ui.text("Only source-cited published stock snapshots are shown. Missing periods remain absent; no county allocation or stock-delta borrowing flow is inferred.")
            if (rows.length() == 0) ui.text("No published debt stock snapshot is available — N/A, not estimated.")
            for (index in 0 until rows.length()) {
                val row = rows.optJSONObject(index) ?: continue
                val card = ui.card()
                ui.text(row.optString("label").ifEmpty { "National debt stock" }, card, bold = true, size = 20)
                ui.text("As of ${row.optString("asOf")}", card)
                if (!row.isNull("amountB")) ui.text("KSh ${formatNumber(row.optDouble("amountB"))} billion", card, bold = true)
                if (!row.isNull("sharePct")) ui.text("Published share: ${formatNumber(row.optDouble("sharePct"))}%", card)
                ui.text(row.optString("source"), card)
                ui.text("Reported ${row.optString("sourceReportDate")} · updated ${row.optString("lastUpdated")}", card)
                val sourceUrl = row.optString("sourceUrl")
                if (sourceUrl.startsWith("http")) ui.button("Open official source", card) { ui.openUrl(sourceUrl) }
            }
        }
    }

    private fun showRatings() {
        val query = mutableMapOf("limit" to "30")
        if (filterScope == "national" || filterScope == "county") query["scope"] = filterScope
        if (filterScope == "county" && !filterCounty.isNullOrBlank()) query["county"] = filterCounty!!
        fetch(
            "Ratings & Reviews",
            "Published citizen opinions only · pending and hidden reviews never enter public aggregates",
        block = {
            val aggregate = api.getObject("/reviews/aggregate", query)
            val feed = api.getObject("/reviews", query)
            Pair(aggregate, feed)
        }) { (aggregate, feed) ->
            val aggregateCard = ui.card()
            ui.section("Published aggregate", aggregateCard)
            ui.text("Reviews: ${aggregate.optInt("reviewCount")} · dimension scores: ${aggregate.optInt("ratingCount")}", aggregateCard)
            val overall = if (aggregate.isNull("overallAverage")) "N/A" else formatNumber(aggregate.optDouble("overallAverage"))
            ui.text("Overall average: $overall / 5", aggregateCard, bold = true)
            val dimensions = aggregate.optJSONObject("dimensions")
            for ((id, label) in reviewDimensions) {
                val dimension = dimensions?.optJSONObject(id)
                val average = if (dimension == null || dimension.isNull("average")) "No scores" else "${formatNumber(dimension.optDouble("average"))} / 5"
                ui.text("$label: $average (${dimension?.optInt("count") ?: 0} reviews)", aggregateCard)
            }
            ui.text("Averages are citizen scores, not official statistics.", aggregateCard)

            val items = feed.optJSONArray("items") ?: JSONArray()
            ui.section("Recent published reviews")
            if (items.length() == 0) ui.text("No published reviews match this scope yet. Pending submissions are not shown.")
            for (index in 0 until items.length()) {
                val review = items.optJSONObject(index) ?: continue
                renderReview(review, admin = false)
            }
            ui.button("Write a structured review") { showReviewForm() }
            if (filterCounty != null) {
                ui.button("Clear county filter") {
                    filterScope = "all"
                    filterCounty = null
                    filterCountyCode = null
                    showRatings()
                }
            }
        }
    }

    private fun renderReview(review: JSONObject, admin: Boolean) {
        val card = ui.card()
        ui.text(review.optString("title"), card, bold = true, size = 20)
        val scope = review.optString("countyName").ifEmpty { "National" }
        ui.text("$scope · ${review.optString("author")} · ${review.optString("status")}", card)
        ui.text(review.optString("body"), card)
        val ratings = review.optJSONObject("ratings")
        for ((id, label) in reviewDimensions) {
            if (ratings != null && !ratings.isNull(id)) ui.text("$label: ${ratings.optInt(id)}/5", card)
        }
        if (!review.isNull("averageRating")) ui.text("Average: ${formatNumber(review.optDouble("averageRating"))}/5", card)
        ui.media(review.optJSONArray("media") ?: JSONArray(), protectedMedia = admin)
        if (admin) adminReviewActions(review, card)
    }

    private fun showReviewForm() {
        if (mediaPurpose != "review") selectedMedia.clear()
        mediaPurpose = "review"
        fetch("Write a review", "Authenticated · starts pending moderation", block = {
            if (countiesCache.length() == 0) countiesCache = api.getArray("/counties")
            countiesCache
        }) { _ ->
            renderReviewForm()
        }
    }

    private fun renderReviewForm() {
        val card = ui.card()
        ui.section("Structured review", card)
        ui.text("Written title/body and at least one 1–5 dimension score are required. Media is optional.", card)
        val scopeSpinner = ui.spinner(listOf("National", "County"), card, selected = if (filterScope == "county") 1 else 0)
        val countyNames = (0 until countiesCache.length()).mapNotNull { countiesCache.optJSONObject(it)?.optString("name") }
        val countySpinner = ui.spinner(countyNames.ifEmpty { listOf("Nairobi City") }, card)
        if (!filterCounty.isNullOrBlank()) {
            val selected = countyNames.indexOf(filterCounty)
            if (selected >= 0) countySpinner.setSelection(selected)
        }
        scopeSpinner.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                countySpinner.isEnabled = position == 1
            }
            override fun onNothingSelected(parent: AdapterView<*>?) = Unit
        }
        countySpinner.isEnabled = scopeSpinner.selectedItemPosition == 1

        val title = ui.field("Review title (required)", card)
        val body = ui.field("Written review (required)", card, multiline = true)
        val ratingSpinners = reviewDimensions.map { (_, label) ->
            ui.text(label, card, bold = true)
            ui.spinner(listOf("Not rated", "1", "2", "3", "4", "5"), card)
        }
        var mediaButton: Button? = null
        mediaButton = ui.button(mediaLabel("review"), card) {
            pickMedia("review") { mediaButton?.text = mediaLabel("review") }
        }
        ui.text("JPEG/PNG/WebP images · MP4/WebM videos · at most 3 files, 8 MiB each", card)

        ui.button("Submit for moderation", card) {
            val titleValue = title.text.toString().trim()
            val bodyValue = body.text.toString().trim()
            val scores = ratingSpinners.mapNotNull { spinner ->
                spinner.selectedItem.toString().toIntOrNull()
            }
            if (titleValue.isEmpty() || bodyValue.isEmpty()) {
                ui.error("Title and written review are required", card)
            } else if (scores.isEmpty()) {
                ui.error("Choose at least one dimension rating from 1 to 5", card)
            } else {
                val scope = if (scopeSpinner.selectedItemPosition == 1) "county" else "national"
                val fields = mutableMapOf(
                    "scope" to scope,
                    "title" to titleValue,
                    "body" to bodyValue,
                )
                if (scope == "county") fields["county"] = countySpinner.selectedItem.toString()
                reviewDimensions.forEachIndexed { index, (id, _) ->
                    ratingSpinners[index].selectedItem.toString().toIntOrNull()?.let { fields[id] = it.toString() }
                }
                val uploads = selectedMedia.toList()
                action("Submit review", {
                    val response = api.postMultipart("/reviews", fields, uploads, Auth.CITIZEN)
                    "Submitted for moderation — reference ${response.optString("id")}"
                }) { message ->
                    selectedMedia.clear()
                    ui.success(message)
                    ui.text("Pending reviews are not public yet.")
                    ui.button("Back to ratings") { showRatings() }
                }
            }
        }
    }

    private fun showVoice() {
        val query = mutableMapOf("limit" to "30")
        if (filterScope == "national" || filterScope == "county") query["scope"] = filterScope
        if (filterScope == "county" && !filterCounty.isNullOrBlank()) query["county"] = filterCounty!!
        fetch("Citizen Voice", "Citizen-submitted proofs and complaints · separate from structured reviews", block = {
            api.getObject("/voice/posts", query)
        }) { feed ->
            val items = feed.optJSONArray("items") ?: JSONArray()
            if (items.length() == 0) ui.text("No published Citizen Voice posts match this scope yet.")
            for (index in 0 until items.length()) {
                val post = items.optJSONObject(index) ?: continue
                val card = ui.card()
                ui.text(post.optString("title"), card, bold = true, size = 20)
                ui.text("${post.optString("kind")} · ${post.optString("countyName").ifEmpty { "National" }} · ${post.optString("author")}", card)
                ui.text(post.optString("body"), card)
                ui.media(post.optJSONArray("media") ?: JSONArray())
                ui.button("Open post and comments", card) { showVoicePost(post.optString("id")) }
            }
            ui.button("New proof or complaint") { showVoiceForm() }
            ui.button("National chat") { showChat("national") }
            if (filterCounty != null) {
                ui.button("County chat") { showChat("county:${filterCountyCode ?: countiesCacheCode(filterCounty!!)}") }
                ui.button("Clear county filter") {
                    filterScope = "all"
                    filterCounty = null
                    filterCountyCode = null
                    showVoice()
                }
            }
        }
    }

    private fun showVoicePost(id: String) {
        fetch("Citizen Voice post", "Published post and comments", block = {
            api.getObject("/voice/posts/${path(id)}")
        }) { post ->
            ui.text(post.optString("title"), size = 22, bold = true)
            ui.text("${post.optString("kind")} · ${post.optString("countyName").ifEmpty { "National" }} · ${post.optString("author")}")
            ui.text(post.optString("body"))
            ui.media(post.optJSONArray("media") ?: JSONArray())
            ui.section("Comments")
            val comments = post.optJSONArray("comments") ?: JSONArray()
            if (comments.length() == 0) ui.text("No published comments yet.")
            for (index in 0 until comments.length()) renderComment(comments.optJSONObject(index), id)
            ui.button("Write a comment") { showCommentForm(id, null) }
        }
    }

    private fun renderComment(comment: JSONObject?, postId: String) {
        if (comment == null) return
        val card = ui.card()
        ui.text("${comment.optString("author")} · ${comment.optString("createdAt")}", card, bold = true)
        ui.text(comment.optString("body"), card)
        ui.button("Reply", card) { showCommentForm(postId, comment.optString("id")) }
        val replies = comment.optJSONArray("replies")
        if (replies != null) {
            for (index in 0 until replies.length()) renderComment(replies.optJSONObject(index), postId)
        }
    }

    private fun showCommentForm(postId: String, parentId: String?) {
        ui.begin(if (parentId == null) "Write a comment" else "Reply to comment")
        val body = ui.field("Comment (required)", multiline = true)
        ui.button("Post comment") {
            val value = body.text.toString().trim()
            if (value.isEmpty()) {
                ui.error("Comment cannot be empty")
            } else {
                val payload = JSONObject().put("body", value)
                if (parentId != null) payload.put("parentId", parentId)
                action("Post comment", {
                    api.postJson("/voice/posts/${path(postId)}/comments", payload, Auth.CITIZEN)
                    "Comment posted"
                }) { showVoicePost(postId) }
            }
        }
    }

    private fun showVoiceForm() {
        if (mediaPurpose != "voice") selectedMedia.clear()
        mediaPurpose = "voice"
        fetch("New Citizen Voice post", "Authenticated · proofs require at least one media file", block = {
            if (countiesCache.length() == 0) countiesCache = api.getArray("/counties")
            countiesCache
        }) { _ ->
            renderVoiceForm()
        }
    }

    private fun renderVoiceForm() {
        val card = ui.card()
        ui.section("Service proof or complaint", card)
        val kindSpinner = ui.spinner(listOf("Service proof", "Complaint"), card)
        val scopeSpinner = ui.spinner(listOf("National", "County"), card, selected = if (filterScope == "county") 1 else 0)
        val countyNames = (0 until countiesCache.length()).mapNotNull { countiesCache.optJSONObject(it)?.optString("name") }
        val countySpinner = ui.spinner(countyNames.ifEmpty { listOf("Nairobi City") }, card)
        scopeSpinner.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                countySpinner.isEnabled = position == 1
            }
            override fun onNothingSelected(parent: AdapterView<*>?) = Unit
        }
        countySpinner.isEnabled = scopeSpinner.selectedItemPosition == 1
        val title = ui.field("Title (required)", card)
        val body = ui.field("Description (required)", card, multiline = true)
        var mediaButton: Button? = null
        mediaButton = ui.button(mediaLabel("voice"), card) {
            pickMedia("voice") { mediaButton?.text = mediaLabel("voice") }
        }
        ui.text("Service proofs require an image or video. Complaints may include media. At most 3 files, 8 MiB each.", card)
        ui.button("Publish post", card) {
            val titleValue = title.text.toString().trim()
            val bodyValue = body.text.toString().trim()
            val kind = if (kindSpinner.selectedItemPosition == 0) "service_proof" else "complaint"
            if (titleValue.isEmpty() || bodyValue.isEmpty()) {
                ui.error("Title and description are required", card)
            } else if (kind == "service_proof" && selectedMedia.isEmpty()) {
                ui.error("A service proof requires at least one image or video", card)
            } else {
                val scope = if (scopeSpinner.selectedItemPosition == 1) "county" else "national"
                val fields = mutableMapOf(
                    "kind" to kind,
                    "scope" to scope,
                    "title" to titleValue,
                    "body" to bodyValue,
                )
                if (scope == "county") fields["county"] = countySpinner.selectedItem.toString()
                val uploads = selectedMedia.toList()
                action("Publish post", {
                    val response = api.postMultipart("/voice/posts", fields, uploads, Auth.CITIZEN)
                    "Post published — reference ${response.optString("id")}"
                }) { message ->
                    selectedMedia.clear()
                    ui.success(message)
                    ui.button("Back to Citizen Voice") { showVoice() }
                }
            }
        }
    }

    private fun showChat(channel: String) {
        fetch("Citizen chat · $channel", "Persisted citizen chat from the existing API", block = {
            api.getArray("/voice/chat", mapOf("channel" to channel, "limit" to "50"))
        }) { messages ->
            if (messages.length() == 0) ui.text("No published messages in this channel yet.")
            for (index in 0 until messages.length()) {
                val message = messages.optJSONObject(index) ?: continue
                val card = ui.card()
                ui.text("${message.optString("author")} · ${message.optString("createdAt")}", card, bold = true)
                ui.text(message.optString("body"), card)
            }
            val input = ui.field("Message (required)", multiline = true)
            ui.button("Send message") {
                val value = input.text.toString().trim()
                if (value.isEmpty()) {
                    ui.error("Message cannot be empty")
                } else {
                    val payload = JSONObject().put("channel", channel).put("body", value)
                    action("Send chat", {
                        api.postJson("/voice/chat", payload, Auth.CITIZEN)
                        "Message sent"
                    }) { showChat(channel) }
                }
            }
        }
    }

    private fun showAdmin() {
        if (!api.hasAdminSession()) {
            ui.begin("Admin moderation", "Use the existing Kenya-Eye admin password")
            val password = ui.field("Admin password", password = true)
            ui.button("Sign in") {
                action("Admin sign-in", {
                    api.adminLogin(password.text.toString())
                    "Signed in"
                }) { showAdmin() }
            }
            ui.button("Open Account") { navigate("account") }
            return
        }
        fetch("Admin moderation", "Review, post, comment, and chat moderation", block = {
            val reviews = runCatching { api.getArray("/reviews/admin/reviews", auth = Auth.ADMIN) }.getOrNull()
            val posts = runCatching { api.getArray("/voice/admin/posts", auth = Auth.ADMIN) }.getOrNull()
            val comments = runCatching { api.getArray("/voice/admin/comments", auth = Auth.ADMIN) }.getOrNull()
            val chat = runCatching { api.getArray("/voice/admin/chat", auth = Auth.ADMIN) }.getOrNull()
            mapOf("reviews" to reviews, "posts" to posts, "comments" to comments, "chat" to chat)
        }) { data ->
            ui.button("Sign out of admin") {
                api.clearAdminSession()
                showAdmin()
            }
            renderAdminReviews(data["reviews"] as? JSONArray)
            renderAdminPosts(data["posts"] as? JSONArray)
            renderAdminSimple("Comments", data["comments"] as? JSONArray, "comments")
            renderAdminSimple("Chat", data["chat"] as? JSONArray, "chat")
        }
    }

    private fun renderAdminReviews(rows: JSONArray?) {
        ui.section("Structured reviews")
        if (rows == null) {
            ui.error("Could not load the review moderation queue")
            return
        }
        if (rows.length() == 0) ui.text("No structured reviews in the moderation queue.")
        for (index in 0 until rows.length()) {
            val review = rows.optJSONObject(index) ?: continue
            renderReview(review, admin = true)
        }
    }

    private fun renderAdminPosts(rows: JSONArray?) {
        ui.section("Citizen Voice posts")
        if (rows == null) {
            ui.error("Could not load Voice post moderation")
            return
        }
        if (rows.length() == 0) ui.text("No Voice posts in the moderation queue.")
        for (index in 0 until rows.length()) {
            val post = rows.optJSONObject(index) ?: continue
            val card = ui.card()
            ui.text(post.optString("title"), card, bold = true, size = 20)
            ui.json(post, card)
            ui.media(post.optJSONArray("media") ?: JSONArray(), protectedMedia = true)
            adminStatusActions("posts", post.optString("id"), post.optString("status"), card) { showAdmin() }
        }
    }

    private fun renderAdminSimple(title: String, rows: JSONArray?, endpoint: String) {
        ui.section(title)
        if (rows == null) {
            ui.error("Could not load $title moderation")
            return
        }
        if (rows.length() == 0) ui.text("No $title in the moderation queue.")
        for (index in 0 until rows.length()) {
            val row = rows.optJSONObject(index) ?: continue
            val card = ui.card()
            ui.json(row, card)
            adminStatusActions(endpoint, row.optString("id"), row.optString("status"), card) { showAdmin() }
        }
    }

    private fun adminReviewActions(review: JSONObject, card: LinearLayout) {
        adminStatusActions("reviews/admin/reviews", review.optString("id"), review.optString("status"), card) { showAdmin() }
    }

    private fun adminStatusActions(
        endpoint: String,
        id: String,
        currentStatus: String,
        card: LinearLayout,
        onUpdated: () -> Unit,
    ) {
        val path = if (endpoint == "reviews/admin/reviews") "/reviews/admin/reviews/${path(id)}" else "/voice/$endpoint/${path(id)}"
        for ((label, status) in listOf("Publish" to "published", "Hide" to "hidden", "Return to pending" to "pending")) {
            if (endpoint != "reviews/admin/reviews" && status == "pending") continue
            if (currentStatus == status) continue
            ui.button(label, card) {
                action("Update moderation", {
                    api.patchJson(path, JSONObject().put("status", status), Auth.ADMIN)
                    "Status updated to $status"
                }) {
                    ui.success(it)
                    onUpdated()
                }
            }
        }
    }

    private fun showAccount() {
        ui.begin("Account & configuration", "API, Firebase Google citizen sign-in, and admin sign-in")
        val apiUrl = ui.field("API base URL", value = api.baseUrl)
        val firebaseApiKey = ui.field("Firebase API key (public)", value = api.firebaseApiKey)
        val firebaseAppId = ui.field("Firebase App ID (Google App ID)", value = api.firebaseAppId)
        val firebaseProjectId = ui.field("Firebase project ID", value = api.firebaseProjectId)
        val firebaseClientId = ui.field("Google OAuth client ID", value = api.firebaseClientId)
        ui.button("Save configuration") {
            api.baseUrl = apiUrl.text.toString()
            api.firebaseApiKey = firebaseApiKey.text.toString()
            api.firebaseAppId = firebaseAppId.text.toString()
            api.firebaseProjectId = firebaseProjectId.text.toString()
            api.firebaseClientId = firebaseClientId.text.toString()
            ui.success("Configuration saved")
        }

        ui.section("Citizen sign-in")
        ui.text(if (api.hasCitizenSession()) "Citizen session available" else "No citizen session — public browsing still works")
        ui.text("Sign up or sign in with Google using Firebase. The backend verifies the Firebase ID token before attributing contributions.")
        ui.button("Sign in with Google") {
            try {
                startActivityForResult(api.googleSignInIntent(this@MainActivity), REQUEST_GOOGLE_SIGN_IN)
            } catch (error: Exception) {
                ui.error(error.message ?: "Could not start Google sign-in")
            }
        }
        ui.button("Sign out citizen") {
            api.clearCitizenSession()
            showAccount()
        }

        ui.section("Admin sign-in")
        ui.text(if (api.hasAdminSession()) "Admin session available" else "No admin session")
        val adminPassword = ui.field("Admin password", password = true)
        ui.button("Sign in admin") {
            action("Admin sign-in", {
                api.adminLogin(adminPassword.text.toString())
                "Admin signed in"
            }) { showAdmin() }
        }
        ui.button("Sign out admin") {
            api.clearAdminSession()
            showAccount()
        }
        ui.text("Firebase ID tokens are stored in Android Keystore. The admin password is not saved. Firebase client values are public configuration, not service-account credentials.")
    }

    private fun pickMedia(purpose: String, onChanged: () -> Unit) {
        mediaPurpose = purpose
        mediaChanged = onChanged
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
        startActivityForResult(intent, REQUEST_MEDIA)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_GOOGLE_SIGN_IN) {
            if (resultCode != RESULT_OK) {
                ui.error("Google sign-in was cancelled")
                return
            }
            action("Firebase sign-in", {
                api.completeGoogleSignIn(data)
                "Citizen signed in with Google"
            }) { showAccount() }
            return
        }
        if (requestCode != REQUEST_MEDIA || resultCode != RESULT_OK) return
        val uris = mutableListOf<Uri>()
        val clip: ClipData? = data?.clipData
        if (clip != null) {
            for (index in 0 until clip.itemCount) clip.getItemAt(index).uri?.let(uris::add)
        } else {
            data?.data?.let(uris::add)
        }
        for (uri in uris) importMedia(uri)
        mediaChanged?.invoke()
        mediaChanged = null
    }

    private fun importMedia(uri: Uri) {
        try {
            if (selectedMedia.size >= 3) throw ApiException("At most 3 media files per submission")
            val name = displayName(uri)
            val extension = name.substringAfterLast('.', "").lowercase(Locale.US)
            val mime = when (extension) {
                "jpg", "jpeg" -> "image/jpeg"
                "png" -> "image/png"
                "webp" -> "image/webp"
                "mp4" -> "video/mp4"
                "webm" -> "video/webm"
                else -> contentResolver.getType(uri) ?: ""
            }
            if (mime !in acceptedMimeTypes) throw ApiException("Unsupported media type: ${name}")
            val declaredSize = querySize(uri)
            if (declaredSize > MAX_FILE_BYTES) throw ApiException("${name} is larger than 8 MiB")
            val safeName = name.replace(Regex("[^A-Za-z0-9._-]"), "_")
            val file = File(cacheDir, "upload-${UUID.randomUUID()}-$safeName")
            contentResolver.openInputStream(uri)?.use { input ->
                file.outputStream().use { output -> input.copyTo(output) }
            } ?: throw ApiException("Could not open ${name}")
            if (file.length() == 0L || file.length() > MAX_FILE_BYTES) {
                file.delete()
                throw ApiException("${name} is empty or larger than 8 MiB")
            }
            selectedMedia.add(MediaUpload(file, mime))
        } catch (error: Exception) {
            runOnUiThread { ui.error(error.message ?: "Could not add media") }
        }
    }

    private fun displayName(uri: Uri): String {
        val cursor: Cursor? = contentResolver.query(uri, null, null, null, null)
        cursor?.use {
            val index = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (index >= 0 && it.moveToFirst()) return it.getString(index)
        }
        return uri.lastPathSegment?.substringAfterLast('/') ?: "media.jpg"
    }

    private fun querySize(uri: Uri): Long {
        val cursor: Cursor? = contentResolver.query(uri, null, null, null, null)
        cursor?.use {
            val index = it.getColumnIndex(OpenableColumns.SIZE)
            if (index >= 0 && it.moveToFirst() && !it.isNull(index)) return it.getLong(index)
        }
        return -1L
    }

    private fun mediaLabel(purpose: String): String = "Add photos or videos (${selectedMedia.size}/3) · $purpose"

    private fun countiesCacheCode(countyName: String): Int {
        for (index in 0 until countiesCache.length()) {
            val county = countiesCache.optJSONObject(index) ?: continue
            if (county.optString("name") == countyName) return county.optInt("code")
        }
        return 1
    }

    private fun formatNumber(value: Double): String {
        if (value.isNaN() || value.isInfinite()) return "N/A"
        return String.format(Locale.US, "%,.2f", value)
    }

    private fun path(value: String): String = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

    companion object {
        private const val REQUEST_MEDIA = 4102
        private const val REQUEST_GOOGLE_SIGN_IN = 4103
        private const val MAX_FILE_BYTES = 8L * 1024L * 1024L
        private val acceptedMimeTypes = setOf("image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm")
        private val reviewDimensions = listOf(
            "serviceQuality" to "Service quality",
            "transparency" to "Transparency",
            "responsiveness" to "Responsiveness",
            "valueForMoney" to "Value for money",
        )
    }
}
