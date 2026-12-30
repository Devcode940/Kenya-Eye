package ke.kenyaeye.ui

import android.app.Activity
import android.content.Intent
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.view.Gravity
import android.view.View
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import android.widget.VideoView
import android.widget.MediaController
import ke.kenyaeye.api.ApiClient
import ke.kenyaeye.api.Auth
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.Executor

/** Small native-widget toolkit shared by the Android screens. */
class NativeUi(
    private val activity: Activity,
    private val api: ApiClient,
    private val executor: Executor,
) {
    private val root = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(12), dp(16), dp(24))
    }

    var onNavigate: (String) -> Unit = {}

    init {
        val scroll = ScrollView(activity).apply { addView(root) }
        activity.setContentView(scroll)
    }

    fun begin(title: String, subtitle: String? = null) {
        clear()
        navigation()
        text(title, size = 26, bold = true, color = Color.rgb(11, 107, 79))
        if (!subtitle.isNullOrBlank()) text(subtitle, color = Color.DKGRAY)
    }

    fun clear() = root.removeAllViews()

    private fun navigation() {
        val scroll = HorizontalScrollView(activity)
        val row = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL }
        val destinations = listOf(
            "Home" to "home",
            "Counties" to "counties",
            "Debt" to "debt",
            "Ratings" to "ratings",
            "Voice" to "voice",
            "Admin" to "admin",
            "Account" to "account",
        )
        for ((label, destination) in destinations) {
            val button = Button(activity).apply {
                text = label
                isAllCaps = false
                setOnClickListener { onNavigate(destination) }
            }
            row.addView(button, LinearLayout.LayoutParams(dp(88), LinearLayout.LayoutParams.WRAP_CONTENT))
        }
        scroll.addView(row)
        root.addView(scroll, layoutParams())
    }

    fun card(parent: LinearLayout = root): LinearLayout {
        val layout = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(10), dp(12), dp(12))
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(Color.WHITE)
                setStroke(dp(1), Color.rgb(218, 224, 219))
            }
        }
        parent.addView(layout, layoutParams())
        return layout
    }

    fun text(
        value: String,
        parent: LinearLayout = root,
        size: Int = 16,
        bold: Boolean = false,
        color: Int = Color.rgb(33, 33, 33),
    ): TextView {
        val view = TextView(activity).apply {
            text = value
            setTextSize(size.toFloat())
            setTypeface(null, if (bold) android.graphics.Typeface.BOLD else android.graphics.Typeface.NORMAL)
            setTextColor(color)
            setPadding(dp(2), dp(5), dp(2), dp(5))
            setLineSpacing(0f, 1.15f)
        }
        parent.addView(view, layoutParams())
        return view
    }

    fun section(value: String, parent: LinearLayout = root): TextView =
        text(value, parent, size = 20, bold = true, color = Color.rgb(11, 107, 79))

    fun error(value: String, parent: LinearLayout = root): TextView =
        text(value, parent, color = Color.rgb(183, 28, 28))

    fun success(value: String, parent: LinearLayout = root): TextView =
        text(value, parent, color = Color.rgb(0, 97, 0))

    fun button(label: String, parent: LinearLayout = root, onClick: () -> Unit): Button {
        val view = Button(activity).apply {
            text = label
            isAllCaps = false
            setOnClickListener { onClick() }
        }
        parent.addView(view, layoutParams())
        return view
    }

    fun field(
        hint: String,
        parent: LinearLayout = root,
        multiline: Boolean = false,
        value: String = "",
        password: Boolean = false,
    ): EditText {
        val view = EditText(activity).apply {
            this.hint = hint
            setText(value)
            isSingleLine = !multiline
            if (multiline) {
                inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE
                minLines = 4
                gravity = Gravity.TOP or Gravity.START
            }
            if (password) inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        parent.addView(view, layoutParams())
        return view
    }

    fun spinner(items: List<String>, parent: LinearLayout = root, selected: Int = 0): Spinner {
        val view = Spinner(activity)
        val adapter = ArrayAdapter(activity, android.R.layout.simple_spinner_item, items)
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        view.adapter = adapter
        if (items.isNotEmpty()) view.setSelection(selected.coerceIn(0, items.lastIndex))
        parent.addView(view, layoutParams())
        return view
    }

    fun progress(label: String = "Loading…") {
        val row = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        row.addView(ProgressBar(activity), LinearLayout.LayoutParams(dp(32), dp(32)))
        val labelView = TextView(activity).apply { text = label; setTextSize(16f); setPadding(dp(12), 0, 0, 0) }
        row.addView(labelView, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        root.addView(row, layoutParams())
    }

    /** Render API fields without discarding provenance or unexpected new fields. */
    fun json(value: Any?, parent: LinearLayout = root) {
        jsonValue(null, value, parent)
    }

    private fun jsonValue(key: String?, value: Any?, parent: LinearLayout) {
        val prefix = key?.let { "$it: " } ?: ""
        when (value) {
            is JSONObject -> {
                if (key != null) section(key, parent)
                val keys = value.keys()
                while (keys.hasNext()) {
                    val childKey = keys.next()
                    jsonValue(childKey, value.opt(childKey), parent)
                }
            }
            is JSONArray -> {
                if (key != null) section(key, parent)
                for (index in 0 until value.length()) jsonValue(null, value.opt(index), parent)
            }
            is String -> {
                if ((key == "sourceUrl" || key == "url" || key == "website") && value.startsWith("http")) {
                    button("Open ${key ?: "link"}", parent) { openUrl(value) }
                } else {
                    text(prefix + value, parent)
                }
            }
            null -> text(prefix + "N/A", parent)
            else -> text(prefix + value.toString(), parent)
        }
    }

    /** Download media with the correct visibility token, then render locally. */
    fun media(items: JSONArray, protectedMedia: Boolean = false) {
        for (index in 0 until items.length()) {
            val item = items.optJSONObject(index) ?: continue
            val kind = item.optString("kind")
            val url = item.optString("url")
            if (url.isBlank()) continue
            val holder = card()
            text(if (kind == "image") "Attached image" else "Attached video", holder, bold = true)
            executor.execute {
                try {
                    val extension = when (item.optString("mime")) {
                        "image/png" -> "png"
                        "image/webp" -> "webp"
                        "video/mp4" -> "mp4"
                        "video/webm" -> "webm"
                        else -> "jpg"
                    }
                    val file = File(activity.cacheDir, "kenya-eye-${UUID.randomUUID()}.$extension")
                    api.downloadToFile(url, file, if (protectedMedia) Auth.ADMIN else Auth.NONE)
                    activity.runOnUiThread {
                        if (kind == "image") {
                            val bitmap = BitmapFactory.decodeFile(file.absolutePath)
                            if (bitmap == null) {
                                error("Image could not be decoded", holder)
                            } else {
                                val image = ImageView(activity).apply {
                                    setImageBitmap(bitmap)
                                    adjustViewBounds = true
                                    scaleType = ImageView.ScaleType.FIT_CENTER
                                    contentDescription = "Attached image"
                                }
                                holder.addView(image, LinearLayout.LayoutParams(
                                    LinearLayout.LayoutParams.MATCH_PARENT,
                                    dp(240),
                                ))
                            }
                        } else {
                            val video = VideoView(activity)
                            video.setMediaController(MediaController(activity))
                            video.setVideoPath(file.absolutePath)
                            video.setOnPreparedListener { it.start() }
                            holder.addView(video, LinearLayout.LayoutParams(
                                LinearLayout.LayoutParams.MATCH_PARENT,
                                dp(240),
                            ))
                        }
                    }
                } catch (error: Exception) {
                    activity.runOnUiThread { error("Media unavailable: ${error.message ?: "download failed"}", holder) }
                }
            }
        }
    }

    fun openUrl(url: String) {
        try {
            activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: Exception) {
            error("No application can open this link")
        }
    }

    private fun layoutParams(): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            setMargins(0, dp(6), 0, dp(6))
        }

    private fun dp(value: Int): Int = (value * activity.resources.displayMetrics.density).toInt()

}
